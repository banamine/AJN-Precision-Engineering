import { createPortal } from 'react-dom';
import React, { useEffect, useRef, useState } from 'react';
import {
  Home,
  Tv,
  PlayCircle,
  FolderArchive,
  Search,
  Radio,
  Newspaper,
  History as HistoryIcon,
  Bookmark,
  ChevronDown,
  X,
  Box,
  Settings2,
  Activity,
  CloudSun,
  HelpCircle,
  Info,
  Clapperboard,
  RadioTower,
  FileSearch,
  Music,
  Landmark,
  Film,
} from 'lucide-react';
import { Destination, NowPlayingMedia, PlayProgramCallback } from '../types';
import { SuggestInput } from './SuggestInput';
import type { SuggestCandidate } from '../utils/suggest';
import { StatusIndicators } from './StatusIndicators';
import { useAjnAppearance } from './ajn-platform-redesign/AppearanceProvider';
import { useNavMenus } from '../hooks/useNavMenus';

interface NavigationProps {
  currentDestination: Destination;
  onNavigate: (dest: Destination) => void;
  nowPlaying: NowPlayingMedia | null;
  /** Header search submit. Omitted → the search icon just opens the Search view. */
  onSearch?: (query: string) => void;
  /** Candidates for the auto-fill dropdown (recent searches, favorites, history, seed topics). */
  suggestions?: SuggestCandidate[];
  /** Used by the News status report's "Play" buttons (opened only on click). */
  onPlayProgram?: PlayProgramCallback;
  /** Opens the Start Guide. Omitted → no Start Guide button. */
  onOpenStartGuide?: () => void;
  /** Opens the app status modal (offline, news freshness, manifest). Omitted → no info button. */
  onOpenInfo?: () => void;
  /** Radio dropdown (top bar): open state, toggle, and whether something is playing. */
  radioOpen?: boolean;
  onToggleRadio?: () => void;
}

interface NavItemConfig {
  id: Destination;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}

const PRIMARY_DESTINATIONS: NavItemConfig[] = [
  { id: 'home', label: 'Discover', icon: Home, description: 'Live broadcast & featured feeds' },
  { id: 'tv-guide', label: 'Live TV Guide', icon: Tv, description: '24-hour program schedule grid' },
  { id: 'player', label: 'Player', icon: PlayCircle, description: 'Active broadcast monitor' },
  { id: 'news', label: 'News', icon: Newspaper, description: 'Rumble, YouTube & Banned Video walls' },
  { id: 'radio', label: 'Listen', icon: Radio, description: 'Live radio presets & audio episodes' },
  { id: 'history', label: 'History', icon: HistoryIcon, description: 'Everything you have played' },
  { id: 'library', label: 'Archive Vault', icon: FolderArchive, description: 'Curated archives & vaults' },
  { id: 'search', label: 'Search', icon: Search, description: 'TV News search' },
  { id: 'watch-later', label: 'Watch Later', icon: Bookmark, description: 'Saved, and half-played, to finish later' },
  { id: 'shows', label: 'Shows', icon: Clapperboard, description: 'Browse shows by channel' },
];

