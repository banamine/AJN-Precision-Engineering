/* BARN DOORS (test page, #barn-doors). Real YouTube clips from the News wall's channels, played in a two-player
 * ping-pong with barn doors closing between them. Isolated: it does not touch the News wall panels.
 * Queue = the newest upload of each tv-wire channel (via /api/youtube/channel-latest), plus any link you add.
 * Nothing is faked: a channel with no upload is listed as missing, a clip that will not play keeps the doors shut. */
import { useEffect, useMemo, useState } from 'react';
import { parseVideoId, type QueueItem } from './engine';
import { useBarnDoors } from './useBarnDoors';

interface RegistryChannel { id: string; name: string; group: string }
const MAX_CHANNELS = 6;
const SWITCH_CHOICES: [string, number][] = [['Full length', 0], ['60 s', 60], ['90 s', 90], ['2 min', 120], ['5 min', 300]];

async function loadQueue(): Promise<{ items: QueueItem[]; missing: string[] }> {
  const reg = await (await fetch('/api/youtube/channels')).json() as { channels?: RegistryChannel[] };
  const chans = (reg.channels ?? []).filter((c) => c.group === 'tv-wire').slice(0, MAX_CHANNELS);
  const res = await Promise.allSettled(chans.map(async (c) => {
    const j = await (await fetch(`/api/youtube/channel-latest?channel=${encodeURIComponent(c.id)}`)).json() as { ok?: boolean; video?: { videoId: string; title: string } };
    if (!j.ok || !j.video) throw new Error('no upload');
    return { videoId: j.video.videoId, title: j.video.title, channel: c.name } as QueueItem;
  }));
  const items: QueueItem[] = []; const missing: string[] = [];
  res.forEach((r, i) => { if (r.status === 'fulfilled') items.push(r.value); else missing.push(chans[i].name); });
  return { items, missing };
}

