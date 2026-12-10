/* "From the Library · On This Day" panel body. One entry at a time: Declassified Desk stories (news-article cards, click to open the story window),
 * real Archive items from the library, and the library recording. Full text wrapped, never ellipsised by line.
 * Library items are display only: no links leave the page. */
import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ArchiveItem, OnThisDay } from './useOnAirData';
import type { RankedStory } from '../desk/onThisDay';
import { dateLine } from '../desk/onThisDay';
import { buildEntries, pickEntry, ITEM_DWELL_MS, NEWS_PER_SLIDE, NEWS_MAX_SLIDES, diverseHeadlines, dwellOf } from './archiveEntries';
import { AJN_PLAYOUT as E } from './engine.js';
import type { Headline } from './useOnAirData';
import type { DeskItem } from '../desk/useDesk';

export const ARCHIVE_DWELL_MS = ITEM_DWELL_MS;
const KIND: Record<ArchiveItem['mediatype'], string> = { texts: 'READ', audio: 'LISTEN', movies: 'WATCH' };

function sourceColor(source: string): { bg: string; fg: string; solid: string } {
  let hash = 0;
  for (let i = 0; i < source.length; i++) hash = (hash * 31 + source.charCodeAt(i)) % 1000;
  const hue = (hash % 8) * (360 / 8);
  return {
    bg: `hsla(${hue}, 70%, 45%, 0.25)`,
    fg: `hsl(${hue}, 85%, 75%)`,
    solid: `hsl(${hue}, 62%, 34%)`,
  };
}


const initialsOf = (source: string): string => { const w = source.trim().split(/\s+/).filter(Boolean); return (w.length > 1 ? w.map((x) => x[0]).join('') : source.trim()).slice(0, 3).toUpperCase(); };
/** One news row. Picture row when there is a picture or a blurb (a coloured block with the outlet's initials stands in for a missing or failed picture),
 *  slim headline-only row otherwise (X, Rumble, YouTube and plain feed items). All outside text is rendered as plain text; the link is never shown,
 *  the row opens the source article in a new tab (http/https only) without touching playback. */
function NewsRow({ h, nowMs }: { h: Headline; nowMs: number }) {
  const [imgBad, setImgBad] = useState(false);
  const sc = sourceColor(h.source);
  const pic = !!(h.image || h.blurb);
  const url = h.url && /^https?:\/\//i.test(h.url) ? h.url : null;
  const open = (): void => { if (url) window.open(url, '_blank', 'noopener,noreferrer'); };
  const link = url ? { role: 'link' as const, tabIndex: 0, 'aria-label': `Open source article: ${h.text}`, onClick: open, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } } } : {};
  const meta = (
    <span className="arch-news-meta">
      <span className="arch-source-pill" data-platform={h.platform ?? undefined} style={h.platform ? undefined : { background: sc.bg, color: sc.fg }}>{h.source}</span>
      <span className="arch-news-age">{E.relativeAge(h.publishedMs, nowMs)}</span>
    </span>
  );
  return (
    <span className={`arch-news-row ${pic ? 'is-picture' : 'is-slim'}${url ? ' is-link' : ''}`} data-testid="onair-news-row" {...link}>
      {pic && (
        <span className="arch-news-thumb">
          {h.image && !imgBad
            ? <img src={h.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImgBad(true)} />
            : <span className="arch-news-fallback" style={{ background: `linear-gradient(135deg, ${sc.solid} 0%, #0d121d 100%)` }}>{initialsOf(h.source)}</span>}
        </span>
      )}
      <span className="arch-news-body">
        {meta}
        <span className="arch-news-head">{h.text}</span>
        {pic && h.blurb && <span className="arch-news-blurb">{h.blurb}</span>}
      </span>
    </span>
  );
}