const DESKTOP_PRIMARY: NavItemConfig[] = [
  PRIMARY_DESTINATIONS[0],
  PRIMARY_DESTINATIONS[1],
  PRIMARY_DESTINATIONS[9],
  PRIMARY_DESTINATIONS[4],
  PRIMARY_DESTINATIONS[6],
];
const MY_LIBRARY_ITEMS: NavItemConfig[] = [PRIMARY_DESTINATIONS[5], PRIMARY_DESTINATIONS[8]];
// Keep all existing destinations directly reachable on mobile.
const MOBILE_DESTINATIONS: NavItemConfig[] = [0, 1, 4, 6].map((i) => PRIMARY_DESTINATIONS[i]);
// Everything else stays one tap away in the mobile "More" sheet.
const MOBILE_MORE_ITEMS: NavItemConfig[] = [
  PRIMARY_DESTINATIONS[9], PRIMARY_DESTINATIONS[2], PRIMARY_DESTINATIONS[3], PRIMARY_DESTINATIONS[5], PRIMARY_DESTINATIONS[8],
  { id: 'news-cube', label: 'NEWS CUBE', icon: Box, description: 'Daily News Digest headlines in a six-face cube' },
  { id: 'dev', label: 'NEURAL TWIN', icon: Activity, description: 'App health map and diagnostics' },
  { id: 'weather', label: 'WEATHER', icon: CloudSun, description: 'Current conditions and 5-day forecast' },
  { id: 'on-air', label: 'ON AIR', icon: RadioTower, description: 'Daily podcasts and live radio as a broadcast frame' },
  { id: 'desk', label: 'DECLASSIFIED', icon: FileSearch, description: 'Story and scan cards from government documents' },
  { id: 'music-wall', label: 'MUSIC WALL', icon: Music, description: 'YouTube favorites, shuffle and search' },
  { id: 'main-guide', label: 'MAIN GUIDE VIEW', icon: Tv, description: 'Pluto-style guide: Live TV, Cable, Classic TV' },
  { id: 'hearings', label: 'HEARINGS', icon: Landmark, description: 'Capitol Hill hearing clips, shuffled' },
  { id: 'classic-tv', label: 'CLASSIC TV', icon: Film, description: 'Classic TV shows, season by season' },
];
const VAULT_ITEMS: NavItemConfig[] = [
  PRIMARY_DESTINATIONS[2],
  PRIMARY_DESTINATIONS[3],
  PRIMARY_DESTINATIONS[4],
  { id: 'news-cube', label: 'NEWS CUBE', icon: Box, description: 'Daily News Digest headlines in a six-face cube' },
  { id: 'dev', label: 'NEURAL TWIN', icon: Activity, description: 'App health map and diagnostics' },
  { id: 'weather', label: 'WEATHER', icon: CloudSun, description: 'Current conditions and 5-day forecast' },
  { id: 'on-air', label: 'ON AIR', icon: RadioTower, description: 'Daily podcasts and live radio as a broadcast frame' },
  { id: 'desk', label: 'DECLASSIFIED', icon: FileSearch, description: 'Story and scan cards from government documents' },
  { id: 'music-wall', label: 'MUSIC WALL', icon: Music, description: 'YouTube favorites, shuffle and search' },
  { id: 'main-guide', label: 'MAIN GUIDE VIEW', icon: Tv, description: 'Pluto-style guide: Live TV, Cable, Classic TV' },
  { id: 'hearings', label: 'HEARINGS', icon: Landmark, description: 'Capitol Hill hearing clips, shuffled' },
  { id: 'classic-tv', label: 'CLASSIC TV', icon: Film, description: 'Classic TV shows, season by season' },
];

const VAULT_GROUPS: { label: string; items: NavItemConfig[] }[] = [
  { label: 'Broadcast', items: VAULT_ITEMS.slice(0, 3) },
  { label: 'Tools', items: VAULT_ITEMS.slice(3) },
];

function useDismiss(open: boolean, close: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open, close, ref]);
}

