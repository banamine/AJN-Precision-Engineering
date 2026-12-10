import { notWebPlayableVideo, unplayableReason } from './server/sources/archiveLinks';
import { classicNetworkChannel, classicMoviesChannel, classicWesternsChannel, genreTvChannels, genreMovieChannels } from './server/classicNetworkPublication';
import audioGroupOverrides from './src/data/audioGroupOverrides.json';
import {
  Guide, Channel, ChannelSource, Program, Playlist, ScheduleChannel, MediaType,
} from './src/types';
import { tryResolveArchiveMediaCandidates } from './channels';
import { archiveNewsContract, NEWS_NETWORKS, type ArchiveNewsInput } from './server/sources/archiveNews';
import { runSources } from './server/sources/runner';
import { buildRushChannel, buildOtrChannel, buildArchiveItemChannel, type ArchiveAudioChannelSource } from './server/audioChannels';
import { getInfowarsDiagnostics, INFOWARS_CHANNEL_ID } from './server/infowarsRadio';
import archiveAudioChannelsJson from './src/data/archiveAudioChannels.json';
import { concertPoolTasks, type ConcertPoolManifest } from './server/concertPools';
import concertPoolsJson from './src/data/concertPoolsManifest.json';
import { getPodcastChannels } from './server/podcasts';
import { getLiveRadioChannels } from './server/liveRadio';
import { windowByHour } from './server/scheduleWindow';
import { getRtDocumentaryChannel, RT_CHANNEL_ID, RT_CHANNEL_NAME } from './server/rtDocumentary';
import { layoutRotatingDailySchedule } from './server/dailyRotation';
import {
  buildBalancedMovieOrder,
  layoutBalancedMovieSchedule,
  splitMoviesClassicsChannel,
  type MoviesClassicsManifestChannel,
} from './server/moviesClassicsSchedule';
import { getNasaPrograms, NASA_CHANNEL_ID } from './server/sources/nasaArchive';
import newsLogos from './src/data/newsLogos.json';
import { validateNewsSnapshot, toSnapshotProgram, newsFingerprint, type NewsSnapshot } from './server/newsSnapshot';
import { buildHoneymoonersEpg } from './collections/honeymooners-epg';
import { seriesChannels, seriesBasePrograms } from './collections/series-channel';
import { DEATH_VALLEY_CHANNEL_ID, DEATH_VALLEY_CHANNEL_NAME, WESTERN_GROUP, deathValleyBaseProgram } from './collections/western-death-valley';
import { getNovaCanonicalPrograms } from './src/services/producers/novaProducer';
import { applyShowSources, toProgram as showSourceProgram, type ShowSourcesManifest } from './src/services/producers/showSourcesProducer';
import { OLD_BRITISH_TV_GUIDE_ID } from './src/services/producers/oldBritishTvProducer';
import { buildMoviesClassicsPrograms, resolveMoviesClassicsManifest } from './src/services/producers/moviesClassicsProducer';
import moviesClassicsManifest from './src/data/moviesClassicsManifest.json';
import { normalizeChannelIdentity, normalizeProgramIdentity, normalizeSourceIdentity, normalizeAssetIdentity, sanitizeIdentityUrl } from './src/utils/epgIdentity';
import { buildAllMyChildrenChannel, isAllMyChildrenChannel } from './collections/allmychildren-channel';
import { getNewsFreshness, NEWS_STALE_AFTER_MS } from './src/guide/newsFreshness';

export const GUIDES: Guide[] = [
  { id: 'cable-tv', name: 'Cable TV', type: 'video', enabled: true,
    description: '24-Hour Broadcast Television, Live News, and Classic Cinema Grid' },
  { id: 'classic-tv', name: 'Classic TV', type: 'video', enabled: true,
    description: 'Curated classic television collections resolved from Archive.org metadata' },
  { id: 'audio-podcasts', name: 'Audio & Podcasts', type: 'audio', enabled: true,
    description: 'Music collections, live radio streams, historic aerospace vaults, audio dramas, and podcasts' },
  { id: 'science-documentaries', name: 'Science Documentaries', type: 'video', enabled: true,
    description: 'Curated science documentaries resolved from verified Archive.org manifests' },
  { id: 'live-tv', name: 'Live TV', type: 'video', enabled: true,
    description: 'Free public live channels, refreshed from the upstream channel list every few hours' },
  { id: 'movies-classics-vault', name: 'Movies & Cinema Classics', type: 'video', enabled: true,
    description: 'Curated classic cinema resolved from the verified Movies Classics Archive manifest' },
  { id: 'old-british-tv', name: 'Old British TV', type: 'video', enabled: true,
    description: 'British dramas, comedies, soaps, children\'s TV and adverts from the @old_british_tv689 Archive uploads' },
  { id: 'canadian-cinema', name: 'Canadian Cinema', type: 'video', enabled: true,
    description: 'Canadian features, classic Mountie films, northern B-movies and documentaries from the Canadian Film Archive and verified Archive.org items' },
];

const channelsMap = new Map<string, Channel>();
const channelSourcesMap = new Map<string, ChannelSource[]>();
const playlistsMap = new Map<string, Playlist>();
const programsMap = new Map<string, Program>();
const PROGRAM_RETENTION_MS = 24 * 60 * 60 * 1000;

