import { useEffect, useRef, useState } from 'react';
import './reel.css';
import { MIN_IMAGE_WIDTH, REEL_SLIDE_MS, ageLabel, firstGoodIndex, reelStep, type ReelSlide, type ReelState } from './newsReel';

const initialsOf = (s: string): string => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || 'N';

/**
 * Timed picture reel for the News Digest. Pictures only (videos show as a poster frame with a VIDEO badge, never played).
 * `count` is the running slide number worked out from the slot table, so the reel resumes where it left off.
 * `intoSlideMs` is how far into the current 9 s slide the clock is (drives the progress bar).
 */
export default function PictureReel({ pool, count, intoSlideMs, nowMs }: { pool: ReelSlide[]; count: number; intoSlideMs: number; nowMs: number }) {
  const state = useRef<ReelState | null>(null);
  const step = reelStep(state.current, pool, count);
  state.current = step.state;
  const frozen = step.state.frozen;
  const [bad, setBad] = useState<Record<string, boolean>>({});
  // A picture that failed or is too small is skipped (the reel moves to the next good one); the initials block only shows if every picture is bad.
  const goodIdx = frozen.length ? firstGoodIndex(frozen, step.index, bad) : -1;
  const curIdx = goodIdx >= 0 ? goodIdx : step.index;
  const cur = frozen.length ? frozen[curIdx] : undefined;
  const nextIdx = frozen.length > 1 ? firstGoodIndex(frozen, curIdx + 1, bad) : -1;
  const next = nextIdx >= 0 && nextIdx !== curIdx ? frozen[nextIdx] : undefined;

  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const [contain, setContain] = useState<Record<string, boolean>>({});
  const [outgoing, setOutgoing] = useState<ReelSlide | null>(null);
  const lastShown = useRef<ReelSlide | null>(null);
  const bar = useRef({ key: '', delay: 0 });

  // Keep the slide that just left on screen for the cross-fade, then drop it so only two images are ever mounted.
  useEffect(() => {
    const prev = lastShown.current;
    lastShown.current = cur ?? null;
    if (prev && cur && prev.id !== cur.id) {
      setOutgoing(prev);
      const t = window.setTimeout(() => setOutgoing(null), 900);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Preload the next picture and reject small ones before they are shown (they fall back to the initials block).
  useEffect(() => {
    if (!next || bad[next.id]) return undefined;
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => { if (img.naturalWidth < MIN_IMAGE_WIDTH) setBad((b) => ({ ...b, [next.id]: true })); };
    img.onerror = () => setBad((b) => ({ ...b, [next.id]: true }));
    img.src = next.image;
    return () => { img.onload = null; img.onerror = null; };
  }, [next?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!cur) return null;
  const barKey = `reel-${count}`;
  if (bar.current.key !== barKey) bar.current = { key: barKey, delay: -(((intoSlideMs % REEL_SLIDE_MS) + REEL_SLIDE_MS) % REEL_SLIDE_MS) };

  const slideView = (s: ReelSlide, role: 'cur' | 'out') => {
    const isBad = !!bad[s.id];
    return (
      <div className={`reel-slide reel-${role}`} key={`${role}-${s.id}`} aria-hidden={role === 'out'}>
        {isBad
          ? <span className="reel-nophoto" aria-hidden="true">{initialsOf(s.source)}</span>
          : <>
              {contain[s.id] ? <img className="reel-bg" src={s.image} alt="" aria-hidden="true" referrerPolicy="no-referrer" /> : null}
              <img
                className={`reel-img${contain[s.id] ? ' reel-contain' : ''}${loaded[s.id] || role === 'out' ? ' is-in' : ''}`}
                src={s.image}
                alt=""
                referrerPolicy="no-referrer"
                decoding="async"
                onLoad={(e) => {
                  const im = e.currentTarget;
                  if (im.naturalWidth < MIN_IMAGE_WIDTH) { setBad((b) => ({ ...b, [s.id]: true })); return; }
                  const box = im.parentElement;
                  if (box && box.clientWidth > 0 && box.clientHeight > 0 && im.naturalHeight > 0) {
                    const ratio = (im.naturalWidth / im.naturalHeight) / (box.clientWidth / box.clientHeight);
                    if (ratio < 0.8 || ratio > 1.3) setContain((c) => ({ ...c, [s.id]: true }));
                  }
                  setLoaded((l) => ({ ...l, [s.id]: true }));
                }}
                onError={() => setBad((b) => ({ ...b, [s.id]: true }))}
              />
            </>}
      </div>
    );
  };

  const body = (
    <>
      {outgoing && outgoing.id !== cur.id && !bad[outgoing.id] ? slideView(outgoing, 'out') : null}
      {slideView(cur, 'cur')}
      <div className="reel-scrim">
        <span className="reel-head">{cur.headline}</span>
        <span className="reel-meta">
          <span>{cur.source} · {ageLabel(cur.publishedMs, nowMs)}</span>
          {cur.kind === 'video' ? <span className="reel-badge">VIDEO</span> : null}
        </span>
      </div>
      <div className="reel-progress" key={barKey} style={{ animationDuration: `${REEL_SLIDE_MS}ms`, animationDelay: `${bar.current.delay}ms` }} />
    </>
  );

  return cur.url
    ? <a className="reel" href={cur.url} target="_blank" rel="noopener noreferrer" data-testid="news-reel" data-kind="digest-reel" aria-label={`${cur.headline} — ${cur.source} (opens in a new tab)`}>{body}</a>
    : <div className="reel" data-testid="news-reel" data-kind="digest-reel">{body}</div>;
}