export function Navigation({
  currentDestination,
  onNavigate,
  nowPlaying,
  onSearch,
  suggestions = [],
  onPlayProgram,
  onOpenStartGuide,
  onOpenInfo,
  radioOpen = false,
  onToggleRadio,
}: NavigationProps) {
  const { openAppearance } = useAjnAppearance();
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const mobileMoreRef = useRef<HTMLDivElement>(null);
  const mobileSheetRef = useRef<HTMLDivElement>(null);
  const closeMobileMore = React.useCallback(() => setMobileMoreOpen(false), []);
  useEffect(() => {
    if (!mobileMoreOpen) return;
    const onDown = (e: MouseEvent) => { const t = e.target as Node; if (!mobileMoreRef.current?.contains(t) && !mobileSheetRef.current?.contains(t)) closeMobileMore(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeMobileMore(); };
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [mobileMoreOpen, closeMobileMore]);
  const menus = useNavMenus();
  const vaultOpen = menus.openMenu === 'vault';
  const myLibraryOpen = menus.openMenu === 'my-library';

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const searchRef = useRef<HTMLFormElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const closeSearch = React.useCallback(() => setSearchOpen(false), []);
  useDismiss(searchOpen, closeSearch, searchRef);

  // "/" or Ctrl/Cmd+K focuses search (ignored while typing in another field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      const combo = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k';
      const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing;
      if (!combo && !slash) return;
      e.preventDefault();
      setSearchOpen(true);
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchText.trim();
    if (onSearch) onSearch(q);
    else onNavigate('search');
    if (!q) setSearchOpen(false);
  };
  const pickSuggestion = (text: string) => { setSearchText(text); if (onSearch) onSearch(text); else onNavigate('search'); };
  const activeDestination = currentDestination === 'today' ? 'tv-guide' : currentDestination === 'player' ? null : currentDestination;
  const vaultActive = VAULT_ITEMS.some((v) => v.id === activeDestination);
  const myLibraryActive = MY_LIBRARY_ITEMS.some((item) => item.id === activeDestination);

  return (
    <>
      {/* ── Desktop / Tablet Header Navigation Bar ──────────────────────────────── */}
      <header
        id="canonical-app-header"
        className="ajn-redesign-surface ajn-redesign-nav sticky top-0 z-40 w-full border-b border-neutral-800/80 bg-neutral-950/90 backdrop-blur-md"
      >
        <div className="mx-auto flex h-14 lg:h-[52px] w-full max-w-7xl 2xl:max-w-[1920px] items-center justify-between px-3 sm:px-6 lg:px-4 min-[1600px]:px-8">
          {/* Brand & Badge */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              id="brand-logo-btn"
              onClick={() => onNavigate('home')}
              title="AJN Precision Broadcast Engine - Return to Home"
              className="flex min-h-[44px] min-w-[44px] items-center gap-2 sm:gap-2.5 rounded-lg px-1 py-1 text-left transition hover:opacity-90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)] -ml-1 cursor-pointer touch-manipulation"
            >
              <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--ajn-line)] bg-[var(--ajn-card-2)] text-[var(--ajn-accent)]">
                <Radio className="h-4 w-4 sm:h-5 sm:w-5 motion-safe:animate-pulse" />
              </div>
              <div className="hidden 2xl:flex flex-col min-w-0">
                <span className="text-xs sm:text-sm font-semibold tracking-tight text-neutral-100 truncate">AJN Precision</span>
                <span className="text-[9px] sm:text-[10px] font-mono uppercase tracking-wider sm:tracking-widest text-neutral-400 truncate">Broadcast Engine</span>
              </div>
            </button>
          </div>

          {/* Desktop 5-Destination Nav Menu */}
          <nav
            role="navigation"
            aria-label="Primary Destinations"
            className="hidden md:flex min-w-0 items-center gap-1"
          >
            {DESKTOP_PRIMARY.map((item) => {
              const Icon = item.icon;
              const isActive = activeDestination === item.id;
              const hasBadge = item.id === 'player' && nowPlaying;

              return (
                <React.Fragment key={item.id}>
                <button
                  key={item.id}
                  id={`nav-link-${item.id}`}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={item.label}
                  title={item.label}
                  className={`group relative flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap px-2 2xl:px-2 py-2 text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)] cursor-pointer ${
                    isActive
                      ? 'ck-key is-latched'
                      : 'ck-key'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 transition-transform group-hover:scale-105 ${
                      isActive ? 'text-[var(--ajn-accent)]' : 'text-neutral-400'
                    }`}
                  />
                  <span className="hidden 2xl:inline">{item.label}</span>

                  {/* Active playing indicator badge on Player tab */}
                  {hasBadge && (
                    <span className="relative flex h-2 w-2 ml-0.5">
                      <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                    </span>
                  )}

                  {isActive && (
                    <span className="ajn-nav-underline absolute -bottom-[9px] left-1/2 h-0.5 w-6 -translate-x-1/2 rounded-full" />
                  )}
                </button>
                {item.id === 'home' && onToggleRadio ? (
                  <button type="button" id="nav-radio-toggle" data-testid="nav-radio-toggle" onClick={onToggleRadio} aria-expanded={radioOpen} aria-controls="persistent-mini-player" aria-label="Radio" title="Radio"
                    className={`ck-key relative flex min-h-[44px] shrink-0 items-center gap-2 px-2 py-2 text-xs font-medium ${radioOpen ? 'is-latched' : ''}`}>
                    <Radio className="h-4 w-4 text-neutral-300" />
                    {nowPlaying ? <span className="h-2 w-2 rounded-full bg-emerald-400 motion-safe:animate-pulse" aria-hidden="true" /> : null}
                  </button>
                ) : null}
                </React.Fragment>
              );
            })}
            <div
              data-nav-menu="my-library"
              className="relative"
              onPointerEnter={(e) => menus.hoverEnter('my-library', e)}
              onPointerLeave={menus.hoverLeave}
              onBlur={(e) => menus.wrapperBlur('my-library', e)}
              onKeyDown={menus.menuKeyDown}
            >
              <button
                type="button"
                id="nav-link-my-library"
                data-nav-trigger=""
                aria-haspopup="menu"
                aria-expanded={myLibraryOpen}
                aria-controls="nav-menu-my-library"
                aria-current={myLibraryActive ? 'page' : undefined}
                onClick={(e) => menus.triggerClick('my-library', e)}
                onKeyDown={(e) => menus.triggerKeyDown('my-library', e)}
                className={`group relative flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap px-2 2xl:px-2 py-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)] cursor-pointer ck-key${myLibraryActive ? ' is-latched' : ''}`}
              >
                <Bookmark className={`h-4 w-4 ${myLibraryActive ? 'text-[var(--ajn-accent)]' : 'text-neutral-400'}`} />
                <span className="hidden 2xl:inline">My Library</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${myLibraryOpen ? 'rotate-180' : ''}`} />
                {myLibraryActive && <span className="ajn-nav-underline absolute -bottom-[9px] left-1/2 h-0.5 w-6 -translate-x-1/2 rounded-full" />}
              </button>
              {myLibraryOpen && (
                <div className="absolute left-0 top-full z-50 w-56 pt-2">
                  <div id="nav-menu-my-library" role="menu" aria-label="My Library" className="rounded-xl border border-neutral-800 bg-neutral-950 p-1.5 shadow-xl backdrop-blur-md">
                    {MY_LIBRARY_ITEMS.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeDestination === item.id;
                      return (
                        <button
                          key={item.id}
                          id={`nav-link-${item.id}`}
                          role="menuitem"
                          type="button"
                          onClick={() => { menus.closeNow(); onNavigate(item.id); }}
                          aria-current={isActive ? 'page' : undefined}
                          className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition hover:bg-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)] ${isActive ? 'text-[var(--ajn-accent)]' : 'text-neutral-200'}`}
                        >
                          <Icon className={`h-4 w-4 ${isActive ? 'text-[var(--ajn-accent)]' : 'text-neutral-400'}`} />
                          <span className="flex flex-col"><span className="font-medium">{item.label}</span><span className="text-[10px] text-neutral-500">{item.description}</span></span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <div
              data-nav-menu="vault"
              className="relative"
              onPointerEnter={(e) => menus.hoverEnter('vault', e)}
              onPointerLeave={menus.hoverLeave}
              onBlur={(e) => menus.wrapperBlur('vault', e)}
              onKeyDown={menus.menuKeyDown}
            >
              <button
                type="button"
                id="nav-link-vault"
                data-nav-trigger=""
                aria-haspopup="menu"
                aria-expanded={vaultOpen}
                aria-controls="nav-menu-vault"
                aria-current={vaultActive ? 'page' : undefined}
                onClick={(e) => menus.triggerClick('vault', e)}
                onKeyDown={(e) => menus.triggerKeyDown('vault', e)}
                className={`group relative flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-transparent px-2 2xl:px-2 py-2 text-xs font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)] cursor-pointer ${
                  vaultActive
                    ? 'ajn-nav-item-active'
                    : 'text-neutral-300 hover:bg-neutral-900 hover:text-neutral-100 border border-transparent'
                }`}
              >
                <Box className={`h-4 w-4 ${vaultActive ? 'text-[var(--ajn-accent)]' : 'text-neutral-400'}`} />
                <span className="hidden 2xl:inline">More</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${vaultOpen ? 'rotate-180' : ''}`} />
              </button>
              {vaultOpen && (
                <div className="absolute right-0 top-full z-50 w-[30rem] max-w-[calc(100vw-1rem)] pt-2">
                  <div id="nav-menu-vault" role="menu" aria-label="More" className="grid grid-cols-2 gap-x-1 rounded-xl border border-neutral-800 bg-neutral-950 p-1.5 shadow-xl backdrop-blur-md">
                    {VAULT_GROUPS.map((group) => (
                      <div key={group.label} role="group" aria-label={group.label} className="flex flex-col">
                        <div aria-hidden="true" className="px-3 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-wide text-neutral-500">{group.label}</div>
                        {group.items.map((item) => {
                          const Icon = item.icon;
                          return (
                            <button
                              key={item.id}
                              id={`nav-link-${item.id}`}
                              role="menuitem"
                              type="button"
                              onClick={() => { menus.closeNow(); onNavigate(item.id); }}
                              aria-current={activeDestination === item.id ? 'page' : undefined}
                              className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition hover:bg-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)] ${
                                activeDestination === item.id ? 'text-[var(--ajn-accent)]' : 'text-neutral-200'
                              }`}
                            >
                              <Icon className="h-4 w-4 text-neutral-400" />
                              <span className="flex flex-col"><span className="font-medium">{item.label}</span><span className="text-[10px] text-neutral-500">{item.description}</span></span>
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </nav>

          {/* Right Header Utility: Dev Mode Access & Stream Status */}
          <div className="flex shrink-0 items-center gap-1.5 2xl:gap-2">
            <StatusIndicators onPlayProgram={onPlayProgram} />
            {onOpenInfo && (
              <button
                type="button"
                id="ajn-info-open"
                onClick={onOpenInfo}
                aria-label="Open app status"
                title="App status"
                className="hidden md:flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-neutral-700 bg-neutral-900 text-neutral-200 transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)]"
              >
                <Info className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
            {onOpenStartGuide && (
              <button
                type="button"
                id="ajn-start-guide-open"
                onClick={onOpenStartGuide}
                aria-label="Open the Start Guide"
                title="Start Guide"
                className="hidden md:flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-neutral-700 bg-neutral-900 text-neutral-200 transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)]"
              >
                <HelpCircle className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              id="ajn-appearance-open"
              onClick={openAppearance}
              aria-label="Open appearance settings"
              title="Appearance settings"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-neutral-700 bg-neutral-900 text-neutral-200 transition hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)]"
            >
              <Settings2 className="h-5 w-5" aria-hidden="true" />
            </button>
            <form
              ref={searchRef}
              role="search"
              id="header-search"
              onSubmit={submitSearch}
              className={`relative hidden md:flex items-center rounded-lg border bg-neutral-900/80 backdrop-blur-md transition-all duration-200 ${
                searchOpen ? 'w-64 border-[var(--ajn-accent)]' : `w-10 border-neutral-800 ${activeDestination === 'search' ? 'text-[var(--ajn-accent)]' : ''}`
              }`}
            >
              <button
                type="button"
                id="nav-link-search"
                aria-label="Search (/ or Ctrl+K)"
                title="Search ( / or Ctrl+K )"
                aria-current={activeDestination === 'search' ? 'page' : undefined}
                onClick={() => { setSearchOpen(true); window.setTimeout(() => searchInputRef.current?.focus(), 0); }}
                className="flex h-11 w-11 shrink-0 items-center justify-center text-neutral-300 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)]"
              >
                <Search className="h-4 w-4" />
              </button>
              <SuggestInput
                inputRef={searchInputRef}
                value={searchText}
                onChange={setSearchText}
                onPick={pickSuggestion}
                candidates={suggestions}
                onFocus={() => setSearchOpen(true)}
                onKeyDown={(e) => { if (e.key === 'Escape') { setSearchOpen(false); (e.target as HTMLInputElement).blur(); } }}
                placeholder="Search…"
                ariaLabel="Search archive"
                tabIndex={searchOpen ? 0 : -1}
                className="min-w-0 flex-1 bg-transparent pr-1 text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none"
              />
              {searchOpen && searchText && (
                <button type="button" aria-label="Clear search" onClick={() => { setSearchText(''); searchInputRef.current?.focus(); }} className="mr-1 flex h-11 w-11 items-center justify-center text-neutral-400 hover:text-white">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </form>
            {nowPlaying && (
              <button
                type="button"
                id="header-now-playing-pill"
                onClick={() => onNavigate('player')}
                className="hidden min-[1900px]:flex min-h-[44px] items-center gap-2 rounded-full border border-neutral-800 bg-neutral-900/90 py-1 pl-2.5 pr-3 text-xs text-neutral-300 transition hover:border-neutral-700 hover:text-white"
                title={`Now Playing: ${nowPlaying.title}`}
              >
                <span className="flex h-2 w-2 rounded-full bg-emerald-500 motion-safe:animate-pulse" />
                <span className="max-w-[140px] truncate font-medium text-neutral-200">
                  {nowPlaying.title}
                </span>
              </button>
            )}

          </div>
        </div>
      </header>

      {/* ── Mobile Bottom Fixed Tab Bar ────────────────────────────────────────── */}
      <nav
        role="navigation"
        aria-label="Mobile Navigation"
        id="mobile-bottom-nav"
        className="ajn-redesign-surface ajn-redesign-nav fixed bottom-0 inset-x-0 z-40 flex h-14 sm:h-16 w-full items-stretch justify-around border-t border-neutral-800/90 bg-neutral-950/95 backdrop-blur-lg md:hidden px-1 sm:px-2 pb-safe select-none"
      >
        {MOBILE_DESTINATIONS.map((item) => {
          const Icon = item.icon;
          const isActive = activeDestination === item.id;
          const hasBadge = item.id === 'player' && nowPlaying;

          return (
            <button
              key={item.id}
              id={`mobile-nav-${item.id}`}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={`${item.label} (${item.description})`}
              className={`relative min-w-[44px] !min-h-[48px] h-full flex flex-col items-center justify-center gap-0.5 sm:gap-1 py-1 px-2 text-center transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)] cursor-pointer touch-manipulation ${
                isActive ? 'ajn-nav-item-active font-semibold' : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <div className="relative flex items-center justify-center">
                <Icon className={`h-[18px] w-[18px] sm:h-5 sm:w-5 transition-transform ${isActive ? 'text-[var(--ajn-accent)] scale-105' : 'text-neutral-400'}`} />
                {hasBadge && (
                  <span className="absolute -top-1 -right-1 flex h-2 w-2">
                    <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                )}
              </div>
              <span className="whitespace-nowrap text-[10px] sm:text-[11px] leading-tight tracking-tight px-0.5 font-medium">
                {item.id === 'tv-guide' ? 'Guide' : item.id === 'radio' ? 'Radio' : item.id === 'watch-later' ? 'Later' : item.id === 'library' ? 'Vault' : item.label}
              </span>
              {isActive && (
                <span className="ajn-nav-underline absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-6 sm:w-8 rounded-full" />
              )}
            </button>
          );
        })}
        <div ref={mobileMoreRef} className="relative flex h-full">
          <button type="button" id="mobile-nav-more" aria-haspopup="menu" aria-expanded={mobileMoreOpen} aria-label="More destinations"
            onClick={() => setMobileMoreOpen((o) => !o)}
            className={`relative min-w-[44px] !min-h-[48px] h-full flex flex-col items-center justify-center gap-0.5 sm:gap-1 py-1 px-3 text-center transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)] cursor-pointer touch-manipulation ${MOBILE_MORE_ITEMS.some((m) => m.id === activeDestination) || mobileMoreOpen ? 'ajn-nav-item-active font-semibold' : 'text-neutral-400 hover:text-neutral-200'}`}>
            <Box className="h-[18px] w-[18px] sm:h-5 sm:w-5" />
            <span className="whitespace-nowrap text-[10px] sm:text-[11px] leading-tight font-medium">More</span>
          </button>
          {mobileMoreOpen && createPortal(
            <div ref={mobileSheetRef} role="menu" aria-label="More" className="fixed bottom-[4.5rem] right-2 z-[70] w-60 rounded-xl border border-neutral-800 bg-neutral-950 p-1.5 shadow-xl backdrop-blur-md">
              {MOBILE_MORE_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button key={item.id} id={`mobile-nav-${item.id}`} role="menuitem" type="button" onClick={() => { setMobileMoreOpen(false); onNavigate(item.id); }}
                    aria-current={activeDestination === item.id ? 'page' : undefined}
                    className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs hover:bg-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)] ${activeDestination === item.id ? 'text-[var(--ajn-accent)]' : 'text-neutral-200'}`}>
                    <Icon className="h-4 w-4 text-neutral-400" />
                    <span className="font-medium">{item.id === 'watch-later' ? 'Watch Later' : item.label}</span>
                  </button>
                );
              })}
              {onOpenInfo && (
                <button id="mobile-nav-info" role="menuitem" type="button" onClick={() => { setMobileMoreOpen(false); onOpenInfo(); }}
                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-neutral-200 hover:bg-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)]">
                  <Info className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                  <span className="font-medium">App status</span>
                </button>
              )}
              {onOpenStartGuide && (
                <button id="mobile-nav-start-guide" role="menuitem" type="button" onClick={() => { setMobileMoreOpen(false); onOpenStartGuide(); }}
                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-neutral-200 hover:bg-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ajn-accent)]">
                  <HelpCircle className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                  <span className="font-medium">Start Guide</span>
                </button>
              )}
            </div>,
            document.body,
          )}
        </div>
      </nav>
    </>
  );
}