export default function BarnDoorsPage({ stopExistingPlayback }: { stopExistingPlayback?: () => void }) {
  const [base, setBase] = useState<QueueItem[] | null>(null);
  const [added, setAdded] = useState<QueueItem[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [maxPlay, setMaxPlay] = useState(90);
  const [soundOn, setSoundOn] = useState(() => { try { return localStorage.getItem('ajn.barnDoors.sound') !== 'off'; } catch { return true; } });
  const [link, setLink] = useState('');
  const [linkMsg, setLinkMsg] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    loadQueue().then((r) => { if (on) { setBase(r.items); setMissing(r.missing); } }).catch(() => { if (on) setLoadError('Could not load the News wall channels (/api/youtube/channels).'); });
    return () => { on = false; };
  }, []);

  const queue = useMemo(() => [...(base ?? []), ...added], [base, added]);
  const bd = useBarnDoors({ queue, maxPlaySec: maxPlay, soundOn });
  const cur = queue[bd.index]; const nxt = queue[bd.nextIdx];
  const ORIGIN = `&origin=${encodeURIComponent(window.location.origin)}`;
  const src = (id: string, mute: boolean) => `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?enablejsapi=1&playsinline=1&rel=0${mute ? '&mute=1' : ''}${ORIGIN}`;

  const toggleSound = () => setSoundOn((v) => { const n = !v; try { localStorage.setItem('ajn.barnDoors.sound', n ? 'on' : 'off'); } catch { /* storage blocked */ } return n; });
  const startAll = () => { stopExistingPlayback?.(); bd.start(); };
  const addLink = async () => {
    const id = parseVideoId(link); setLinkMsg(null);
    if (!id) { setLinkMsg('That is not a YouTube link or video id.'); return; }
    try {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`);
      if (!r.ok) throw new Error('oembed');
      const j = await r.json() as { title?: string; author_name?: string };
      setAdded((a) => [...a, { videoId: id, title: j.title ?? id, channel: j.author_name ?? 'YouTube' }]); setLink('');
    } catch { setLinkMsg('Could not look that video up (private, removed, or embedding off).'); }
  };

  if (loadError) return <p role="alert" className="text-sm text-amber-300">{loadError}</p>;
  if (!base) return <p role="status" className="text-sm text-neutral-400">Loading News wall channels…</p>;
  if (queue.length < 2) return <p role="alert" className="text-sm text-amber-300">Need at least two videos. Found {queue.length}{missing.length ? `; no upload for: ${missing.join(', ')}` : ''}. Add a link below once the page loads with 2+.</p>;

  const frameCls = 'absolute inset-0 h-full w-full border-0';
  const nowTitle = cur ? `${cur.title}` : '';
  const Plate = ({ side }: { side: 'l' | 'r' }) => (
    <div aria-hidden className="bd-plate" style={{ [side === 'l' ? 'right' : 'left']: 0, transform: `translate(${side === 'l' ? '50%' : '-50%'}, -50%)` }}>
      <span className="bd-plate-label">UP NEXT · {nxt?.channel}</span>
      <span className="bd-plate-title">{nxt?.title}</span>
    </div>
  );
  const leaf = (side: 'l' | 'r') => (
    <div className="bd-leaf" style={{ [side === 'l' ? 'left' : 'right']: 0, backgroundImage: `url(/barn-doors/door-${side === 'l' ? 'left' : 'right'}.jpg)`,
      transform: bd.closed ? 'translateX(0)' : `translateX(${side === 'l' ? '-101%' : '101%'})`,
      transitionDuration: bd.closed ? '1.8s' : '1.8s' }}>
      <Plate side={side} />
    </div>
  );

  return (
    <section aria-label="Barn doors" className="w-full min-w-0 max-w-full overflow-x-hidden">
      <style>{`
        .bd-stage{container-type:inline-size}
        .bd-leaf{position:absolute;top:0;bottom:0;width:50%;z-index:10;background-size:100% 100%;overflow:hidden;transition-property:transform;transition-timing-function:cubic-bezier(.55,0,.3,1);will-change:transform;box-shadow:0 0 24px rgba(0,0,0,.6)}
        .bd-plate{position:absolute;top:47%;width:46cqw;padding:1.1cqw 1.6cqw;display:flex;flex-direction:column;align-items:center;text-align:center;gap:.4cqw;color:#2b1d05;font-family:Georgia,'Times New Roman',serif;
          background:linear-gradient(180deg,#e2c982 0%,#b8964a 48%,#d3b469 100%);border:.35cqw solid #7a5d1e;border-radius:.8cqw;box-shadow:inset 0 0 1.2cqw rgba(255,240,190,.5),0 .5cqw 1.2cqw rgba(0,0,0,.55)}
        .bd-plate-label{font-size:clamp(9px,2.6cqw,30px);font-weight:700;letter-spacing:.14em;text-transform:uppercase}
        .bd-plate-title{font-size:clamp(10px,3cqw,36px);line-height:1.15;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
        @media (prefers-reduced-motion: reduce){.bd-leaf{transition-duration:.01s !important}}
      `}</style>
      <div className="mx-auto flex min-w-0 flex-col gap-2" style={{ width: 'min(100%, max(32rem, calc((100dvh - 31rem) * 16 / 9)))' }}>
        <header className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold text-neutral-100">BARN DOORS <span className="text-xs font-normal text-neutral-500">test · real YouTube clips</span></h1>
        </header>
        <div className="bd-stage relative aspect-video w-full overflow-hidden rounded-xl border border-neutral-800 bg-black" data-testid="barn-doors-stage">
          <iframe key={`a${queue.length}`} ref={bd.frameA} src={src(queue[0].videoId, false)} title="Barn doors player A" className={frameCls} style={{ zIndex: bd.front === 'A' ? 2 : 1 }}
            allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
          <iframe key={`b${queue.length}`} ref={bd.frameB} src={src(queue[1].videoId, true)} title="Barn doors player B" className={frameCls} style={{ zIndex: bd.front === 'B' ? 2 : 1 }}
            allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
          {leaf('l')}{leaf('r')}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={startAll} disabled={!bd.ready || bd.phase !== 'IDLE'} className="rounded-md border border-[var(--ajn-accent)] px-4 py-1.5 text-sm font-semibold text-neutral-100 disabled:opacity-40">Start</button>
          <button type="button" onClick={bd.togglePause} disabled={bd.phase !== 'PLAYING'} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">{bd.paused ? 'Play' : 'Pause'}</button>
          <button type="button" onClick={bd.next} disabled={bd.phase !== 'PLAYING' && bd.phase !== 'ERROR'} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200 disabled:opacity-40">Next</button>
          <button type="button" onClick={toggleSound} aria-pressed={soundOn} className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200">Door sound {soundOn ? 'on' : 'off'}</button>
          <label className="ml-auto flex items-center gap-1 text-xs text-neutral-400">Switch after
            <select value={maxPlay} onChange={(e) => setMaxPlay(Number(e.target.value))} className="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs text-neutral-100">
              {SWITCH_CHOICES.map(([l, v]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <span role="status" aria-live="polite" className="text-xs text-neutral-500">{bd.setupError ? 'player failed' : bd.ready ? bd.phase.toLowerCase() : 'loading player…'}{bd.behindSec != null ? ` · last switch shut ${bd.behindSec.toFixed(1)} s` : ''}</span>
        </div>
        {bd.setupError && <p role="alert" className="text-sm text-amber-300">{bd.setupError}</p>}
        {bd.error && <p role="alert" className="text-sm text-amber-300">{bd.error}</p>}
        {missing.length > 0 && <p className="text-xs text-neutral-500">No latest upload right now for: {missing.join(', ')}.</p>}
        <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-center sm:p-5">
          <p className="text-sm uppercase tracking-wider text-neutral-400">Now playing{cur ? ` · ${cur.channel}` : ''}</p>
          <p className="mt-1 break-words text-2xl font-bold leading-tight text-neutral-100 sm:text-3xl lg:text-4xl">{bd.phase === 'IDLE' ? 'Press Start' : nowTitle}</p>
          {nxt && <div className="mt-4 border-t border-neutral-800 pt-3"><p className="text-sm uppercase tracking-wider text-neutral-500">Up next · {nxt.channel}</p><p className="mt-1 truncate text-xl text-neutral-200 sm:text-2xl">{nxt.title}</p></div>}
        </div>
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void addLink(); }}>
          <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Add a YouTube link" aria-label="Add a YouTube link" className="min-w-0 flex-1 rounded-md border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm text-neutral-100 placeholder:text-neutral-500" />
          <button type="submit" className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200">Add</button>
          {linkMsg && <span role="alert" className="w-full text-xs text-amber-300">{linkMsg}</span>}
          {added.length > 0 && <span className="w-full text-xs text-neutral-500">Adding a link restarts the players; press Start again.</span>}
        </form>
        {bd.log.length > 0 && (
          <details className="rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs text-neutral-400" open>
            <summary className="cursor-pointer text-neutral-300">Transition log</summary>
            <ul className="mt-1 space-y-0.5">{bd.log.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </details>
        )}
      </div>
    </section>
  );
}
