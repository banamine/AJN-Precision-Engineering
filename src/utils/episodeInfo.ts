/* Episode date, show notes and chapters, as the show's own feed gives them. Pure helpers shared by server and player.
 * Notes are turned into PLAIN TEXT (React escapes it; no HTML is ever injected). Nothing is invented. */
export interface Chapter { start: number; title: string }
export const NOTES_MAX = 12_000;
const CHAPTERS_MAX = 200;

const EXTRA: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…', bull: '•', middot: '·' };
const entities = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] !== '#') return EXTRA[e.toLowerCase()] ?? m;
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
});

export function htmlToText(html: string): string {
  const text = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\b[^>]*>|<\/(p|div|li|h[1-6]|ul|ol|tr)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<\/?[a-z!][^>]*>/gi, '');
  return entities(text).split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => !/\barchive(\.org)?\b/i.test(l))   // the app never shows that word
    .join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, NOTES_MAX);
}

const clock = (v: string): number | null => {
  const p = v.trim().split(':').map(Number);
  if (!p.length || p.length > 3 || p.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return Math.floor(p.reduce((a, n) => a * 60 + n, 0));
};

const tidy = (list: Chapter[], duration?: number): Chapter[] => {
  const out: Chapter[] = [];
  for (const c of list) {
    if (duration && c.start >= duration) continue;
    if (out.length && c.start <= out[out.length - 1].start) continue;
    out.push(c);
  }
  return out.slice(0, CHAPTERS_MAX);
};

/** Podlove inline chapters: <psc:chapter start="00:12:30" title="..."/> */
export function pscChapters(itemXml: string, duration?: number): Chapter[] {
  const found: Chapter[] = [];
  for (const m of itemXml.matchAll(/<psc:chapter\b([^>]*)>/gi)) {
    const start = clock(/\bstart="([^"]*)"/i.exec(m[1])?.[1] ?? 'x');
    const title = entities(/\btitle="([^"]*)"/i.exec(m[1])?.[1] ?? '').trim();
    if (start !== null && title) found.push({ start, title: title.slice(0, 140) });
  }
  const out = tidy(found.sort((a, b) => a.start - b.start), duration);
  return out.length >= 2 ? out : [];
}

/** Timestamp lines in the notes: "(00:00) Title", "00:00 - Title", "1:04:30 Title". Needs 3 or more, in order. */
export function noteChapters(notes: string, duration?: number): Chapter[] {
  const found: Chapter[] = [];
  for (const line of notes.split('\n')) {
    const m = /^(?:•\s*)?[([]?(\d{1,2}:\d{2}(?::\d{2})?)[)\]]?\s*[-–—:|]?\s*(\S.*)$/.exec(line);
    if (!m || /^([ap]\.?m\.?\b)/i.test(m[2])) continue;
    const start = clock(m[1]);
    if (start !== null) found.push({ start, title: m[2].slice(0, 140) });
  }
  const out = tidy(found, duration);
  return out.length >= 3 ? out : [];
}

const dayKey = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Denver' });
/** "Today · Tuesday, Dec 8" — Denver days. The year is added when it is not this year. */
export function episodeDateLabel(publishedAt: number, now: number = Date.now()): string {
  const day = dayKey(publishedAt); const today = dayKey(now);
  const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const long = new Date(publishedAt).toLocaleDateString('en-US', { timeZone: 'America/Denver', weekday: 'long', month: 'short', day: 'numeric', ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' as const } : {}) });
  return day === today ? `Today · ${long}` : day === yesterday ? `Yesterday · ${long}` : long;
}
