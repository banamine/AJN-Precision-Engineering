import { useEffect, useState } from 'react';
import { archivePathOf } from './OnAirCaptions';

/** One CBS Radio Mystery Theater episode, as public/data/cbsrmt-episodes.json stores it (built by tools/metadata/build_cbsrmt_episodes.py). */
export interface OtrEpisodeInfo {
  series: string;
  number: number;
  /** YYYY-MM-DD of the original broadcast. */
  aired: string;
  title: string;
  genre: string;
  showType: string;
  /** e.g. "Adapted from the Edgar Allan Poe classic"; empty when the story is an original. */
  adapted: string;
  description: string;
}

type Row = [number, string, string, string, string, string, string];
interface CatalogFile { schemaVersion: number; series: string; archiveIdentifier: string; episodes: Record<string, Row> }
export interface OtrCatalog { series: string; archiveIdentifier: string; episodes: Record<string, Row> }

export const CBSRMT_CATALOG_URL = '/data/cbsrmt-episodes.json';

/**
 * Archive item id and file name from a playing source: a proxy URL (`/api/archive/proxy?path=…`) or a `/download/…` path.
 * File names are decoded, so "CBSRMT%2074-01-06%20(1)…" and "CBSRMT 74-01-06 (1)…" both match the catalog key.
 */
export function archiveFileOf(src: string | undefined): { identifier: string; file: string } | null {
  const path = archivePathOf(src) ?? (src && src.startsWith('/download/') ? src : undefined);
  if (!path) return null;
  const parts = path.split('?')[0].split('/').filter(Boolean); // ['download', identifier, ...file]
  if (parts[0] !== 'download' || parts.length < 3) return null;
  const dec = (s: string): string => { try { return decodeURIComponent(s); } catch { return s; } };
  return { identifier: dec(parts[1]), file: parts.slice(2).map(dec).join('/') };
}

/** Exact lookup by Archive file name (never by the "(NNN)" in it: two files carry the wrong number). */
export function lookupOtrEpisode(catalog: OtrCatalog | null, src: string | undefined): OtrEpisodeInfo | null {
  if (!catalog) return null;
  const f = archiveFileOf(src);
  if (!f || f.identifier !== catalog.archiveIdentifier) return null;
  const r = catalog.episodes[f.file];
  if (!r) return null;
  return { series: catalog.series, number: r[0], aired: r[1], title: r[2], genre: r[3], showType: r[4], adapted: r[5], description: r[6] };
}

/** "1974-12-10" -> "December 10, 1974" (dates are calendar days, so no time zone is applied). */
export function airedLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

let catalogPromise: Promise<OtrCatalog | null> | null = null;

/** Loads the catalog once per page. A failed load is logged and retried on the next OTR episode, not cached. */
export function loadCbsrmtCatalog(): Promise<OtrCatalog | null> {
  if (!catalogPromise) {
    catalogPromise = fetch(CBSRMT_CATALOG_URL)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<CatalogFile>; })
      .then((j) => {
        if (j?.schemaVersion !== 1 || !j.episodes) throw new Error('unexpected file format');
        return { series: j.series, archiveIdentifier: j.archiveIdentifier, episodes: j.episodes };
      })
      .catch((err: unknown) => {
        console.warn(`[on-air] CBS Radio Mystery Theater descriptions unavailable: ${err instanceof Error ? err.message : String(err)}`);
        catalogPromise = null;
        return null;
      });
  }
  return catalogPromise;
}

/** Item ids whose files the catalog describes. Anything else never triggers the download. */
const CATALOG_ITEMS = new Set(['cbsrmt-74-02-08-33-conspiracy-to-defraud']);

/** Episode details for the clip on air, or null (not a catalogued OTR file, catalog still loading, or catalog unavailable). */
export function useOtrEpisodeInfo(src: string | undefined): OtrEpisodeInfo | null {
  const f = archiveFileOf(src);
  const wanted = !!f && CATALOG_ITEMS.has(f.identifier);
  const [catalog, setCatalog] = useState<OtrCatalog | null>(null);
  useEffect(() => {
    if (!wanted || catalog) return;
    let live = true;
    void loadCbsrmtCatalog().then((c) => { if (live && c) setCatalog(c); });
    return () => { live = false; };
  }, [wanted, src, catalog]);
  return wanted ? lookupOtrEpisode(catalog, src) : null;
}
