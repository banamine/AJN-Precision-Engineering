/* Real data for the On Air side panels and ticker. Every value comes from an existing app source; when a source is empty or failed the
 * panel says so (or is left out of the rotation), it never shows made-up content. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDigest } from '../hooks/useDigest';
import { AJN_PLAYOUT as E } from './engine.js';
import { PREFS_KEY, defaultUnits, describeCode, forecastUrl, parseForecast, parsePrefs, placeLabel, tempUnit, toTemp, toWind, windUnit, type WeatherPlace, type WeatherReport } from '../utils/weather';
import type { Edition } from '../utils/dailyEdition';
import { buildDigestLines, splitNews } from './newsMerge';
import type { CityPhotoResponse, CityPhoto } from '../../server/cityPhotos';
/** Same key the server uses for the city (see server/cityPhotos.ts CITY_CATEGORIES). */
export const cityKeyOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** A news item. `url`, `image`, `blurb` and `platform` come from Citizen Free Press / the extra feeds; text is shown as plain text only. */
export interface Headline { id: string; text: string; publishedMs: number; source: string; url?: string; image?: string; blurb?: string; platform?: 'x' | 'rumble' | 'youtube' | 'archive'; video?: boolean }
export interface OnThisDay { date: string; title: string }
/** One real Archive.org item from /api/onair/on-this-day (usgovernmentmirrors, dated today's month/day in an earlier year). */
export interface ArchiveItem { identifier: string; title: string; collectionName: string; date: string; year: number; mediatype: 'texts' | 'audio' | 'movies'; thumbnail: string; url: string }
export interface OnAirData {
  headlines: Headline[]; /** News slide pool (48 h); `headlines` is the ticker (short window). */ newsItems: Headline[]; /** Recent posts from the AJN account's Substack subscriptions (7 days). */ substackItems: Headline[]; digestLines: string[]; weatherLines: string[] | null; onThisDay: OnThisDay | null; archiveItems: ArchiveItem[];
  /** Weather card background for the city on screen (null until loaded, or when none is available). */
  weatherPhoto: CityPhoto | null;
  digestStatus: 'loading' | 'ready' | 'error';
}
const WEATHER_POLL_MS = 15 * 60_000;
const DIGEST_MAX_LINES = 12;
/** The weather panel rotates through these cities, one per appearance of the panel. Mostly U.S. cities with a Canadian one every few turns; neighbours in the list are in different parts of the country. */
const place = (name: string, region: string, country: 'United States' | 'Canada', latitude: number, longitude: number): WeatherPlace => ({ name, region, country, latitude, longitude });
export const WEATHER_CITIES: readonly WeatherPlace[] = [
  place('New York City', 'New York', 'United States', 40.7128, -74.006),
  place('Denver', 'Colorado', 'United States', 39.7392, -104.9903),
  place('Seattle', 'Washington', 'United States', 47.6062, -122.3321),
  place('Toronto', 'Ontario', 'Canada', 43.6532, -79.3832),
  place('Miami', 'Florida', 'United States', 25.7617, -80.1918),
  place('Chicago', 'Illinois', 'United States', 41.8781, -87.6298),
  place('Phoenix', 'Arizona', 'United States', 33.4484, -112.074),
  place('Vancouver', 'British Columbia', 'Canada', 49.2827, -123.1207),
  place('Boston', 'Massachusetts', 'United States', 42.3601, -71.0589),
  place('Austin', 'Texas', 'United States', 30.2672, -97.7431),
  place('San Francisco', 'California', 'United States', 37.7749, -122.4194),
  place('Montreal', 'Quebec', 'Canada', 45.5017, -73.5673),
  place('Atlanta', 'Georgia', 'United States', 33.749, -84.388),
  place('Salt Lake City', 'Utah', 'United States', 40.7608, -111.891),
  place('Los Angeles', 'California', 'United States', 34.0522, -118.2437),
  place('Ottawa', 'Ontario', 'Canada', 45.4215, -75.6972),
  place('Washington DC', 'District of Columbia', 'United States', 38.9072, -77.0369),
  place('Houston', 'Texas', 'United States', 29.7604, -95.3698),
  place('Orlando', 'Florida', 'United States', 28.5383, -81.3792),
  place('Calgary', 'Alberta', 'Canada', 51.0447, -114.0719),
  place('Charlotte', 'North Carolina', 'United States', 35.2271, -80.8431),
  place('Nashville', 'Tennessee', 'United States', 36.1627, -86.7816),
  place('Quebec City', 'Quebec', 'Canada', 46.8139, -71.208),
];
/** The city for the Nth appearance of the weather panel (0, 1, 2, ...). Pure; wraps. */
export const weatherCityForTurn = (turn: number): WeatherPlace => WEATHER_CITIES[((turn % WEATHER_CITIES.length) + WEATHER_CITIES.length) % WEATHER_CITIES.length];