export default function ArchiveOnThisDay({ items, rush, stories = [], headlines = [], nowMs, entryClockMs, compact, onOpenStory, big, captionHost }: { entryClockMs?: number; headlines?: Headline[]; big?: boolean; captionHost?: HTMLElement | null; items: ArchiveItem[]; rush: OnThisDay | null; stories?: RankedStory[]; nowMs: number; compact: boolean; onOpenStory?: (item: DeskItem, dateLabel: string, el: HTMLElement) => void }) {
  const [bad, setBad] = useState<Record<string, boolean>>({});
  const bar = useRef({ key: '', delay: 0, pct: 0 });
  // Library items that are already a Desk story (same Archive item) are shown once, as the story. The big panel now carries the remaining library items
  // between the stories; only the Rush recording stays out of it.
  const storyIds = useMemo(() => new Set(stories.map((s) => s.item.archiveId)), [stories]);
  const libItems = useMemo(() => items.filter((i) => !storyIds.has(i.identifier)), [items, storyIds]);
  // Current news (real headlines only; none means no news slides) runs in the big panel between the stories.
  const newsPool = useMemo(() => (big ? diverseHeadlines(headlines, NEWS_PER_SLIDE * NEWS_MAX_SLIDES) : []), [big, headlines]);
  const newsSlides = Math.min(NEWS_MAX_SLIDES, Math.ceil(newsPool.length / NEWS_PER_SLIDE));
  const entries = buildEntries(stories.length, stories.filter((s) => s.near).length, libItems.length, !big && !!rush, newsSlides);
  // entryClockMs is a resume clock: it only advances while this panel is on screen, so the slide order carries on where it left off. Ages still use real time (nowMs).
  const pick = pickEntry(entries, entryClockMs ?? nowMs);
  if (!pick) return null;
  const { entry, n, total } = pick;
  const dwell = dwellOf(entry);
  const counter = total > 1 ? <span className="arch-count">{n}/{total}</span> : null;
  // The bar starts where the slide really is (a page loaded mid-slide does not restart it), and keeps that start while the page re-renders.
  const barKey = `prog-${entry.kind}-${entry.index}-${pick.round}`;
  if (bar.current.key !== barKey) bar.current = { key: barKey, delay: -pick.elapsedMs, pct: Math.round((pick.elapsedMs / dwell) * 100) };
  const progressBar = big ? <div className="slide-progress-bar" key={barKey} style={{ animationDuration: `${dwell}ms`, animationDelay: `${bar.current.delay}ms`, ['--elapsed' as string]: `${bar.current.pct}%` }} /> : null;
  if (entry.kind === 'news') {
    const slice = newsPool.slice(entry.index * NEWS_PER_SLIDE, (entry.index + 1) * NEWS_PER_SLIDE);
    return (
      <div className="arch-news" key={`news-${entry.index}`} data-testid="onair-news-slide" data-kind="news">
        <span className="arch-news-label">NEWS NOW</span>
        <span className="arch-news-stack">{slice.map((h) => <NewsRow key={h.id} h={h} nowMs={nowMs} />)}</span>
        {counter}
        {progressBar}
      </div>
    );
  }
  if (entry.kind === 'story') {
    const r = stories[entry.index]; const st = r.item; const label = dateLine(r, st.year);
    const isScan = /scan|page|doc/i.test(st.thumbUrl);
    return (
      <button type="button" className={compact ? 'arch-story compact' : 'arch-story'} key={`story-${st.id}`} onClick={(e) => onOpenStory?.(st, label, e.currentTarget)} data-testid="desk-story-item" aria-label={`Open story: ${st.headline}`} data-kind="story">
        {(!st.thumbUrl || bad[st.id]) ? <span className="arch-story-nophoto" aria-hidden="true">{initialsOf(st.source)}</span> : <img className="arch-story-img" style={isScan ? { objectFit: 'contain', background: '#0b0d14' } : { objectFit: 'cover', objectPosition: 'center 30%' }} src={st.thumbUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad((b) => ({ ...b, [st.id]: true }))} />}
        <span className="arch-story-text">
          <span className="arch-story-dateline">{label} · {st.source}</span>
          <span className="arch-story-head">{st.headline}</span>
          <span className="arch-story-lead">{st.lead}</span>
          <span className="arch-story-tag">{isScan ? 'SCANNED DOCUMENT · ' : ''}DECLASSIFIED DESK · tap to read</span>
        </span>
        {counter}
        {progressBar}
      </button>
    );
  }
  if (entry.kind === 'rush' && rush) {
    return (
      <div className="arch-item arch-static" key="rush" data-testid="archive-otd-item" data-kind="archive">
        <span className="arch-text"><span className="arch-meta"><b>{rush.date.slice(0, 4)}</b> · LIBRARY</span><span className="arch-title">{rush.title}</span><span className="arch-col">Library recording · {rush.date}</span></span>
        {counter}
        {progressBar}
      </div>
    );
  }
  const it = libItems[entry.index];
  if (!it) return null;
  const img = !bad[it.identifier] && <img className="arch-thumb" style={{ objectFit: 'cover', objectPosition: 'center 30%' }} src={it.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad((b) => ({ ...b, [it.identifier]: true }))} />;
  if (big) {
    const isScan = /scan|page|doc/i.test(it.thumbnail) || it.mediatype === 'texts';
    const caption = `${it.year} · ${KIND[it.mediatype]} · ${it.title} · ${it.collectionName}`;
    return (
      <div className="arch-story arch-big-two-col arch-static" key={it.identifier} data-testid="archive-otd-item" data-kind="archive">
        {!bad[it.identifier] && <img className="arch-story-img" style={isScan ? { objectFit: 'contain', background: '#0b0d14' } : { objectFit: 'cover', objectPosition: 'center 30%' }} src={it.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad((b) => ({ ...b, [it.identifier]: true }))} />}
        <span className="arch-story-text">
          <span className="arch-story-dateline">{it.year} · {KIND[it.mediatype]}</span>
          <span className="arch-story-head">{it.title}</span>
          <span className="arch-story-lead">{it.collectionName}</span>
          <span className="arch-story-tag">{isScan ? 'SCANNED DOCUMENT · ' : ''}ARCHIVE ITEM</span>
        </span>
        {captionHost ? createPortal(<span title={caption}>{caption}</span>, captionHost) : null}
        {counter}
        {progressBar}
      </div>
    );
  }
  return (
    <div className={compact ? 'arch-item compact arch-static' : 'arch-item arch-static'} key={it.identifier} data-testid="archive-otd-item" data-kind="archive">
      {img}
      <span className="arch-text">
        <span className="arch-meta"><b>{it.year}</b> · {KIND[it.mediatype]}</span>
        <span className="arch-title">{it.title}</span>
        <span className="arch-col">{it.collectionName}</span>
      </span>
      {counter}
    </div>
  );
}