function toUtcMs(value?: string | Date): number {
  if (!value) return Number.NaN;
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function evictExpiredPrograms(nowMs = Date.now()): number {
  const cutoff = nowMs - PROGRAM_RETENTION_MS;
  let removed = 0;
  for (const [id, program] of programsMap) {
    const endMs = toUtcMs(program.endTimeUtc);
    if (Number.isFinite(endMs) && endMs < cutoff) {
      programsMap.delete(id);
      removed += 1;
    }
  }
  return removed;
}

export function upsertCanonicalProgram(program: Program): Program {
  const identity = normalizeProgramIdentity({
    externalId: program.metadata?.externalId,
    channelId: program.channelId,
    title: program.title,
    startTime: program.startTimeUtc ?? program.startTime,
  });
  const canonical = identity === program.id ? program : { ...program, id: identity };
  programsMap.set(canonical.id, canonical);
  evictExpiredPrograms();
  return canonical;
}

export function getCanonicalProgram(id: string): Program | undefined {
  evictExpiredPrograms();
  return programsMap.get(id);
}

export function getCanonicalPrograms(): Program[] {
  evictExpiredPrograms();
  return Array.from(programsMap.values());
}

export function sweepCanonicalPrograms(nowMs = Date.now()): number {
  return evictExpiredPrograms(nowMs);
}

const INITIAL_PLAYLISTS: { playlist: Playlist; m3uContent: string }[] = [
  {
    playlist: {
      id: 'playlist-news', name: 'Broadcast TV News Networks',
      sourceUrl: 'https://archive.org/services/m3u/tvnews-networks.m3u',
      category: 'News', enabled: true, lastSyncedAt: new Date().toISOString(),
      syncStatus: 'synced', itemCount: 3,
    },
    m3uContent: `#EXTM3U
#EXTINF:-1 tvg-id="fox-news" tvg-name="Fox News" tvg-logo="https://archive.org/services/img/FOXNEWSW" group-title="News",Fox News
/download/FOXNEWSW_20260903_060000_Hannity/FOXNEWSW_20260903_060000_Hannity.mp4?start=0&end=300
#EXTINF:-1 tvg-id="cnn" tvg-name="CNN" tvg-logo="https://archive.org/services/img/CNNW" group-title="News",CNN
/download/CNNW_20260925_000000_Anderson_Cooper_360/CNNW_20260925_000000_Anderson_Cooper_360.mp4?exact=1&start=0&end=282
#EXTINF:-1 tvg-id="msnbc" tvg-name="MSNBC" tvg-logo="https://archive.org/services/img/MSNBCW" group-title="News",MSNBC
/download/MSNOW_20260925_000000_All_in_With_Chris_Hayes/MSNOW_20260925_000000_All_in_With_Chris_Hayes.mp4?exact=1&start=0&end=282`,
  },
  {
    playlist: { id:'playlist-tvshows', name:'Classic TV Series & Serials',
      sourceUrl:'https://archive.org/services/m3u/classic-tv.m3u', category:'TV Shows',
      enabled:true, lastSyncedAt:new Date().toISOString(), syncStatus:'synced', itemCount:2 },
    m3uContent:`#EXTM3U
#EXTINF:-1 tvg-id="classic-tv-serials" tvg-name="Classic TV Serials" group-title="TV Shows",Classic TV Serials
/download/flash_gordon_ep1/flash_gordon_chapter_01_512kb.mp4
#EXTINF:-1 tvg-id="vintage-broadcasts" tvg-name="Vintage Broadcast Network" group-title="TV Shows",Vintage Broadcast Network
/download/SherlockHolmesAndTheSecretWeapon1943/SherlockHolmesAndTheSecretWeapon1943_512kb.mp4`,
  },
  {
    playlist: { id:'playlist-movies', name:'Public Domain Cinema Classics',
      sourceUrl:'https://archive.org/services/m3u/archive-movies.m3u', category:'Movies',
      enabled:true, lastSyncedAt:new Date().toISOString(), syncStatus:'synced', itemCount:2 },
    m3uContent:`#EXTM3U
#EXTINF:-1 tvg-id="cinema-vault" tvg-name="Cinema Classics Vault" group-title="Movies",Cinema Classics Vault
/download/night_of_the_living_dead_dvd/Night.mp4
#EXTINF:-1 tvg-id="prelinger-reels" tvg-name="Prelinger Archive Cinema" group-title="Movies",Prelinger Archive Cinema
/download/HisGirlFriday1940/seqhisgirlfridayfull1d_512kb.mp4`,
  },
  {
    playlist: { id:'playlist-audio-radio', name:'Radio & Audio Vaults',
      sourceUrl:'https://archive.org/services/m3u/audio-podcasts.m3u', category:'Audio & Podcasts',
      enabled:true, lastSyncedAt:new Date().toISOString(), syncStatus:'synced', itemCount:3 },
    m3uContent:`#EXTM3U
#EXTINF:-1 tvg-id="nasa-audio-vault" tvg-name="NASA Spaceflight Audio" group-title="Aerospace & Science",NASA Spaceflight Audio
/download/Apollo11AudioHighlights/Apollo11Highlights.mp3`,
  },
];

export interface ParsedM3uEntry {
  title:string; url:string; tvgId?:string; tvgName?:string; tvgLogo?:string;
  groupTitle?:string; duration?:number;
}

export function parseM3u(text:string):ParsedM3uEntry[] {
  const lines=text.split(/\r?\n/); const out:ParsedM3uEntry[]=[]; let cur:Partial<ParsedM3uEntry>|null=null;
  for(const raw of lines){
    const line=raw.trim(); if(!line) continue;
    if(line.startsWith('#EXTINF:')){
      cur={}; const comma=line.lastIndexOf(','); if(comma>=0) cur.title=line.slice(comma+1).trim();
      const m=(name:string)=>line.match(new RegExp(`${name}=["']([^"']+)["']`,'i'))?.[1];
      cur.tvgId=m('tvg-id'); cur.tvgName=m('tvg-name'); cur.tvgLogo=m('tvg-logo'); cur.groupTitle=m('group-title');
      cur.duration=Number(line.match(/^#EXTINF:(-?\d+)/)?.[1] ?? 0);
    } else if(!line.startsWith('#') && cur){ cur.url=line; if(cur.title) out.push(cur as ParsedM3uEntry); cur=null; }
  }
  return out;
}

export function ingestM3uPlaylist(playlist:Playlist,text:string,targetGuideId?:string){
  const entries=parseM3u(text); const updated:Channel[]=[];
  const guideId=targetGuideId || (playlist.category.toLowerCase().includes('audio')?'audio-podcasts':'cable-tv');
  const mediaType:MediaType=guideId==='audio-podcasts'?'audio':'video';
  const currentSourceIds=new Set<string>();

  for(const entry of entries){
    const sanitizedUrl = sanitizeIdentityUrl(entry.url);
    const id=normalizeChannelIdentity({ externalId: entry.tvgId, name: entry.tvgName || entry.title, guideId });
    const existing=channelsMap.get(id);
    const ch:Channel=existing
      ? {...existing,
          tvgId: entry.tvgId || existing.tvgId,
          tvgName: entry.tvgName || existing.tvgName,
          logo: existing.logo || entry.tvgLogo,
          group: existing.group || entry.groupTitle || playlist.category}
      : {id,guideId,name:entry.tvgName||entry.title,mediaType,logo:entry.tvgLogo,group:entry.groupTitle||playlist.category,tvgId:entry.tvgId,tvgName:entry.tvgName,enabled:true};
    channelsMap.set(id,ch); updated.push(ch);

    const sources=channelSourcesMap.get(id)||[];
    const protocol=entry.url.includes('.m3u8')?'hls':'https';
    const canonicalSourceId=normalizeSourceIdentity({channelId:id,url:sanitizedUrl,protocol});
    currentSourceIds.add(canonicalSourceId);
    const existingSource=sources.find(s=>s.id===canonicalSourceId);
    if(existingSource){
      existingSource.enabled=true;
      existingSource.url=entry.url;
      existingSource.metadata={...existingSource.metadata,playlistId:playlist.id,playlistName:playlist.name,category:playlist.category,retiredAt:undefined,retirementReason:undefined,durationSeconds:entry.duration&&entry.duration>0?entry.duration:undefined};
    } else {
      sources.push({id:canonicalSourceId,channelId:id,protocol,url:entry.url,priority:sources.length+1,enabled:true,metadata:{playlistId:playlist.id,playlistName:playlist.name,category:playlist.category,durationSeconds:entry.duration&&entry.duration>0?entry.duration:undefined}});
    }
    channelSourcesMap.set(id,sources);

    const externalId = `${playlist.id}|${id}|${sanitizedUrl}`;
    const programId = normalizeProgramIdentity({externalId,channelId:id,title:entry.title,startTime:0});
    upsertCanonicalProgram({
      id:programId,
      guideId,
      channelId:id,
      title:entry.title,
      startTime:0,
      endTime:0,
      mediaType,
      mediaUrl:entry.url,
      assetId:normalizeAssetIdentity({externalId,programId,mediaUrl:sanitizedUrl}),
      sourceId:canonicalSourceId,
      isArchivedSource:/^(?:\/download\/|https?:\/\/archive\.org\/download\/)/i.test(entry.url),
      metadata:{
        externalId,
        playlistId:playlist.id,
        playlistName:playlist.name,
        category:playlist.category,
        tvgId:entry.tvgId,
        tvgName:entry.tvgName,
        tvgLogo:entry.tvgLogo,
        groupTitle:entry.groupTitle,
        durationSeconds:entry.duration && entry.duration>0 ? entry.duration : undefined,
      },
    });
  }

  for(const [channelId,sources] of channelSourcesMap){
    for(const source of sources){
      if(source.metadata?.playlistId===playlist.id && !currentSourceIds.has(source.id)){
        source.enabled=false;
        source.metadata={...source.metadata,retiredAt:new Date().toISOString(),retirementReason:'absent-from-latest-playlist-sync'};
      }
    }
    channelSourcesMap.set(channelId,sources);
  }

  playlist.lastSyncedAt=new Date().toISOString(); playlist.syncStatus='synced'; playlist.itemCount=entries.length; playlist.rawM3u=text; playlistsMap.set(playlist.id,playlist);
  return {ingestedCount:entries.length,channels:updated};
}
export function initializeRegistry(){
  if(playlistsMap.size)return;
  for(const {playlist,m3uContent} of INITIAL_PLAYLISTS){playlistsMap.set(playlist.id,playlist);ingestM3uPlaylist(playlist,m3uContent);}
  for(const program of getNovaCanonicalPrograms()) upsertCanonicalProgram(program);
  for(const program of buildMoviesClassicsPrograms(moviesClassicsManifest)) upsertCanonicalProgram(program);
}
initializeRegistry();

/**
 * Replace the Movies & Classics programs with ones whose files were confirmed in
 * Archive's live metadata. Called once after the server starts; until it finishes
 * the guide shows the stored manifest.
 */
let moviesRetry=0;
export async function refreshMoviesClassicsFromArchive(){
  const {items,report}=await resolveMoviesClassicsManifest(moviesClassicsManifest,tryResolveArchiveMediaCandidates);
  // Items whose metadata couldn't be read (timeout/rate limit at boot) stay
  // "unverified". Re-check them a few times so dead items get dropped.
  if(report.unverified.length&&moviesRetry<4&&process.env.NODE_ENV!=='test'){
    moviesRetry++;
    setTimeout(()=>{refreshMoviesClassicsFromArchive().then(r=>console.log('[AJN] Movies re-verify',moviesRetry,JSON.stringify({kept:r.kept.length,unverified:r.unverified.length,dropped:r.dropped.map(d=>d.identifier)}))).catch(()=>{});},180_000).unref?.();
  }
  for(const [id,program] of programsMap){
    if(program.guideId==='movies-classics-vault'&&program.channelId==='classic-cinema')programsMap.delete(id);
  }
  for(const program of buildMoviesClassicsPrograms(items))upsertCanonicalProgram(program);
  return report;
}

export function getAllGuides(){return GUIDES;}
export function getGuideById(id:string){return GUIDES.find(g=>g.id===id);}
export function getChannelsByGuide(id?:string){
  const channels=Array.from(channelsMap.values()).filter(c=>!id||c.guideId===id).map(c=>({...c,sources:channelSourcesMap.get(c.id)||[]}));
  if(id==='classic-tv' && !channels.some(c=>c.id==='honeymooners')){
    channels.push({id:'honeymooners',guideId:'classic-tv',name:'The Honeymooners',mediaType:'video',group:'Classic TV',enabled:true,sources:[]});
  }
  return channels;
}
export function getChannelById(id:string){
  const c=channelsMap.get(id); if(c)return {...c,sources:channelSourcesMap.get(id)||[]};
  if(id==='honeymooners')return {id:'honeymooners',guideId:'classic-tv',name:'The Honeymooners',mediaType:'video' as const,group:'Classic TV',enabled:true,sources:[]};
  return undefined;
}
export function getChannelSources(id:string){return channelSourcesMap.get(id)||[];}
export function addChannelSource(channelId:string,source:Partial<ChannelSource>){
  const url=source.url||''; const protocol=source.protocol||(url.includes('.m3u8')?'hls':'https');
  if(!url) throw new Error('Channel source URL is required');
  const canonicalId=normalizeSourceIdentity({channelId,url,protocol});
  const existing=channelSourcesMap.get(channelId)||[];
  const existingSource=existing.find(s=>s.id===canonicalId);
  if(existingSource) return existingSource;
  const created:ChannelSource={id:source.id||canonicalId,channelId,protocol,url,priority:source.priority??existing.length+1,enabled:source.enabled??true,metadata:source.metadata};
  existing.push(created); channelSourcesMap.set(channelId,existing); return created;
}
export function getAllPlaylists(){return Array.from(playlistsMap.values());}
export function getPlaylistById(id:string){return playlistsMap.get(id);}
export function syncPlaylist(id:string,customM3u?:string){const p=playlistsMap.get(id);if(!p)return{success:false};const text=customM3u||p.rawM3u||'';if(!text){p.syncStatus='failed';return{success:false,playlist:p};}const r=ingestM3uPlaylist(p,text);return{success:true,playlist:p,count:r.ingestedCount};}

// Cable TV news comes from the Archive News source contract (layer 3): real air
// times, restricted items reported per channel. Complete results are cached for
// 15 minutes; if any network came back empty or failed, only for 60 seconds.
import { dailyHighlightsContract, isExcludedPlaylistChannel, toChannels as highlightChannels } from './server/sources/dailyHighlights';
import { getDocumentaryChannels } from './src/services/producers/documentariesProducer';
import { ADDITIVE_CLASSIC_CHANNELS, archiveItemPathKey, buildArchiveItemGuideChannels, mergeArchiveItemGuideChannels, type ArchiveItemManifest } from './src/services/producers/archiveItemGuideProducer';

import { getDiscoveryChannels, DISCOVERY_GUIDE_ID } from './server/discoveryChannels';
import { liveTvContract, LIVE_REFRESH_MS, resetLiveTvLastGoodForTests } from './server/sources/liveTv';
import { healthOf, runHealthCheck, pendingRechecks, liveHealthStats, seedKnownOffline } from './server/liveHealth';
import knownOffline from './server/data/liveTvKnownOffline.json' with { type: 'json' };
import knownDead from './server/data/liveTvKnownDead.json' with { type: 'json' };
const KNOWN_DEAD_URLS=new Set<string>((knownDead as {urls:string[]}).urls);
import { getPlutoEpg, plutoIdOf, setPlutoEpgFetchForTests, type EpgSlot } from './server/sources/plutoEpg';
import { getLiveNewsChannels } from './server/liveNewsChannels';
import { mergeLiveTvNews } from './server/liveNewsMerge';
import { currentLiveNews, ensureLiveNewsRefresh, liveNewsSummary } from './server/liveNewsRefresh';
import { getFoxClipsChannels } from './server/foxClips';
import { currentFoxClips, ensureFoxClipsRefresh, foxClipsSummary } from './server/foxClipsRefresh';

// Live TV: stale-while-revalidate. The last good list is served while a refresh
// runs in the background; a failed refresh keeps the last good list (marked).
let liveCache:{data:ScheduleChannel[];fetchedAt:number;refreshing?:Promise<void>}|null=null;
let liveFetch:typeof fetch|undefined;
export function setLiveTvFetchForTests(impl?:typeof fetch,plutoEpgFetch?:typeof fetch){liveFetch=impl;liveCache=null;resetLiveTvLastGoodForTests();
  // Tests never reach the real Pluto API: no listings unless a test supplies them.
  setPlutoEpgFetchForTests(plutoEpgFetch??(impl?((async()=>new Response('[]'))as typeof fetch):undefined));}

async function refreshLiveTv(guideId:string):Promise<void>{
  const [r]=await runSources([{contract:liveTvContract,input:{guideId,fetchImpl:liveFetch}}],{timeoutMs:30_000});
  if(r.programs.length===0&&liveCache?.data.length){
    liveCache={data:liveCache.data.map(ch=>({...ch,sourceStatus:'upstream_error',sourceError:`refresh failed, showing list from ${new Date(liveCache!.fetchedAt).toISOString()}: ${r.error}`})),fetchedAt:liveCache.fetchedAt};
    return;
  }
  const data:ScheduleChannel[]=r.programs.map(p=>{
    const m=(p.metadata??{}) as any;
    return {id:p.channelId,guideId,name:p.title,mediaType:'video' as MediaType,group:m.group,logo:m.logo,programs:[p],sourceStatus:r.status};
  }).sort((a,b)=>String(a.group).localeCompare(String(b.group))||a.name.localeCompare(b.name));
  if(data.length===0)data.push({id:'live-tv-status',guideId,name:'Live TV',mediaType:'video',group:'Live',programs:[],sourceStatus:r.status,sourceError:r.error,rejected:r.rejected.slice(0,50)});
  liveCache={data,fetchedAt:Date.now()};
  scheduleLiveHealth(data);
}

// Health runs in the background after each list refresh (never in tests with a
// mocked list): a full pass (24 at a time), then a confirming recheck of fresh failures 3 min later.
let healthTimer:ReturnType<typeof setTimeout>|undefined;
export let liveHealthAuto=typeof process!=='undefined'&&process.env?.NODE_ENV!=='test'&&process.env?.LIVE_HEALTH!=='off';
export function setLiveHealthAutoForTests(on:boolean){liveHealthAuto=on;}
// A cold instance starts with the last verified offline list, so it never serves the unfiltered list while its own first pass runs.
if(liveHealthAuto)seedKnownOffline((knownOffline as {urls:string[]}).urls);
function scheduleLiveHealth(data:ScheduleChannel[]){
  if(!liveHealthAuto||liveFetch)return;
  const urls=data.map(ch=>ch.programs[0]?.mediaUrl).filter((u):u is string=>!!u);
  if(!urls.length)return;
  clearTimeout(healthTimer);
  healthTimer=setTimeout(async()=>{
    try{
      const r=await runHealthCheck(urls);
      console.log(`[AJN] live health: ${r.ok}/${r.checked} answered${r.applied?'':' (skipped: most failed, likely our network)'}`);
      const again=pendingRechecks();
      if(again.length)healthTimer=setTimeout(()=>{void runHealthCheck(again,24,false).then(x=>console.log(`[AJN] live health recheck: ${x.failed}/${x.checked} still failing -> offline`));},3*60_000);
    }catch(e:any){console.warn('[AJN] live health failed:',e?.message);}
  },10_000);
  (healthTimer as any)?.unref?.();
}

/** Pluto channels get real program blocks; times are UTC, placed by the browser in local time. */
function plutoPrograms(ch:ScheduleChannel,slots:EpgSlot[]):Program[]{
  const base=ch.programs[0];
  return slots.map(s=>({
    ...base,
    id:`${ch.id}|${s.start}`,
    title:s.title,
    description:s.description??base.description,
    startTimeUtc:s.start,endTimeUtc:s.stop,
    metadata:{...(base.metadata??{}),epg:'utc',epgSource:'pluto',channelName:ch.name},
  } as Program));
}

/** Read-time view of the live list: offline channels hidden, Pluto listings attached. */
async function decorateLive(data:ScheduleChannel[]):Promise<ScheduleChannel[]>{
  let epg=new Map<string,EpgSlot[]>();
  try{epg=await Promise.race([getPlutoEpg(),new Promise<Map<string,EpgSlot[]>>(ok=>{const t=setTimeout(()=>ok(new Map()),8000);(t as any)?.unref?.();})]);}catch{/* listings are optional */}
  const out:ScheduleChannel[]=[];
  for(const ch of data){
    const url=ch.programs[0]?.mediaUrl;
    if(url&&(KNOWN_DEAD_URLS.has(url)||healthOf(url)==='offline'))continue;
    const id=url?plutoIdOf(url):null;
    const slots=id?epg.get(id):undefined;
    out.push(slots?.length?{...ch,programs:plutoPrograms(ch,slots)}:ch);
  }
  return out;
}
export function liveTvHealthSummary(){return {...liveHealthStats,hidden:liveHealthStats.offline+KNOWN_DEAD_URLS.size,knownDead:KNOWN_DEAD_URLS.size,liveNews:liveNewsSummary(),foxClips:foxClipsSummary()};}

async function getLiveTvChannels(guideId:string):Promise<ScheduleChannel[]>{
  if(!liveCache){await refreshLiveTv(guideId);return decorateLive(liveCache!.data);}
  const stale=Date.now()-liveCache.fetchedAt>LIVE_REFRESH_MS||liveCache.data[0]?.id==='live-tv-status';
  if(stale&&!liveCache.refreshing){
    const cache=liveCache;
    cache.refreshing=refreshLiveTv(guideId).catch(()=>{}).finally(()=>{cache.refreshing=undefined;});
  }
  return decorateLive(liveCache.data);
}

let highlightsCache:{data:ScheduleChannel[];expiresAt:number}|null=null;
let highlightsFetch:typeof fetch|undefined;
export function setHighlightsFetchForTests(impl?:typeof fetch){highlightsFetch=impl;highlightsCache=null;highlightsLastGood=null;}

/** Classic TV shows from archive.org/download/daily-highlights (folders + M3Us). */
let highlightsLastGood:ScheduleChannel[]|null=null;
let highlightsRaw:{fetchedAt:string;programs:Program[]}|null=null;
/** Raw Classic TV programs for the snapshot generator. */
export async function exportClassicSnapshot(){
  await refreshDailyHighlights('classic-tv');
  if(!highlightsRaw)return null;
  // The guide lays out at most 60 slots per show, so keep 60 per show and only
  // the fields the guide and player use (the raw list is ~50 MB).
  const perShow=new Map<string,number>();
  const programs=highlightsRaw.programs.filter(p=>{const n=perShow.get(p.channelId)??0;perShow.set(p.channelId,n+1);return n<60;})
    .map(p=>({id:p.id,guideId:p.guideId,channelId:p.channelId,title:p.title,description:p.description,startTime:0,endTime:0,mediaType:p.mediaType,
      mediaUrl:p.archivePath??p.mediaUrl,archivePath:p.archivePath,assetId:p.assetId,sourceId:p.sourceId,sourceClass:p.sourceClass,isArchivedSource:p.isArchivedSource,
      metadata:{...(p.metadata as Program['metadata']),show:(p.metadata as Program['metadata'] & {show?: unknown})?.show ?? p.description,season:(p.metadata as Program['metadata'] & {season?: unknown})?.season,episode:(p.metadata as Program['metadata'] & {episode?: unknown})?.episode,...((p.metadata as Program['metadata'] & {durationSeconds?: unknown})?.durationSeconds ? {durationSeconds:(p.metadata as Program['metadata'] & {durationSeconds?: unknown}).durationSeconds}: {})}}) as Program);
  return {schema:1,fetchedAt:highlightsRaw.fetchedAt,programs};
}
let highlightsRefreshing:Promise<ScheduleChannel[]>|null=null;
async function refreshDailyHighlights(guideId:string):Promise<ScheduleChannel[]>{
  // 40 playlists behind the shared Archive limiter can take over a minute on a
  // cold start; 25s cut it off and Classic TV showed only The Honeymooners.
  const [r]=await runSources([{contract:dailyHighlightsContract,input:{guideId,fetchImpl:highlightsFetch}}],{timeoutMs:150_000});
  let data:ScheduleChannel[];
  if(r.programs.length){
    highlightsRaw={fetchedAt:new Date().toISOString(),programs:r.programs};
    data=highlightChannels(r.programs).map(ch=>({id:ch.id,guideId,name:ch.name,mediaType:'video' as MediaType,group:'Classic TV',programs:layoutDailySchedule(ch.programs,30,new Date(),FILL_DAY_SLOTS),sourceStatus:r.status,rejected:r.rejected}));
    highlightsLastGood=data;
  }else if(highlightsLastGood){
    data=highlightsLastGood.map(ch=>({...ch,sourceStatus:'stale',sourceError:`showing last known list; refresh: ${r.error??r.status}`}));
  }else{
    data=[{id:'classic-daily-highlights',guideId,name:'Daily Highlights',mediaType:'video' as MediaType,group:'Classic TV',programs:[],sourceStatus:r.status,rejected:r.rejected,sourceError:r.error}];
  }
  highlightsCache={data,expiresAt:Date.now()+(r.programs.length?60*60_000:2*60_000)};
  return data;
}

/** Classic TV shows from archive.org/download/daily-highlights (folders + M3Us).
 *  Stale-while-revalidate: never blocks on a refresh once a list exists. */
async function getDailyHighlightsChannels(guideId:string):Promise<ScheduleChannel[]>{
  // Cold start: open from the packaged snapshot instantly; refresh behind it.
  if(!highlightsCache&&!highlightsFetch){
    const mod:any=await import('./src/data/classicSnapshot.json');
    const snap=(mod.default??mod) as {schema?:number;fetchedAt?:string;programs?:Program[]};
    // A packaged list must pass the same admission as a live fetch: no .avi/.mkv/.mpg/.m3u/folder links.
    const playable=(Array.isArray(snap?.programs)?snap.programs:[]).filter(p=>!notWebPlayableVideo(p.archivePath??p.mediaUrl)&&!isExcludedPlaylistChannel(p.channelId));
    if(snap?.schema===1&&playable.length){
      const data=highlightChannels(playable).map(ch=>({id:ch.id,guideId,name:ch.name,mediaType:'video' as MediaType,group:'Classic TV',programs:layoutDailySchedule(ch.programs,30,new Date(),FILL_DAY_SLOTS),sourceStatus:'snapshot',sourceError:`packaged list from ${snap.fetchedAt}; refreshing`}));
      highlightsLastGood=data;
      highlightsCache={data,expiresAt:0};
    }
  }
  if(highlightsCache&&Date.now()<highlightsCache.expiresAt)return highlightsCache.data;
  if(!highlightsRefreshing)highlightsRefreshing=refreshDailyHighlights(guideId).finally(()=>{highlightsRefreshing=null;});
  if(highlightsCache)return highlightsCache.data;
  // Cold start: wait briefly, then answer with a loading row instead of holding
  // the whole Classic TV guide for a minute.
  const loading:ScheduleChannel[]=[{id:'classic-daily-highlights',guideId,name:'Daily Highlights',mediaType:'video' as MediaType,group:'Classic TV',programs:[],sourceStatus:'loading',sourceError:'loading shows from Archive — refresh in a minute'}];
  return Promise.race([highlightsRefreshing,new Promise<ScheduleChannel[]>(r=>setTimeout(()=>r(loading),8000))]);
}

/* ---------------- Audio & Podcasts: Rush (On This Day) + Old-Time Radio ----------------
 * Separate collections, separate rules (server/audioChannels.ts). Rebuilt once a
 * UTC day; stale-while-revalidate so the guide never waits on Archive after the first build. */
let audioLoops:Map<string,Program[]>=new Map();
/** Rows of a looped Audio channel that fall around the viewer's local clock hour (grid hours are local clock hours), bounded in size. */
export function getAudioLoopRows(channelId:string,localHour:number):Program[]|null{
  const full=audioLoops.get(channelId);
  return full?windowByHour(full,localHour):null;
}
let audioCache:{day:string;data:ScheduleChannel[];incomplete:boolean;retryAt:number}|null=null;
let audioRefreshing:Promise<ScheduleChannel[]>|null=null;
const AUDIO_RETRY_MS=90_000; // a failed Archive lookup is retried quickly; only a COMPLETE build holds for the UTC day
type AudioTask={id:string;name:string;group:string;mins:number;maxSlots:number;loopDay:boolean;build:()=>Promise<Program[]>};
/** Programs resolved so far in the running build (undefined = not finished yet, [] = failed). Lets the guide show every channel
 *  that is ready instead of "loading" for all of them until the slowest Archive lookup finishes. */
let audioProgress:Map<string,Program[]>|null=null;
let audioProgressNow:Date|null=null;
const LOADING_MSG='loading shows from Archive — refresh in a minute';
/** Explicit registry-level tag: whole-item Archive channels in the "Music" group are music-lane, so the guide groups their tracks. */
export function tagMusicLane(programs:Program[]):Program[]{
  return programs.map(p=>p.metadata?.lane==='music'?p:{...p,metadata:{...(p.metadata??{}),lane:'music'}});
}
function audioTasks(guideId:string,now:Date):AudioTask[]{
  const itemSrcs=archiveAudioChannelsJson as ArchiveAudioChannelSource[];
  const itemTasks=itemSrcs.map(x=>({id:x.id,name:x.name,group:x.group,mins:30,maxSlots:x.maxSlots??120,loopDay:true,build:()=>buildArchiveItemChannel(guideId,x,now)}));
  return [
    {id:'rush-on-this-day',name:'Rush Limbaugh — On This Day',group:'Talk Radio',mins:36,maxSlots:120,loopDay:false,build:()=>buildRushChannel(guideId,now)},
    {id:'old-time-radio',name:'Old-Time Radio',group:'Old-Time Radio',mins:30,maxSlots:120,loopDay:false,build:()=>buildOtrChannel(guideId,now)},
    ...itemTasks.filter(x=>x.id===INFOWARS_CHANNEL_ID),
    ...itemTasks.filter(x=>x.id!==INFOWARS_CHANNEL_ID),
    ...concertPoolTasks(concertPoolsJson as ConcertPoolManifest,guideId,now),
  ];
}
/** Turn whatever has resolved into channels. Pending ones are explicit "loading" rows; failed ones are explicit upstream_error rows. */
function assembleAudio(tasks:AudioTask[],progress:Map<string,Program[]>,now:Date,prev?:ScheduleChannel[]):{data:ScheduleChannel[];incomplete:boolean;loops:Map<string,Program[]>}{
  let incomplete=false;
  const loops=new Map<string,Program[]>();
  const data=tasks.map((t):ScheduleChannel=>{
    const programs=progress.get(t.id);
    const diagnostics=t.id===INFOWARS_CHANNEL_ID?getInfowarsDiagnostics():undefined;
    const base={id:t.id,guideId:'audio-podcasts',name:t.name,mediaType:'audio' as MediaType,group:t.group,...(diagnostics?{diagnostics}:{})};
    if(programs===undefined){
      incomplete=true;
      const last=prev?.find(c=>c.id===t.id&&c.programs.length);
      return last??{...base,programs:[],sourceStatus:'loading',sourceError:LOADING_MSG};
    }
    if(programs.length&&t.loopDay){
      // Whole-item channel: its tracks cycle across the entire day. The full day is kept in audioLoops (the guide asks for a
      // window of it, see getAudioLoopRows); everything else still gets the first maxSlots rows, exactly as before.
      const full=layoutMusicDailySchedule(t.group==='Music'?tagMusicLane(programs):programs,now,t.mins);
      loops.set(t.id,full);
      const partial=Boolean(diagnostics&&(diagnostics.skippedCount>0||diagnostics.scheduleSeconds<diagnostics.windowSeconds));
      if(partial)incomplete=true;
      return{...base,programs:full.slice(0,t.maxSlots),sourceStatus:partial?'partial':'ok',...(diagnostics?.error?{sourceError:diagnostics.error}:{})};
    }
    if(programs.length)return{...base,programs:layoutDailySchedule(programs,t.mins,now,t.maxSlots),sourceStatus:'ok'};
    incomplete=true;
    const last=prev?.find(c=>c.id===t.id&&c.programs.length);
    return last??{...base,programs:[],sourceStatus:'upstream_error',sourceError:diagnostics?.error??'Archive did not answer; retrying shortly'};
  });
  return{data,incomplete,loops};
}
async function refreshAudioChannels(guideId:string):Promise<ScheduleChannel[]>{
  const now=new Date();
  const tasks=audioTasks(guideId,now);
  const prev=audioCache?.data;
  const progress=new Map<string,Program[]>();
  audioProgress=progress;audioProgressNow=now;
  // Three at a time (the Archive limiter allows 3 anyway). Each channel is published the moment it resolves, so a slow or
  // failing item never holds back the others; Rush and OTR are just two more tasks, not a gate in front of everything.
  let next=0;
  await Promise.all(Array.from({length:3},async()=>{
    while(next<tasks.length){
      const t=tasks[next++];
      progress.set(t.id,await t.build().catch(e=>{console.error('[Audio]',t.id,e?.message);return [] as Program[];}));
    }
  }));
  const {data,incomplete,loops}=assembleAudio(tasks,progress,now,prev);
  audioCache={day:now.toISOString().slice(0,10),data,incomplete,retryAt:Date.now()+AUDIO_RETRY_MS};
  audioLoops=loops;
  audioProgress=null;
  return data;
}
async function getAudioChannels(guideId:string):Promise<ScheduleChannel[]>{
  const today=new Date().toISOString().slice(0,10);
  const fresh=audioCache?.day===today&&!(audioCache.incomplete&&Date.now()>=audioCache.retryAt);
  if(fresh)return audioCache!.data;
  if(!audioRefreshing)audioRefreshing=refreshAudioChannels(guideId).finally(()=>{audioRefreshing=null;});
  if(audioCache)return audioCache.data; // stale-while-revalidate: last good rows stay visible
  // Cold start: wait briefly, then answer with every channel resolved so far (the rest are explicit loading rows).
  const partial=()=>{
    const now=audioProgressNow??new Date();
    const r=assembleAudio(audioTasks(guideId,now),audioProgress??new Map(),now);
    for(const [k,v] of r.loops)audioLoops.set(k,v); // so the per-hour window works for channels that are already ready
    return r.data;
  };
  return Promise.race([audioRefreshing,new Promise<ScheduleChannel[]>(r=>setTimeout(()=>r(partial()),8000))]);
}

/* ---------------- Cable TV news: snapshot first, quiet refresh ----------------
 * The guide opens from the packaged snapshot (src/data/newsSnapshot.json) with
 * no Archive search. A background refresh runs every 6h, one network at a time
 * behind the Archive limiter; when it produces different shows the version
 * bumps and the UI offers "Latest news ready". Layout is computed per request
 * from real air times so the grid is always today's. */
const NEWS_REFRESH_MS=6*3600_000;
type NewsRefreshOutcome='ok'|'empty'|'timeout'|'error';
type NewsChannelState={
  programs:Program[];
  status:string;
  error?:string;
  rejected?:any[];
  dataFetchedAt?:string;
  lastRefreshAttemptAt?:string;
  lastRefreshOutcome?:NewsRefreshOutcome;
  lastRefreshMs?:number;
  lastRefreshQuery?:string;
  lastRefreshNumFound?:number;
};
export type NewsShowRef = {
  channelId: string;
  channelName: string;
  title: string;
  programId: string;
  description?: string;
  archivePath?: string;
  mediaUrl?: string;
  mediaType?: MediaType;
  assetId?: string;
  sourceId?: string;
};
let newsState:{version:number;fetchedAt:string|null;fingerprint:string;channels:Map<string,NewsChannelState>;newShows:NewsShowRef[]}|null=null;
let cableNewsFetch:typeof fetch|undefined;
let cableNewsClockForTests:(()=>Date)|undefined;
let cableNewsRefreshing:Promise<unknown>|null=null;
let newsTimer:ReturnType<typeof setInterval>|null=null;
export function setCableNewsFetchForTests(impl?:typeof fetch){cableNewsFetch=impl;newsState=null;}
export function setCableNewsClockForTests(clock?:(()=>Date)){cableNewsClockForTests=clock;newsState=null;}
function newsNow():Date{return cableNewsClockForTests?.()??new Date();}

function newsDataFreshness(channels:Map<string,NewsChannelState>,nowMs:number){
  let latestAiredAt:string|null=null;
  let staleChannelCount=0;
  let unknownChannelCount=0;
  for(const channel of channels.values()){
    if(!channel.programs.length)continue;
    const freshness=getNewsFreshness(channel.programs,nowMs);
    if(freshness.state==='stale')staleChannelCount+=1;
    else if(freshness.state==='unknown')unknownChannelCount+=1;
    if(freshness.latestAiredAt&&(!latestAiredAt||Date.parse(freshness.latestAiredAt)>Date.parse(latestAiredAt))){
      latestAiredAt=freshness.latestAiredAt;
    }
  }
  return{latestAiredAt,staleChannelCount,unknownChannelCount};
}

async function seedFromSnapshot(){
  if(newsState)return;
  const mod:any=await import('./src/data/newsSnapshot.json');
  if(newsState)return;
  const snap=validateNewsSnapshot(mod.default??mod);
  if(!snap||cableNewsFetch)return;
  newsState={version:snap.version,fetchedAt:snap.fetchedAt,fingerprint:newsFingerprint(snap.channels),newShows:[],
    channels:new Map(snap.channels.map(c=>[c.id,{
      programs:c.programs,status:'snapshot',error:`packaged news from ${snap.fetchedAt}`,
      ...(c.programs.length?{dataFetchedAt:snap.fetchedAt}:{}),
    }]))};
}

/** Fetch every network (sequentially, quietly) and swap the result in atomically. */
export async function refreshCableNews(
  guideId='cable-tv',
  fetchImpl?:typeof fetch,
  options:{metadataConcurrency?:number}={},
):Promise<Array<{network:string;outcome:NewsRefreshOutcome;dataFetchedAt?:string}>>{
  await seedFromSnapshot();
  const next=new Map<string,NewsChannelState>();
  const refreshResults:Array<{network:string;outcome:NewsRefreshOutcome;dataFetchedAt?:string}>=[];
  for(const [network,channelId,channelName] of NEWS_NETWORKS){
    let attemptedQuery:string|undefined;
    let attemptedNumFound:number|undefined;
    const [r]=await runSources([{contract:archiveNewsContract,input:{
      network,channelId,channelName,guideId,rows:12,windowDays:2,
      fetchImpl:fetchImpl??cableNewsFetch,metadataConcurrency:options.metadataConcurrency,
      onQuery:(query:string,numFound?:number)=>{attemptedQuery=query;attemptedNumFound=typeof numFound==='number'?numFound:undefined;},
    } as ArchiveNewsInput}],{timeoutMs:90_000,now:newsNow()});
    const grouped=groupClipPrograms([...r.programs].sort((x,y)=>String(x.startTimeUtc).localeCompare(String(y.startTimeUtc)))).map(toSnapshotProgram);
    const prev=newsState?.channels.get(channelId);
    const outcome:NewsRefreshOutcome=grouped.length?'ok':/timeout/i.test(r.error??'')?'timeout':
      r.status==='offline'||r.status==='upstream_error'?'error':'empty';
    const details={
      lastRefreshAttemptAt:r.fetchedAt,
      lastRefreshOutcome:outcome,
      ...(typeof r.durationMs==='number'?{lastRefreshMs:r.durationMs}:{}),
      ...((r.diagnostics?.queryUsed??attemptedQuery)?{lastRefreshQuery:r.diagnostics?.queryUsed??attemptedQuery}:{}),
      ...(typeof (r.diagnostics?.numFound??attemptedNumFound)==='number'?{lastRefreshNumFound:r.diagnostics?.numFound??attemptedNumFound}:{}),
    };
    console.info('[Cable TV News refresh]',JSON.stringify({
      network,
      query:r.diagnostics?.queryUsed??attemptedQuery??null,
      numFound:r.diagnostics?.numFound??attemptedNumFound??null,
      ms:r.durationMs??null,
      outcome,
    }));
    if(grouped.length)next.set(channelId,{programs:grouped,status:r.status,rejected:r.rejected,dataFetchedAt:r.fetchedAt,...details});
    else if(prev?.programs.length)next.set(channelId,{...prev,...details,status:'stale',error:`showing last known shows; refresh: ${r.error??r.status}`});
    else next.set(channelId,{programs:[],status:r.status,error:r.error,rejected:r.rejected,...details});
    const retained=next.get(channelId);
    refreshResults.push({network,outcome,...(retained?.dataFetchedAt?{dataFetchedAt:retained.dataFetchedAt}:{})});
  }
  const list=[...next.values()];
  const fingerprint=newsFingerprint(list);
  const prevState=newsState;
  const newestSuccessfulFetch=(nextValue:Map<string,NewsChannelState>):string|null=>{
    const values=[...nextValue.values()].map(c=>c.dataFetchedAt).filter((value):value is string=>Boolean(value));
    return values.sort((a,b)=>Date.parse(b)-Date.parse(a))[0]??null;
  };
  const fetchedAt=newestSuccessfulFetch(next);
  if(prevState&&prevState.fingerprint===fingerprint){
    prevState.channels=next;
    prevState.fetchedAt=fetchedAt??prevState.fetchedAt;
    return refreshResults;
  }
  const old=new Set(prevState?[...prevState.channels.values()].flatMap(c=>c.programs.map(p=>p.archivePath)):[]);
  const newShows: NewsShowRef[] = NEWS_NETWORKS.flatMap(([,channelId,channelName])=>(next.get(channelId)?.programs??[])
    .filter(p=>!old.has(p.archivePath)).map(p=>({
      channelId,
      channelName,
      title:p.title,
      programId:p.id,
      description:p.description,
      archivePath:p.archivePath,
      mediaUrl:p.mediaUrl,
      mediaType:p.mediaType,
      assetId:p.assetId,
      sourceId:p.sourceId,
    })));
  newsState={version:(prevState?.version??0)+1,fetchedAt:fetchedAt??prevState?.fetchedAt??null,fingerprint,channels:next,newShows:prevState?newShows.slice(0,50):[]};
  return refreshResults;
}

function kickNewsRefresh(guideId:string){
  if(!cableNewsRefreshing)cableNewsRefreshing=refreshCableNews(guideId).catch(e=>console.error('[News refresh]',e)).finally(()=>{cableNewsRefreshing=null;});
  return cableNewsRefreshing;
}

function startNewsTimer(guideId:string){
  if(newsTimer||cableNewsFetch)return;
  newsTimer=setInterval(()=>void kickNewsRefresh(guideId),NEWS_REFRESH_MS);
  (newsTimer as any).unref?.();
  const nowMs=newsNow().getTime();
  const freshness=newsState?newsDataFreshness(newsState.channels,nowMs):null;
  // A snapshot known to be over 48h old starts refresh immediately; a merely
  // overdue snapshot retains the existing short background delay.
  const snapshotAgeMs=newsState?.fetchedAt?nowMs-Date.parse(newsState.fetchedAt):0;
  if(freshness?.staleChannelCount||snapshotAgeMs>NEWS_STALE_AFTER_MS){
    void kickNewsRefresh(guideId);
  }else if(newsState?.fetchedAt&&nowMs-Date.parse(newsState.fetchedAt)>NEWS_REFRESH_MS){
    setTimeout(()=>void kickNewsRefresh(guideId),30_000).unref?.();
  }
}

export async function getNewsVersion(){
  await seedFromSnapshot();
  startNewsTimer('cable-tv');
  const freshness=newsState?newsDataFreshness(newsState.channels,newsNow().getTime()):null;
  return newsState?{version:newsState.version,fetchedAt:newsState.fetchedAt,refreshing:!!cableNewsRefreshing,newShows:newsState.newShows,
    ...(freshness??{latestAiredAt:null,staleChannelCount:0,unknownChannelCount:0})}
    :{version:0,fetchedAt:null,refreshing:!!cableNewsRefreshing,newShows:[]};
}

/** Grouped shows for the snapshot generator. */
export function exportNewsSnapshot():NewsSnapshot|null{
  if(!newsState||!newsState.fetchedAt)return null;
  return {schema:1,version:newsState.version,fetchedAt:newsState.fetchedAt,
    channels:NEWS_NETWORKS.map(([network,id,name])=>({id,network,name,programs:newsState!.channels.get(id)?.programs??[]}))};
}

async function getCableNewsChannels(guideId:string):Promise<ScheduleChannel[]>{
  await seedFromSnapshot();
  startNewsTimer(guideId);
  if(!newsState)await kickNewsRefresh(guideId); // no snapshot at all: first fetch must wait
  const now=newsNow();
  // RT Documentaries: always-on channel, listed first; a failure here never touches the news rows.
  const rtChannel:ScheduleChannel=await getRtDocumentaryChannel(guideId,{fetchImpl:cableNewsFetch}).then(ch=>({...ch,logo:(newsLogos as Record<string,string>)[RT_CHANNEL_ID]})).catch(e=>({
    id:RT_CHANNEL_ID,guideId,name:RT_CHANNEL_NAME,mediaType:'video' as MediaType,group:'Documentary',logo:(newsLogos as Record<string,string>)[RT_CHANNEL_ID],programs:[],
    sourceStatus:'upstream_error',sourceError:`RT documentary channel failed: ${e?.message??e}`}));
  const newsChannels=NEWS_NETWORKS.map(([network,channelId,channelName])=>{
    const c=newsState?.channels.get(channelId);
    return {
      id:channelId,guideId,name:channelName,mediaType:'video' as MediaType,group:'News',
      logo:(newsLogos as Record<string,string>)[channelId], // real network logos (public/logos/news); a channel without a logo shows the guide's Tv icon, never a placeholder image
      programs:layoutDailySchedule((c?.programs??[]).map(p=>upsertCanonicalProgram(p)),5,now,320),
      sourceStatus:c?.status??'loading',rejected:c?.rejected,sourceError:c?.error,
      dataFetchedAt:c?.dataFetchedAt,
      lastRefreshAttemptAt:c?.lastRefreshAttemptAt,
      lastRefreshOutcome:c?.lastRefreshOutcome,
      lastRefreshMs:c?.lastRefreshMs,
      lastRefreshQuery:c?.lastRefreshQuery,
      lastRefreshNumFound:c?.lastRefreshNumFound,
    };
  });
  return [rtChannel,...newsChannels];
}

/** TV News arrives as 282s clips (13 per hour). Merge the clips of one Archive
 *  item into a single full-length show block; the clips ride along in
 *  metadata.segments and the player walks them in order. */
export function groupClipPrograms(programs:Program[]):Program[]{
  const out:Program[]=[];const byItem=new Map<string,Program>();
  for(const p of programs){
    const m:any=p.metadata??{};
    const clip=m.clip;const ext=String(m.externalId??'');
    if(!clip||!/_c\d+$/.test(ext)){out.push(p);continue;}
    const item=ext.replace(/_c\d+$/,'');
    const seg={index:clip.index,start:clip.start,end:clip.end,archivePath:p.archivePath,mediaUrl:p.mediaUrl};
    const g=byItem.get(item);
    if(!g){
      const show=String(m.show??p.title).trim();
      const merged:Program={...p,id:`${p.id}:show`,title:String(p.title).replace(/\s+\d{2}:\d{2}$/,'')||show,
        description:`${p.description??''}`.replace(/\s*\(clip \d+\)$/,''),
        metadata:{...m,externalId:item,durationSource:'clips',durationSeconds:clip.end-clip.start,segments:[seg]}};
      byItem.set(item,merged);out.push(merged);continue;
    }
    const gm:any=g.metadata;gm.segments.push(seg);gm.durationSeconds+=clip.end-clip.start;
    if(p.endTimeUtc&&String(p.endTimeUtc)>String(g.endTimeUtc))Object.assign(g,{endTimeUtc:p.endTimeUtc,endTime:p.endTime,endHour:p.endHour});
  }
  for(const g of byItem.values()){const gm:any=g.metadata;gm.segments.sort((a:any,b:any)=>a.start-b.start);
    g.archivePath=gm.segments[0].archivePath;g.mediaUrl=gm.segments[0].mediaUrl;}
  return out;
}

/** Upper bound on slots when a channel's list must be repeated to fill the 24h day (short lists / short clips). */
export const FILL_DAY_SLOTS=1500;

/** Lay on-demand programs back-to-back across today's UTC day (repeating the
 *  list if it is shorter than 24h) so the grid shows real, non-zero slots. */
export function layoutDailySchedule(programs:Program[],defaultMinutes:number,now=new Date(),maxSlots=60):Program[]{
  if(programs.length===0)return[];
  const day=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
  const end=day+24*3600_000;
  const out:Program[]=[];let t=day;let slot=0;
  // Every program appears at least once (a long list may run past midnight);
  // a short list repeats until the day is full.
  while((slot<programs.length||t<end)&&slot<maxSlots){
    for(const p of programs){
      if((slot>=programs.length&&t>=end)||slot>=maxSlots)break;
      const secs=Number((p.metadata as any)?.durationSeconds)>0?Number((p.metadata as any).durationSeconds):defaultMinutes*60;
      const stop=slot<programs.length?t+secs*1000:Math.min(t+secs*1000,end);
      const h=(ms:number)=>(ms-day)/3600_000;
      out.push({...p,metadata:{...(p.metadata??{}),airedUtc:(p.metadata as any)?.airedUtc??p.startTimeUtc},id:`${p.id}:d${slot}`,startTimeUtc:new Date(t).toISOString(),endTimeUtc:new Date(stop).toISOString(),startTime:h(t),endTime:h(stop),startHour:h(t),endHour:h(stop)});
      t=stop;slot++;
    }
  }
  return out;
}

/** Cycle real music tracks in source order until the UTC guide day is covered. */
export function layoutMusicDailySchedule(programs:Program[],now=new Date(),fallbackMinutes=30):Program[]{
  if(programs.length===0)return[];
  const day=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
  const end=day+24*3600_000;
  const out:Program[]=[];
  let t=day;
  let slot=0;
  while(t<end){
    const program=programs[slot%programs.length];
    const candidate=program.metadata?.durationSeconds;
    const durationSeconds=typeof candidate==='number'&&Number.isFinite(candidate)&&candidate>0
      ?candidate:fallbackMinutes*60;
    const stop=Math.min(t+durationSeconds*1000,end);
    const hour=(ms:number)=>(ms-day)/3600_000;
    out.push({
      ...program,
      metadata:{...(program.metadata??{}),airedUtc:program.metadata?.airedUtc??program.startTimeUtc},
      id:`${program.id.replace(/:d\d+$/,'')}:d${slot}`,
      startTimeUtc:new Date(t).toISOString(),
      endTimeUtc:new Date(stop).toISOString(),
      startTime:hour(t),
      endTime:hour(stop),
      startHour:hour(t),
      endHour:hour(stop),
    });
    t=stop;
    slot++;
  }
  return out;
}

function toProxy(u?:string){return u&&u.startsWith('/download/')?`/api/archive/proxy?path=${encodeURIComponent(u)}`:u;}
/** Every program leaves the server with a playable URL: raw Archive paths go
 *  through the proxy (archivePath keeps the exact path for tracing). */
export function normalizeChannels(chs:ScheduleChannel[]):ScheduleChannel[]{
  return chs.map(ch=>{
    const rejected=[...(ch.rejected??[])];
    const programs:Program[]=[];
    for(const p of ch.programs){
      // Eligibility gate: never publish a source the browser cannot stream.
      const bad=unplayableReason(p.archivePath??p.mediaUrl);
      if(bad){rejected.push({id:p.archivePath??p.mediaUrl??p.id,reason:bad});continue;}
      const segs=(p.metadata as any)?.segments;
      const q=Array.isArray(segs)?{...p,metadata:{...(p.metadata as any),segments:segs.map((sg:any)=>({...sg,archivePath:sg.archivePath??sg.mediaUrl,mediaUrl:toProxy(sg.mediaUrl??sg.archivePath)}))}}:p;
      programs.push(q.mediaUrl?.startsWith('/download/')?{...q,archivePath:q.archivePath??q.mediaUrl,mediaUrl:toProxy(q.mediaUrl)!}:q);
    }
    return {...ch,programs,rejected:rejected.length?rejected.slice(0,100):ch.rejected};
  });
}
export async function getScheduleForGuide(guideId='cable-tv',movieNow?:Date):Promise<ScheduleChannel[]>{
  return normalizeChannels(await getScheduleForGuideRaw(guideId,movieNow));
}
let archiveItemCatalog:Promise<{channels:ScheduleChannel[];baseline:ScheduleChannel[]}>|undefined;
function getArchiveItemCatalog():Promise<{channels:ScheduleChannel[];baseline:ScheduleChannel[]}>{
  // Server-side lazy loading: the browser receives the existing schedule contract,
  // not another copy of the raw JSON. Snapshot data remains immutable.
  archiveItemCatalog??=Promise.all([
    import('./src/data/archiveItemManifest.guide.json'),
    import('./src/data/classicSnapshot.json'),
    import('./src/data/archiveShowSourcesManifest.json'),
  ]).then(([manifestMod,snapshotMod,sourcesMod])=>{
    const manifest=(manifestMod.default??manifestMod) as ArchiveItemManifest;
    const snapshot=(snapshotMod.default??snapshotMod) as {programs:Program[]};
    const baseline=highlightChannels(snapshot.programs.filter(p=>ADDITIVE_CLASSIC_CHANNELS.has(p.channelId)))
      .map(ch=>({id:ch.id,guideId:'classic-tv',name:ch.name,mediaType:'video' as MediaType,group:'Classic TV',programs:ch.programs,sourceStatus:'snapshot' as const}));
    // Extra Archive sources for named shows (hand-vetted list; see tools/build-show-sources-manifest.py).
    const channels=applyShowSources(buildArchiveItemGuideChannels(manifest),(sourcesMod.default??sourcesMod) as ShowSourcesManifest);
    return {channels,baseline};
  }).catch(error=>{archiveItemCatalog=undefined;throw error;});
  return archiveItemCatalog;
}
const normShowName=(n:string)=>n.toLowerCase().replace(/^the /,'').replace(/[^a-z0-9]+/g,' ').trim();
async function addArchiveItemGuide(existing:ScheduleChannel[]):Promise<ScheduleChannel[]>{
  const catalog=await getArchiveItemCatalog();
  // A catalog channel for a show that already has a canonical series channel is folded into it (episodes unioned by file path), never listed twice.
  const seriesByName=new Map(existing.filter(c=>c.id.startsWith('classic-series-')).map(c=>[normShowName(c.name),c.id]));
  const additions=catalog.channels.filter(c=>!seriesByName.has(normShowName(c.name)));
  const foldedInto=new Map<string,ScheduleChannel[]>();
  for(const c of catalog.channels){const sid=seriesByName.get(normShowName(c.name));if(sid)foldedInto.set(sid,[...(foldedInto.get(sid)||[]),c]);}
  const laid=layoutArchiveItemGuide(existing,additions,catalog.baseline).map(c=>{
    const extra=foldedInto.get(c.id);if(!extra)return c;
    const seen=new Set(c.programs.map(p=>archiveItemPathKey(p.archivePath??p.mediaUrl)));
    const add=extra.flatMap(x=>x.programs.map(p=>({...p,channelId:c.id,id:p.id.replace(/:d\d+$/,'')}))).filter(p=>{const k=archiveItemPathKey(p.archivePath??p.mediaUrl);if(seen.has(k))return false;seen.add(k);return true;});
    return add.length?{...c,programs:layoutDailySchedule([...c.programs.map(p=>({...p,id:p.id.replace(/:d\d+$/,'')})),...add],30,new Date(),Math.max(c.programs.length+add.length,FILL_DAY_SLOTS))}:c;
  });
  const organizer=(await import('./src/data/organizerShowsManifest.json')) as unknown as {default?:OrganizerManifest}&OrganizerManifest;
  return applyOrganizerOutput(laid,(organizer.default??organizer) as OrganizerManifest);
}
interface OrganizerManifest extends ShowSourcesManifest{promoteFromUnsorted:{identifier:string;file:string}[]}
/** M3U Organizer Output (Classic TV + TV folders) -> Classic guide.
 *  Missing episodes are appended to the show's existing channel (or a new `org-*` channel); an episode already on the
 *  channel is never added twice; episodes that sat in the catch-all `item-unsorted` channel move to their show channel. */
export function applyOrganizerOutput(channels:ScheduleChannel[],manifest:OrganizerManifest,now=new Date()):ScheduleChannel[]{
  if(!manifest.items.length&&!manifest.promoteFromUnsorted.length)return channels;
  const unroll=(c:ScheduleChannel)=>{const seen=new Set<string>();return c.programs.map(p=>({...p,id:p.id.replace(/:d\d+$/,'')}))
    .filter(p=>{const k=archiveItemPathKey(p.archivePath??p.mediaUrl);if(seen.has(k))return false;seen.add(k);return true;});};
  const relay=(c:ScheduleChannel,programs:Program[]):ScheduleChannel=>({...c,programs:layoutDailySchedule(programs,30,now,Math.max(programs.length,FILL_DAY_SLOTS))});
  const promote=new Set(manifest.promoteFromUnsorted.map(r=>archiveItemPathKey(`/download/${r.identifier}/${r.file.split('/').map(encodeURIComponent).join('/')}`)));
  let out=channels.map(c=>{
    if(c.id!=='item-unsorted'||!promote.size)return c;
    const kept=unroll(c).filter(p=>!promote.has(archiveItemPathKey(p.archivePath??p.mediaUrl)));
    return kept.length===unroll(c).length?c:relay(c,kept);
  });
  const origLen=new Map(out.map(c=>[c.id,c.programs.length]));
  const origBase=new Map(out.map(c=>[c.id,c]));
  out=applyShowSources(out,manifest).map(c=>{
    const o=origBase.get(c.id);
    if(!o)return relay(c,c.programs);               // brand-new show channel
    if(c.programs.length===origLen.get(c.id))return c; // nothing missing
    return relay(c,[...unroll(o),...c.programs.slice(origLen.get(c.id)!)]);
  });
  return out;
}
/** Shared production/test Classic layout: preserve Message 10, excluding Music. */
export function layoutArchiveItemGuide(
  existing:ScheduleChannel[],
  additions:ScheduleChannel[],
  baseline:ScheduleChannel[],
  now=new Date(),
):ScheduleChannel[]{
  const unchanged=new Set(existing);
  const isMusic=(channel:ScheduleChannel)=>channel.programs.length>0
    &&channel.programs.every(program=>program.metadata?.lane==='music');
  // Music belongs to Audio & Podcasts; all Message 10 channels retain their order.
  const orderedAdditions=additions.filter(channel=>!isMusic(channel));
  return mergeArchiveItemGuideChannels(existing,orderedAdditions,baseline).map(ch=>unchanged.has(ch)?ch:{
    ...ch,
    programs:ch.programs.length>0&&ch.programs.every(program=>program.metadata?.lane==='music')
      ?layoutMusicDailySchedule(ch.programs,now)
      // Non-music channels keep the previous one-row-per-source layout.
      :layoutDailySchedule(ch.programs.map(p=>({...p,id:p.id.replace(/:d\d+$/,'')})),30,now,Math.max(ch.programs.length,FILL_DAY_SLOTS)),
  });
}
/** User-requested extra channels (tools/build-extra-channels-manifest.py): INFOWARS NIGHTLY NEWS + INFO WARS SURVIVAL (cable-tv),
 *  uploader / Random / Star Wars movie channels (movies-classics-vault). Real Archive runtimes; deterministic daily rotation. */
interface ExtraChannelsManifest{schema:string;channels:MoviesClassicsManifestChannel[]}
const extraBase=new Map<string,Program[]>();
const AMC_EPISODES_CHANNEL_ID='ajn-allmychildren-episodes';
/** Full, unrotated All My Children channels. The Library must index every episode/extra, not just the day's grid slice. */
let amcLibraryCache:ScheduleChannel[]|null=null;
export async function getAllMyChildrenLibraryChannels():Promise<ScheduleChannel[]>{
  if(amcLibraryCache)return amcLibraryCache;
  const mod:any=await import('./src/data/extraChannelsManifest.json');
  const manifest=(mod.default??mod) as ExtraChannelsManifest;
  if(manifest.schema!=='ajn.extraChannelsManifest.v1')throw new Error('Unexpected extra channels manifest schema');
  amcLibraryCache=manifest.channels.filter(c=>isAllMyChildrenChannel(c)&&c.rows.length>0).map(c=>buildAllMyChildrenChannel(c));
  return amcLibraryCache;
}
async function getExtraChannels(guideId:string,now:Date):Promise<ScheduleChannel[]>{
  const mod:any=await import('./src/data/extraChannelsManifest.json');
  const manifest=(mod.default??mod) as ExtraChannelsManifest;
  if(manifest.schema!=='ajn.extraChannelsManifest.v1')throw new Error('Unexpected extra channels manifest schema');
 const selected = manifest.channels.filter(c=>c.guideId===guideId&&c.rows.length>0);
 const expanded = guideId === 'movies-classics-vault'
   ? selected.flatMap((channel) => splitMoviesClassicsChannel(channel))
   : selected;
 return expanded.map(c=>{
    if(isAllMyChildrenChannel(c)){
      const built=buildAllMyChildrenChannel(c);
      /* Episodes get a rotating daily grid (air-date order, continues each day). Extras stay date-only (Library-only). */
      return c.id===AMC_EPISODES_CHANNEL_ID
        ?{...built,programs:layoutRotatingDailySchedule(built.programs,45,now)}
        :{...built,libraryOnly:true};
    }
    let base=extraBase.get(c.id);
    if(!base){
      base=c.rows.map(r=>{
        const program=showSourceProgram({...r,channelId:c.legacyChannelId??c.id,channelName:c.name,series:c.name},guideId);
        return c.legacyChannelId
          ?{...program,metadata:{...(program.metadata??{}),legacyChannelId:c.legacyChannelId}}
          :program;
      });
      extraBase.set(c.id,base);
    }
    const singleFileMovie = guideId === 'movies-classics-vault'
      && new Set(base.map((program) => String(program.archivePath || program.mediaUrl || ''))).size <= 1;
    const programs = singleFileMovie
      ? base
      : guideId === 'movies-classics-vault'
        ? layoutBalancedMovieSchedule(base, 100, now)
        : layoutRotatingDailySchedule(base, 100, now);
    const rotationPool = guideId === 'movies-classics-vault' ? buildBalancedMovieOrder(base) : base;
    const rotationTitleCount = new Set(rotationPool
      .map((program) => String(program.title ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase())
      .filter(Boolean)).size;
    return {id:c.id,guideId,name:c.name,mediaType:'video' as MediaType,group:c.group,programs,rotationTitleCount,sourceStatus:'snapshot' as const,...(singleFileMovie?{libraryOnly:true}:{}),...(c.deferLightRows===true?{deferLightRows:true}:{})};
  });
}

async function getScheduleForGuideRaw(guideId='cable-tv',movieNow?:Date):Promise<ScheduleChannel[]>{
  // Channels built from Search ("Create 24/7 Channel"): not a listed guide, but the player's auto-advance reads them here.
  if(guideId===DISCOVERY_GUIDE_ID)return getDiscoveryChannels().map(ch=>({id:ch.id,guideId,name:ch.name,mediaType:'video' as MediaType,group:'Discovery',programs:layoutDailySchedule(ch.programs,5,new Date(),600)}));
  const guide=getGuideById(guideId);if(!guide)return[];
  // Live news streams (group "Live News") are appended AFTER the Archive rows; they never replace or merge with them.
  if(guideId==='cable-tv'){
    const archive=[...await getCableNewsChannels(guideId),...await getExtraChannels(guideId,movieNow??new Date())];
    ensureLiveNewsRefresh();ensureFoxClipsRefresh();
    // Then group "FOX Clips" (Police Chase): on-demand FOX clips, neither Archive nor live.
    const taken=new Set(archive.map(c=>c.id));
    // Live News = curated live news + the Live TV guide's "News" channels, one list, identical stream URLs listed once.
    const archiveNames=archive.map(c=>c.name);
    const curatedLive=getLiveNewsChannels(guideId,movieNow??new Date(),currentLiveNews(),archiveNames);
    const liveTvNews=await getLiveTvChannels('live-tv').catch(e=>{console.warn('[AJN] Live News merge: Live TV list unavailable:',e?.message);return[] as ScheduleChannel[];});
    const liveNewsAll=mergeLiveTvNews(guideId,curatedLive,liveTvNews,archiveNames);
    return [...archive,...liveNewsAll,...getFoxClipsChannels(guideId,movieNow??new Date(),currentFoxClips()).filter(c=>!taken.has(c.id))];
  }
  if(guideId==='live-tv') return getLiveTvChannels(guideId);
  if(guideId==='classic-tv'){
    const buildTime=new Date();
    const honeymooners=await buildHoneymoonersEpg(undefined,buildTime);
    const highlights=await getDailyHighlightsChannels(guideId);
    // Series channels go in first: the Organizer then appends only episodes they lack, and a same-id catalog channel never replaces them.
    const series:ScheduleChannel[]=seriesChannels().map(cfg=>({id:cfg.channelId,guideId,name:cfg.name,mediaType:'video' as MediaType,group:cfg.group,programs:layoutDailySchedule(seriesBasePrograms(cfg),24,buildTime,600),sourceStatus:'snapshot' as const}));
    const deathValley:ScheduleChannel={id:DEATH_VALLEY_CHANNEL_ID,guideId,name:DEATH_VALLEY_CHANNEL_NAME,mediaType:'video',group:WESTERN_GROUP,programs:layoutDailySchedule([deathValleyBaseProgram()],24,buildTime,600),sourceStatus:'snapshot'};
    const classic=await addArchiveItemGuide([{id:honeymooners.id,guideId,name:honeymooners.name,mediaType:'video',group:'Classic TV',programs:honeymooners.programs.map((program) => upsertCanonicalProgram(program))},...series,deathValley,...highlights]);
    // @infobattalion "Tv Classics" additions (tools/build-infobattalion-lists.py): bounded daily rotation, one channel per show, appended last so they never replace a curated channel.
    const taken=new Set(classic.map(c=>c.id));
    const names=new Set(classic.map(c=>normShowName(c.name)));
    const additions=(await getExtraChannels(guideId,buildTime)).filter(c=>!taken.has(c.id)).map(channel=>{
      let name=channel.name;
      const key=normShowName(name);
      if(names.has(key)){
        const base=`${name} (Archive.org)`;
        name=base;
        let suffix=2;
        while(names.has(normShowName(name)))name=`${base} ${suffix++}`;
      }
      names.add(normShowName(name));
      return name===channel.name?channel:{...channel,name};
    });
    return [classicNetworkChannel(),classicWesternsChannel(),...genreTvChannels(),...classic,...additions];
  }
  if(guideId==='audio-podcasts'){
    const [existing,catalog,podcasts,liveRadio]=await Promise.all([
      getAudioChannels(guideId),
      getArchiveItemCatalog(),
      getPodcastChannels(guideId,layoutDailySchedule).catch(e=>{console.error('[Podcasts]',e?.message);return [] as ScheduleChannel[];}),
      getLiveRadioChannels(guideId,layoutDailySchedule).catch(e=>{console.error('[LiveRadio]',e?.message);return [] as ScheduleChannel[];}),
    ]);
    const now=new Date();
    const music=catalog.channels.filter(channel=>channel.programs.length>0
      &&channel.programs.every(program=>program.metadata?.lane==='music'));
    const groupOf=(audioGroupOverrides as {overrides:Record<string,string>}).overrides;
    return [...existing,...genericChannels(guideId),...podcasts,...liveRadio,...music.map(channel=>({
      ...channel,programs:layoutMusicDailySchedule(channel.programs,now),
    }))].map(c=>groupOf[c.id]?{...c,group:groupOf[c.id]}:c);
  }
  if(guideId==='movies-classics-vault'){
    const programs=getCanonicalPrograms().filter((program)=>program.guideId===guideId && program.channelId==='classic-cinema');
    return [classicMoviesChannel(),...genreMovieChannels(),{
      id:'classic-cinema',
      guideId,
      name:'Cinema Classics Vault',
      mediaType:'video',
      group:'Movies',
       programs:layoutBalancedMovieSchedule(programs,100,movieNow??new Date()),
    },...(await import('./server/jimboMovies')).jimboMovieChannels(movieNow??new Date()),...await getExtraChannels(guideId,movieNow??new Date())];
  }
  if(guideId===OLD_BRITISH_TV_GUIDE_ID){
    // Real Archive durations; a deterministic daily rotation (same module as Movies) so each channel
    // fills the 24h day and moves on to the next episodes tomorrow.
    return (await import('./server/britishTv')).britishTvChannels(movieNow??new Date());
  }
  if(guideId==='canadian-cinema'){
    return (await import('./server/canadianTv')).canadianTvChannels(movieNow??new Date());
  }
  if(guideId==='science-documentaries'){
    const programs=getCanonicalPrograms().filter((program)=>program.guideId===guideId && program.channelId==='nova-wonders');
    const nasa=await getNasaPrograms(guideId);
    const nasaChannel:ScheduleChannel={id:NASA_CHANNEL_ID,guideId,name:'NASA Mission Archive',mediaType:'video',group:'Aerospace & Science',programs:layoutDailySchedule(nasa.programs,30),
      ...(nasa.programs.length?{}:{sourceStatus:nasa.loading?'loading':'upstream_error',sourceError:nasa.loading?'loading NASA films from Archive — refresh in a minute':`NASA search failed: ${nasa.error}`})};
    return [nasaChannel,{id:'nova-wonders',guideId,name:'NOVA Science',mediaType:'video',group:'Documentaries',programs:layoutDailySchedule(programs,55)},
      ...getDocumentaryChannels().map(ch=>({id:ch.id,guideId,name:ch.name,mediaType:'video' as MediaType,group:'Documentaries',logo:ch.logo,programs:layoutDailySchedule(ch.programs,50)}))];
  }
  return genericChannels(guideId);
}
function genericChannels(guideId:string):ScheduleChannel[]{
  // Whole-day block anchored to 00:00 UTC. Using "now" here gave each request a new
  // program identity, so the program store grew on every /api/schedule call.
  const now=new Date();
  const dayStartUtc=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
  return getChannelsByGuide(guideId).map(ch=>{
    const sourceUrl = ch.sources?.[0]?.url || '';
    const programId = normalizeProgramIdentity({ channelId:ch.id, title:ch.name, startTime:0 });
    const assetId = normalizeAssetIdentity({ programId, mediaUrl:sourceUrl });
    return {id:ch.id,guideId,name:ch.name,mediaType:ch.mediaType,group:ch.group,logo:ch.logo,programs:[upsertCanonicalProgram({id:programId,guideId,channelId:ch.id,title:ch.name,description:`Source: ${ch.name}`,startTime:0,endTime:24,startTimeUtc:dayStartUtc.toISOString(),endTimeUtc:new Date(dayStartUtc.getTime()+24*60*60*1000).toISOString(),startHour:0,endHour:24,mediaType:ch.mediaType,mediaUrl:sourceUrl,archivePath:sourceUrl,assetId,sourceClass:'m3u_live' as const,isArchivedSource:false,sourceId: ch.sources?.[0]?.id, metadata:{groupTitle:ch.group,tvgId:ch.tvgId}})]};
  });
}

export function addChannel(ch:Channel){channelsMap.set(ch.id,ch);}
// Multi-season series channels (Taxi, Hogan's Heroes, ...) from src/data/seriesManifests.json: listed once in Classic TV.
if(!channelsMap.has(DEATH_VALLEY_CHANNEL_ID))channelsMap.set(DEATH_VALLEY_CHANNEL_ID,{id:DEATH_VALLEY_CHANNEL_ID,guideId:'classic-tv',name:DEATH_VALLEY_CHANNEL_NAME,mediaType:'video',group:WESTERN_GROUP,enabled:true});
for(const s of seriesChannels())if(!channelsMap.has(s.channelId))channelsMap.set(s.channelId,{id:s.channelId,guideId:'classic-tv',name:s.name,mediaType:'video',group:s.group,enabled:true});
export function setChannelSources(id:string,sources:ChannelSource[]){channelSourcesMap.set(id,sources);}