/** `weatherTurn`: which appearance of the weather panel is next (the page advances it each time the panel leaves the screen, so the next city is already loaded when it comes round). */
export function useOnAirData(_edition: Edition | null, nowMs: number, headlineMaxAgeHours: number, weatherTurn = 0): OnAirData {
  const digest = useDigest();
  const [weather, setWeather] = useState<{ report: WeatherReport; label: string; units: 'us' | 'metric' } | null>(null);
  const weatherCache = useRef(new Map<string, { report: WeatherReport }>());
  const [onThisDay, setOnThisDay] = useState<OnThisDay | null>(null);
  // One random value per page load: the photo for each city stays the same while the page is open, and changes on a reload.
  const photoSeed = useRef(Math.random().toString(36).slice(2, 12));
  const photoCache = useRef(new Map<string, CityPhoto | null>());
  const [weatherPhoto, setWeatherPhoto] = useState<CityPhoto | null>(null);

  // Weather: one city per appearance of the weather panel (WEATHER_CITIES in order). The forecast is fetched as soon as the city is next in line and re-fetched after 15 minutes.
  const city = weatherCityForTurn(weatherTurn);
  const cityKey = placeLabel(city);
  useEffect(() => {
    let units: 'us' | 'metric' = defaultUnits(navigator.language);
    try { units = parsePrefs(window.localStorage.getItem(PREFS_KEY)).units ?? units; } catch { /* keep default */ }
    const cached = weatherCache.current.get(cityKey);
    if (cached && Date.now() - cached.report.fetchedAt < WEATHER_POLL_MS) { setWeather({ report: cached.report, label: cityKey, units }); return undefined; }
    let alive = true; const ctl = new AbortController();
    (async (): Promise<void> => {
      try {
        const r = await fetch(forecastUrl(city), { signal: ctl.signal });
        if (!r.ok) throw new Error(`weather HTTP ${r.status}`);
        const report = parseForecast(await r.json(), Date.now());
        if (alive && report) { weatherCache.current.set(cityKey, { report }); setWeather({ report, label: cityKey, units }); }
      } catch { /* AbortError or a failed fetch: keep the last city's report; the panel is built only from what was fetched */ }
    })();
    return () => { alive = false; ctl.abort(); };
  }, [cityKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // City photo: one request per city per page session (the server caches the list for a day). Failure or no photo = no background, never a broken image.
  const photoKey = cityKeyOf(city.name);
  useEffect(() => {
    const have = photoCache.current;
    if (have.has(photoKey)) { setWeatherPhoto(have.get(photoKey) ?? null); return undefined; }
    setWeatherPhoto(null);
    let alive = true; const ctl = new AbortController();
    (async (): Promise<void> => {
      try {
        const r = await fetch(`/api/onair/city-photo?city=${encodeURIComponent(photoKey)}&seed=${photoSeed.current}`, { signal: ctl.signal, cache: 'no-store' });
        const j = (await r.json()) as CityPhotoResponse;
        const photo = r.ok && j.status === 'ok' && j.photo && /^https:\/\//.test(j.photo.url) ? j.photo : null;
        if (j.status !== 'error') have.set(photoKey, photo);   // an error is retried the next time the city comes round
        if (alive) setWeatherPhoto(photo);
      } catch { /* AbortError or network failure: no background */ }
    })();
    return () => { alive = false; ctl.abort(); };
  }, [photoKey]);

  // On this day: the Rush Limbaugh library has a recording for today's calendar date in an earlier year.
  const denverDay = useMemo(() => { const p = E.denverParts(nowMs) as { month: number; day: number }; return `${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`; }, [Math.floor(nowMs / 3_600_000)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let alive = true;
    import('../data/rushIndex.json').then((mod) => {
      if (!alive) return;
      const rows = (mod.default as unknown as Array<{ date?: string; role?: string }>).filter((r) => typeof r.date === 'string' && r.date.slice(5) === denverDay && (!r.role || r.role === 'full-show'));
      if (!rows.length) { setOnThisDay(null); return; }
      const pick = rows[rows.length - 1];
      setOnThisDay({ date: pick.date as string, title: 'The Rush Limbaugh Show' });
    }).catch(() => { if (alive) setOnThisDay(null); });
    return () => { alive = false; };
  }, [denverDay]);

  // From the Archive: server builds the day's list in the background (202 = building). Accept only a list generated for TODAY's Denver month/day; anything else hides the panel.
  const [archiveItems, setArchiveItems] = useState<ArchiveItem[]>([]);
  useEffect(() => {
    let alive = true, timer: number | undefined; const ctl = new AbortController(); let tries = 0;
    setArchiveItems([]);
    const load = async (): Promise<void> => {
      let retryMs = 0;
      try {
        const r = await fetch('/api/onair/on-this-day', { signal: ctl.signal, cache: 'no-store' });
        const j = (await r.json().catch(() => null)) as { status?: string; generatedFor?: string; items?: ArchiveItem[] } | null;
        if (r.ok && j?.status === 'ok' && j.generatedFor === denverDay && Array.isArray(j.items)) { if (alive) setArchiveItems(j.items.filter((i) => i && i.url && i.title && i.mediatype !== 'audio')); return; }
        if (r.status === 202 && tries < 40) retryMs = 15_000;          // still building: ask again shortly
        else if (r.status >= 500 && tries < 6) retryMs = 10 * 60_000;  // unavailable: try again later, panel stays hidden meanwhile
      } catch (e) { if ((e as Error).name === 'AbortError') return; if (tries < 6) retryMs = 10 * 60_000; }
      tries += 1;
      if (alive && retryMs) timer = window.setTimeout(() => { void load(); }, retryMs);
    };
    void load();
    return () => { alive = false; ctl.abort(); if (timer) window.clearTimeout(timer); };
  }, [denverDay]);

  // More news: 13 public RSS feeds fetched by the server (/api/onair/extra-news). Failure leaves the digest headlines as they were; nothing is invented.
  const [extraNews, setExtraNews] = useState<Headline[]>([]);
  useEffect(() => {
    let alive = true, timer: number | undefined; const ctl = new AbortController();
    const load = async (): Promise<void> => {
      let next = 15 * 60_000;
      try {
        const r = await fetch('/api/onair/extra-news', { signal: ctl.signal, cache: 'no-store' });
        const j = (await r.json().catch(() => null)) as { status?: string; items?: Array<{ id: string; title: string; source: string; publishedAt: string; url?: string; image?: string }> } | null;
        if (r.ok && j?.status === 'ok' && Array.isArray(j.items)) { if (alive) setExtraNews(j.items.filter((i) => i && i.title && Number.isFinite(Date.parse(i.publishedAt))).map((i) => ({ id: i.id, text: i.title, publishedMs: Date.parse(i.publishedAt), source: i.source, url: typeof i.url === 'string' && /^https:\/\//.test(i.url) ? i.url : undefined, image: typeof i.image === 'string' && /^https:\/\//.test(i.image) ? i.image : undefined }))); }
        else next = 2 * 60_000;
      } catch (e) { if ((e as Error).name === 'AbortError') return; next = 2 * 60_000; }
      if (alive) timer = window.setTimeout(() => { void load(); }, next);
    };
    void load();
    return () => { alive = false; ctl.abort(); if (timer) window.clearTimeout(timer); };
  }, []);

  // Substack: posts from the AJN account's subscriptions, read by the server (/api/onair/substack-news). Failure or an empty list adds nothing.
  const [substackItems, setSubstackItems] = useState<Headline[]>([]);
  useEffect(() => {
    let alive = true, timer: number | undefined; const ctl = new AbortController();
    const load = async (): Promise<void> => {
      let next = 30 * 60_000;
      try {
        const r = await fetch('/api/onair/substack-news', { signal: ctl.signal, cache: 'no-store' });
        const j = (await r.json().catch(() => null)) as { status?: string; items?: Array<{ id: string; title: string; url: string; source: string; publishedAt: string; image?: string; video?: boolean }> } | null;
        if (r.ok && j?.status === 'ok' && Array.isArray(j.items)) {
          if (alive) setSubstackItems(j.items.filter((i) => i && i.title && /^https:\/\//.test(i.url) && Number.isFinite(Date.parse(i.publishedAt)))
            .map((i): Headline => ({ id: i.id, text: i.title, publishedMs: Date.parse(i.publishedAt), source: i.source, url: i.url, image: typeof i.image === 'string' && /^https:\/\//.test(i.image) ? i.image : undefined, video: i.video === true })));
        } else next = 3 * 60_000;
      } catch (e) { if ((e as Error).name === 'AbortError') return; next = 3 * 60_000; }
      if (alive) timer = window.setTimeout(() => { void load(); }, next);
    };
    void load();
    return () => { alive = false; ctl.abort(); if (timer) window.clearTimeout(timer); };
  }, []);

  // Citizen Free Press: the server reads the public feed slowly (one request a minute, as the site asks) and sends only finished items. Failure or an empty list adds nothing.
  const [cfpNews, setCfpNews] = useState<Headline[]>([]);
  useEffect(() => {
    let alive = true, timer: number | undefined; const ctl = new AbortController();
    const load = async (): Promise<void> => {
      let next = 2 * 60_000;
      try {
        const r = await fetch('/api/onair/cfp-news', { signal: ctl.signal, cache: 'no-store' });
        const j = (await r.json().catch(() => null)) as { status?: string; pending?: number; items?: Array<{ id: string; title: string; url: string; outlet: string; publishedAt: string; image: string | null; blurb: string | null; platform: Headline['platform'] | null }> } | null;
        if (r.ok && j && Array.isArray(j.items)) {
          const items = j.items.filter((i) => i && i.title && i.outlet && /^https?:\/\//.test(i.url) && Number.isFinite(Date.parse(i.publishedAt)))
            .map((i): Headline => ({ id: i.id, text: i.title, publishedMs: Date.parse(i.publishedAt), source: i.outlet, url: i.url, image: i.image && /^https:\/\//.test(i.image) ? i.image : undefined, blurb: i.blurb || undefined, platform: i.platform || undefined }));
          if (alive) setCfpNews(items);
          next = j.status === 'building' || (j.pending ?? 0) > 0 ? 60_000 : 10 * 60_000;
        }
      } catch (e) { if ((e as Error).name === 'AbortError') return; }
      if (alive) timer = window.setTimeout(() => { void load(); }, next);
    };
    void load();
    return () => { alive = false; ctl.abort(); if (timer) window.clearTimeout(timer); };
  }, []);

  const dig = digest.data?.digest ?? null;
  const { headlines, newsItems } = useMemo(() => {
    const items = (dig?.top ?? []).filter((i) => i.publishedAt && Number.isFinite(Date.parse(i.publishedAt)));
    const mapped = items.map((i): Headline => ({ id: i.id, text: i.title, publishedMs: Date.parse(i.publishedAt as string), source: i.source, url: /^https:\/\//.test(i.url) ? i.url : undefined, image: i.imageUrl && /^https:\/\//.test(i.imageUrl) ? i.imageUrl : undefined }));
    const { ticker, slide } = splitNews([...mapped, ...extraNews, ...cfpNews], nowMs, headlineMaxAgeHours);
    return { headlines: ticker, newsItems: slide };
  }, [dig, extraNews, cfpNews, Math.floor(nowMs / 60_000), headlineMaxAgeHours]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Digest panel: the 4 briefing stories first, then the newest ticker headlines (RSS feeds and Citizen Free Press included), no repeats, up to DIGEST_MAX_LINES. */
  const digestLines = useMemo(() => buildDigestLines((dig?.briefing ?? []).slice(0, 4).map((b) => b.headline), headlines, DIGEST_MAX_LINES), [dig, headlines]);
  const weatherLines = useMemo<string[] | null>(() => {
    if (!weather) return null;
    const { report: r, units, label } = weather; const c = r.current; const d0 = r.days[0];
    return [
      `${label} — ${toTemp(c.temperature, units)}${tempUnit(units)} · ${describeCode(c.code)}`,
      `Wind ${toWind(c.windKmh, units)} ${windUnit(units)} · Humidity ${Math.round(c.humidity)}%`,
      d0 ? `Today: high ${toTemp(d0.high, units)}${tempUnit(units)} · low ${toTemp(d0.low, units)}${tempUnit(units)}` : '',
    ].filter(Boolean);
  }, [weather]);
  return { headlines, newsItems, substackItems, digestLines, weatherLines, onThisDay, archiveItems, weatherPhoto, digestStatus: digest.phase };
}
