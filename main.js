'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, net, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const ednidLink = require('./src/ednid-link'); // compte, thème, présence, « Reprendre » (launcher Ednid Factory)
const anilist = require('./src/anilist');
const L = require('./src/list');
const aniwatch = require('./src/aniwatch');
const cloud = require('./src/cloud');
const translate = require('./src/translate');
const frtitles = require('./src/frtitles');
const mangas = require('./src/mangas');

let win = null;
let ednid = null;
let DATA_DIR;

const store = {
  list: { entries: {} }, // animés : lus aussi par AniDeck, AniQuizz et AniWatch
  manga: { entries: {} }, // mangas, dans un fichier à part
  settings: {
    titleLang: 'french', // french | romaji | english | native
    scoreSystem: '10', // 10 | 100 | 5
    aniwatchSync: true,
    cloudSync: true,
    customLists: [],
    hideAdult: true,
    kind: 'ANIME', // côté affiché : ANIME | MANGA
    frSynopsis: true, // résumés traduits en français
  },
  activity: [],
  mangaActivity: [],
  mangaInfo: {}, // id AniList -> derniers chapitres et tomes français (src/mangas.js)
  translations: {}, // id AniList -> { h, fr }
};
const FILES = { manga: 'manga.json', mangaActivity: 'manga-activity.json', mangaInfo: 'manga-info.json', list: 'list.json', settings: 'settings.json', activity: 'activity.json', translations: 'translations.json' };
let cloudState = { status: 'off', message: '' }; // off | ok | missing-table | error | no-account

/* --------------------------------- Stockage --------------------------------- */
function loadAll() {
  for (const [key, file] of Object.entries(FILES)) {
    try {
      const v = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
      store[key] = Array.isArray(store[key]) ? (Array.isArray(v) ? v : []) : { ...store[key], ...v };
    } catch { /* premier lancement */ }
  }
  if (!store.list.entries || typeof store.list.entries !== 'object') store.list.entries = {};
  if (!store.manga.entries || typeof store.manga.entries !== 'object') store.manga.entries = {};
  // 1.1.0 : les notes moyennes ne viennent plus d'AniList ; on efface celles gardées en 1.0.0
  if (!store.list.communityScores) {
    for (const e of Object.values(store.list.entries)) if (e.media) e.media.averageScore = null;
    store.list.communityScores = 1;
    setTimeout(() => save('list'), 0);
  }
  // 1.2.0 : titres en français par défaut (l'ancien défaut était le romaji)
  if (!store.settings.frTitlesDefault) {
    if (store.settings.titleLang === 'romaji') store.settings.titleLang = 'french';
    store.settings.frTitlesDefault = 1;
    setTimeout(() => save('settings'), 0);
  }
}
const timers = {};
function writeNow(key) {
  clearTimeout(timers[key]);
  delete timers[key];
  const file = path.join(DATA_DIR, FILES[key]);
  fs.writeFileSync(file + '.tmp', JSON.stringify(store[key]));
  fs.renameSync(file + '.tmp', file);
}
function save(key) {
  clearTimeout(timers[key]);
  timers[key] = setTimeout(() => writeNow(key), 400);
}
function flushAll() { for (const key of Object.keys(timers)) writeNow(key); }

const KINDS = ['ANIME', 'MANGA'];
const kindArg = k => (k === 'MANGA' ? 'MANGA' : 'ANIME');
const keyOf = kind => (kind === 'MANGA' ? 'manga' : 'list'); // « list » ou « manga » dans store
const entriesOf = kind => store[keyOf(kind)].entries; // id -> entrée (AniList ne donne jamais le même id à un animé et à un manga)
const entries = (kind = 'ANIME') => Object.values(entriesOf(kind));
const sendList = kind => send('list:replaced', entries(kind), kind);
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };

function log(entry, text, before) {
  if (!text) return null;
  const item = { at: Date.now(), id: entry.id, text, score: entry.score || 0, status: entry.status, cover: (entry.media && entry.media.cover) || '' };
  // épisodes vus à la suite (+1, +1…) : une seule ligne « les épisodes 3 à 5 »
  const kind = L.kindOf(entry);
  const key = kind === 'MANGA' ? 'mangaActivity' : 'activity';
  const isProgress = /^A (regardé l|lu les? chapitre)/.test(text);
  if (isProgress) item.from = ((before && before.progress) || 0) + 1;
  const prev = store[key][0];
  if (isProgress && prev && prev.id === entry.id && prev.from && Date.now() - prev.at < 3 * 3600 * 1000) {
    item.from = prev.from;
    const t = (entry.media && entry.media.title) || (kind === 'MANGA' ? 'un manga' : 'un animé');
    item.text = L.progressText(item.from, entry.progress, t, kind);
    store[key].shift();
  }
  store[key].unshift(item);
  store[key].length = Math.min(store[key].length, 500);
  save(key);
  return item;
}

/* ------------------------------ Liste en ligne ------------------------------ */
let account = null;
async function getAccount() {
  account = await ednidLink.getAccount().catch(() => null);
  return account;
}
function setCloud(status, message = '') {
  cloudState = { ...cloudState, status, message };
  send('cloud:state', cloudState);
}
let pushQueue = new Map();
let pushTimer = null;
function queuePush(e) {
  if (!store.settings.cloudSync) return;
  pushQueue.set(e.id, e);
  clearTimeout(pushTimer);
  pushTimer = setTimeout(flushPush, 2500);
}
async function flushPush() {
  if (!pushQueue.size || !store.settings.cloudSync) return;
  const batch = [...pushQueue.values()];
  pushQueue = new Map();
  let acc = account;
  if (!cloud.usable(acc)) acc = await getAccount();
  if (!cloud.usable(acc)) return setCloud('no-account');
  const manga = batch.filter(e => L.kindOf(e) === 'MANGA');
  const anime = batch.filter(e => L.kindOf(e) !== 'MANGA');
  let r = await cloud.push(acc, anime);
  if (!r.ok && r.reason === 'expired') { acc = await getAccount(); r = cloud.usable(acc) ? await cloud.push(acc, anime) : r; }
  if (manga.length) {
    const m = await cloud.push(acc, manga, 'MANGA');
    cloudState.manga = m.ok ? 'ok' : m.reason;
    // table des mangas pas encore créée : ils restent sur le PC et partiront à la prochaine synchronisation
    if (!m.ok && m.reason !== 'missing-table' && r.ok) r = m;
  }
  if (r.ok) setCloud('ok');
  else { setCloud(r.reason, r.error || ''); if (r.reason === 'network') for (const e of batch) pushQueue.set(e.id, e); }
}
async function cloudSyncNow() {
  if (!store.settings.cloudSync) return setCloud('off');
  const acc = await getAccount();
  if (!cloud.usable(acc)) return setCloud('no-account');
  for (const kind of KINDS) {
    const r = await cloud.pull(acc, kind);
    if (kind === 'MANGA') cloudState.manga = r.ok ? 'ok' : r.reason;
    if (!r.ok && kind === 'MANGA' && r.reason === 'missing-table') continue; // les mangas restent sur le PC
    if (!r.ok) return setCloud(r.reason, r.error || '');
    const { local, upload } = cloud.merge(entries(kind), r.rows);
    for (const e of local) entriesOf(kind)[e.id] = e;
    if (local.length) { save(keyOf(kind)); sendList(kind); }
    if (upload.length) { const p = await cloud.push(acc, upload, kind); if (!p.ok) return setCloud(p.reason, p.error || ''); }
  }
  setCloud('ok');
  await refreshMedia();
}

/* ------------------------- Fiches gardées avec la liste ------------------------- */
// Entrées venues d'AniWatch ou d'un autre PC : on complète genres, durée, format… (pour les stats)
async function refreshMedia(force = false) {
  let n = 0;
  for (const kind of KINDS) n += await refreshKind(kind, force);
  return n;
}
async function refreshKind(kind, force) {
  const old = Date.now() - 14 * 86400 * 1000;
  const ids = entries(kind).filter(e => force || !e.media || !e.media.genres || !e.media.format || (e.media.status === 'RELEASING' && (e.mediaAt || 0) < old)).map(e => e.id);
  if (!ids.length) return 0;
  let n = 0;
  try {
    for (const m of await withCommunity(await anilist.cards(ids, kind), kind)) {
      const e = entriesOf(kind)[m.id];
      if (!e) continue;
      e.media = anilist.slim(m);
      e.mediaAt = Date.now();
      n++;
    }
  } catch { return 0; }
  if (n) { save(keyOf(kind)); sendList(kind); }
  return n;
}

/* ------------------- Notes de la communauté (utilisateurs AniRate) ------------------- */
const commCache = new Map(); // id -> { at, s }
const friendMedia = new Map(); // id AniList -> fiche légère (profils des amis)
const COMM_TTL = 2 * 60 * 1000;
async function communityAccount() {
  return cloud.usable(account) ? account : await getAccount();
}
async function communityStats(ids, kind) {
  const now = Date.now();
  const want = [...new Set(ids.map(Number).filter(Boolean))];
  const missing = want.filter(id => !commCache.has(id) || now - commCache.get(id).at > COMM_TTL);
  if (missing.length) {
    const acc = await communityAccount();
    const r = await cloud.community(acc, missing, kind);
    if (r.ok) for (const id of missing) commCache.set(id, { at: now, s: r.stats.get(id) || null });
  }
  const out = new Map();
  for (const id of want) out.set(id, commCache.has(id) ? commCache.get(id).s : null);
  return out;
}
// Toutes les fiches d'une réponse (y compris recommandations) prennent les chiffres AniRate
async function withCommunity(medias, kind = 'ANIME') {
  const list = medias.filter(Boolean);
  const stats = await communityStats(list.map(m => m.id), kind).catch(() => new Map());
  for (const m of list) cloud.applyCommunity(m, stats.get(m.id) || null);
  await withFrench(list, kind);
  return medias;
}

/* ------------------------------ Titres en français ------------------------------ */
// AniList n'a pas de titre français : titres officiels pris dans Wikidata, gardés sur le PC.
// Ajoute title.french aux fiches (et à leurs fiches liées) quand les titres sont réglés en français.
// Sans attendre : les titres déjà connus tout de suite, les autres cherchés en arrière-plan
// puis envoyés à la fenêtre (« titles:french »), qui met les cartes à jour.
const frPending = new Map();
let frTimer = null, frBusy = false;
async function withFrench(medias, kind = 'ANIME') {
  if (store.settings.titleLang !== 'french') return medias;
  for (const m of medias) {
    if (!m || !m.id || !m.title || typeof m.title !== 'object') continue;
    const hit = store.translations['w2' + m.id];
    if (hit && hit.fr) m.title.french = hit.fr;
    else if (!hit) frPending.set(m.id, { id: m.id, kind, title: { english: m.title.english, romaji: m.title.romaji } });
  }
  if (frPending.size) { clearTimeout(frTimer); frTimer = setTimeout(flushFrench, 200); }
  return medias;
}
async function flushFrench() {
  if (frBusy) { frTimer = setTimeout(flushFrench, 1000); return; }
  const batch = [...frPending.values()];
  frPending.clear();
  if (!batch.length) return;
  frBusy = true;
  try {
    for (const kind of KINDS) {
      const r = await frtitles.lookup(store.translations, batch.filter(m => m.kind === kind), Date.now(), kind);
      if (r.added) save('translations');
      if (r.titles.size) send('titles:french', Object.fromEntries(r.titles));
    }
  } catch { /* hors ligne : titres d'origine, on réessaiera */ for (const m of batch) delete store.translations['w2' + m.id]; }
  finally { frBusy = false; }
}
// Titre français gardé avec chaque entrée de ma liste
async function refreshTitles() {
  if (store.settings.titleLang !== 'french') return;
  for (const kind of KINDS) await refreshTitlesOf(kind);
}
async function refreshTitlesOf(kind) {
  const list = entries(kind).filter(e => e.media);
  if (!list.length) return;
  const r = await frtitles.lookup(store.translations, list.map(e => ({ id: e.id, title: { english: e.media.english, romaji: e.media.romaji } })), Date.now(), kind);
  let changed = false;
  for (const e of list) {
    const fr = r.titles.get(e.id);
    if (fr && e.media.french !== fr) { e.media.french = fr; changed = true; }
  }
  if (r.added) save('translations');
  if (changed) { save(keyOf(kind)); sendList(kind); }
}
// Note moyenne AniRate gardée avec chaque entrée de ma liste (tri « Note moyenne », cartes du profil)
async function refreshScores() {
  for (const kind of KINDS) await refreshScoresOf(kind);
}
async function refreshScoresOf(kind) {
  const list = entries(kind).filter(e => e.media);
  if (!list.length) return;
  const stats = await communityStats(list.map(e => e.id), kind);
  let changed = false;
  for (const e of list) {
    if (!stats.has(e.id)) continue;
    const s = stats.get(e.id);
    const avg = s && s.scored ? Math.round(s.mean) : null;
    if (e.media.averageScore !== avg) { e.media.averageScore = avg; changed = true; }
  }
  if (changed) { save(keyOf(kind)); sendList(kind); }
}
// « Les mieux notés » : classement des notes AniRate, fiches complétées par AniList
async function communityTop(n = 30, kind = 'ANIME') {
  const acc = await communityAccount();
  const r = await cloud.top(acc, n, kind);
  if (!r.ok || !r.rows.length) return [];
  const cards = await anilist.cards(r.rows.map(x => x.id), kind);
  const byId = new Map(cards.map(m => [m.id, m]));
  return withCommunity(r.rows.map(x => byId.get(x.id)).filter(Boolean), kind);
}

/* ------------------------- Mangas : chapitres et tomes ------------------------- */
// Envoie tout de suite ce qui est connu, puis cherche le reste un manga à la fois (événement « manga:info »)
const infoQueue = new Map(); // id -> { id, media, force }
let infoBusy = false;
function mangaInfo(ids, force) {
  const known = {};
  for (const id of ids.map(Number)) {
    const info = store.mangaInfo[id];
    if (info) known[id] = mangas.view(info);
    const e = store.manga.entries[id];
    const media = (e && e.media) || mangaSeen.get(id);
    if (media && (force || mangas.stale(info, media))) infoQueue.set(id, { id, media, force });
  }
  if (infoQueue.size) runInfoQueue();
  return known;
}
const mangaSeen = new Map(); // fiches ouvertes hors de ma liste
async function runInfoQueue() {
  if (infoBusy) return;
  infoBusy = true;
  try {
    while (infoQueue.size) {
      const [id, job] = infoQueue.entries().next().value;
      infoQueue.delete(id);
      const fr = (store.translations['w2' + id] || {}).fr;
      store.mangaInfo[id] = await mangas.refresh(store.mangaInfo[id], { id, ...job.media, french: fr || job.media.french || '' }, job.force);
      save('mangaInfo');
      send('manga:info', { [id]: mangas.view(store.mangaInfo[id]) }, infoQueue.size);
    }
  } finally { infoBusy = false; }
}

/* ---------------------------------- AniWatch ---------------------------------- */
async function aniwatchSync(apply = true) {
  const info = aniwatch.read();
  if (!info.found) return { found: false, changes: [] };
  const changes = aniwatch.plan(info.items, entries());
  if (!apply || !changes.length) return { found: true, changes, items: info.items.length };
  for (const c of changes) {
    const before = store.list.entries[c.id] || null;
    const item = info.items.find(i => i.anilistId === c.id);
    const media = before ? null : { title: c.title, cover: (item && item.cover) || '', episodes: (item && item.total) || null };
    const after = L.applyUpdate(before, { id: c.id, ...c.patch }, media);
    store.list.entries[c.id] = after;
    const text = L.describe(before, after);
    log(after, text && `${text} (AniWatch)`);
    queuePush(after);
  }
  save('list');
  send('list:replaced', entries());
  refreshMedia();
  return { found: true, changes, items: info.items.length };
}

/* ------------------------------------ IPC ------------------------------------ */
function registerIpc() {
  ipcMain.handle('state:get', () => ({
    version: app.getVersion(),
    entries: entries(),
    mangas: entries('MANGA'),
    mangaActivity: store.mangaActivity.slice(0, 200),
    mangaInfo: Object.fromEntries(entries('MANGA').filter(e => store.mangaInfo[e.id]).map(e => [e.id, mangas.view(store.mangaInfo[e.id])])),
    settings: store.settings,
    seasons: anilist.nextSeasons(),
    activity: store.activity.slice(0, 200),
    aniwatch: { found: !!aniwatch.findDataDir() },
    cloud: cloudState,
  }));

  const wrap = fn => async (...a) => {
    try { return { ok: true, data: await fn(...a) }; } catch (e) { return { ok: false, error: e.message, network: !!e.network }; }
  };
  ipcMain.handle('anilist:home', wrap(async (_e, k) => {
    const kind = kindArg(k);
    const d = await (kind === 'MANGA' ? anilist.homeManga() : anilist.home());
    await withCommunity([...d.trending, ...d.season_, ...d.popular], kind);
    d.top = await communityTop(16, kind).catch(() => []);
    return d;
  }));
  ipcMain.handle('anilist:new-manga', wrap(async (_e, page) => {
    const r = await anilist.newManga(page || 1);
    await withCommunity(r.items, 'MANGA');
    return r;
  }));
  ipcMain.handle('anilist:browse', wrap(async (_e, f, page) => {
    f = f || {};
    const kind = kindArg(f.kind);
    if (f.sort === 'score') {
      // tri par note : seulement les animés notés sur AniRate, filtres appliqués ici
      if ((page || 1) > 1) return { items: [], hasNext: false };
      const q = String(f.q || '').toLowerCase();
      const items = (await communityTop(50, kind)).filter(m =>
        (!f.genre || (m.genres || []).includes(f.genre)) && (!f.year || (m.seasonYear || (m.startDate && m.startDate.year)) === +f.year) &&
        (!f.country || m.countryOfOrigin === f.country) && (!f.season || m.season === f.season) && (!f.format || m.format === f.format) && (!f.status || m.status === f.status) &&
        (!q || Object.values(m.title || {}).some(t => String(t || '').toLowerCase().includes(q))));
      return { items, hasNext: false };
    }
    const r = await anilist.browse(f, page || 1);
    await withCommunity(r.items, kind);
    return r;
  }));
  ipcMain.handle('anilist:releases', wrap(async (_e, f, page) => {
    const r = await anilist.releases(f, page || 1);
    await withCommunity(r.items);
    return r;
  }));
  ipcMain.handle('anilist:details', wrap(async (_e, id, k) => {
    const kind = kindArg(k);
    const m = await anilist.details(id, kind);
    const recs = ((m.recommendations && m.recommendations.nodes) || []).map(n => n.mediaRecommendation);
    // conseils : AniList peut proposer un animé sur la fiche d'un manga
    await withCommunity([m, ...recs.filter(x => x && kindArg(x.type) === kind)], kind);
    const linked = ((m.relations && m.relations.edges) || []).map(x => x.node);
    for (const t of KINDS) await withFrench(linked.filter(n => n && kindArg(n.type) === t), t);
    if (kind === 'MANGA') { mangaSeen.set(m.id, anilist.slim(m)); if (mangaSeen.size > 100) mangaSeen.delete(mangaSeen.keys().next().value); }
    // la fiche de l'entrée suit la fiche à jour (épisodes sortis, statut…)
    const e = entriesOf(kind)[m.id];
    if (e) { e.media = anilist.slim(m); e.mediaAt = Date.now(); save(keyOf(kind)); }
    const description = anilist.cleanDescription(m.description);
    let descriptionFr = null;
    if (store.settings.frSynopsis !== false && description) {
      try {
        const r = await translate.toFrench(store.translations, m.id, description);
        descriptionFr = r.fr;
        if (!r.cached) save('translations');
      } catch { /* hors ligne : on garde l'anglais */ }
      // thèmes et rôles de l'équipe en français
      try {
        const tags = m.tags || [];
        const staff = (m.staff && m.staff.edges) || [];
        const r = await translate.terms(store.translations, [...tags.map(t => t.nameEn || t.name), ...staff.map(s => s.roleEn || s.role)]);
        if (r.added) save('translations');
        for (const t of tags) { t.nameEn = t.nameEn || t.name; t.name = r.terms.get(t.nameEn) || t.nameEn; }
        for (const s of staff) { s.roleEn = s.roleEn || s.role; s.role = r.terms.get(s.roleEn) || s.roleEn; }
      } catch { /* hors ligne : en anglais */ }
    }
    return { ...m, description, descriptionFr };
  }));
  ipcMain.handle('anilist:genres', wrap(() => anilist.genres()));

  ipcMain.handle('entry:save', (_e, id, patch, media) => {
    id = +id;
    if (!id) return null;
    const kind = store.manga.entries[id] || (media && media.type === 'MANGA') ? 'MANGA' : 'ANIME';
    const list = entriesOf(kind);
    const before = list[id] || null;
    const slim = media ? anilist.slim(media) : null;
    if (!before && !slim) return null;
    const after = L.applyUpdate(before, { ...patch, id }, slim);
    list[id] = after;
    save(keyOf(kind));
    const act = log(after, L.describe(before, after), before);
    queuePush(after);
    commCache.delete(id); // ma note compte dans la moyenne dès l'envoi
    if (after.status === 'COMPLETED' && (!before || before.status !== 'COMPLETED')) {
      if (ednid) ednidLink.addStat(kind === 'MANGA' ? 'anirate_manga_completed' : 'anirate_completed', 1).catch(() => {});
    }
    return { entry: after, activity: act };
  });
  ipcMain.handle('entry:remove', async (_e, id) => {
    const kind = store.manga.entries[id] ? 'MANGA' : 'ANIME';
    const before = entriesOf(kind)[id];
    if (!before) return false;
    delete entriesOf(kind)[id];
    pushQueue.delete(+id);
    commCache.delete(+id);
    save(keyOf(kind));
    log(before, L.describe(before, null));
    if (store.settings.cloudSync) {
      const acc = cloud.usable(account) ? account : await getAccount();
      if (cloud.usable(acc)) cloud.remove(acc, id, kind).catch(() => {});
    }
    return true;
  });

  ipcMain.handle('settings:set', (_e, patch) => {
    const allowed = ['titleLang', 'scoreSystem', 'aniwatchSync', 'cloudSync', 'customLists', 'hideAdult', 'frSynopsis', 'kind'];
    for (const k of allowed) if (patch && Object.prototype.hasOwnProperty.call(patch, k)) store.settings[k] = patch[k];
    if (Array.isArray(store.settings.customLists)) store.settings.customLists = [...new Set(store.settings.customLists.map(s => String(s).trim().slice(0, 40)).filter(Boolean))].slice(0, 30);
    save('settings');
    if (patch && patch.titleLang === 'french') refreshTitles().catch(() => {});
    if (patch && patch.cloudSync) cloudSyncNow();
    if (patch && patch.cloudSync === false) setCloud('off');
    return store.settings;
  });

  ipcMain.handle('aniwatch:sync', (_e, apply) => aniwatchSync(apply !== false));
  ipcMain.handle('cloud:sync', () => cloudSyncNow().then(() => cloudState));
  ipcMain.handle('friends:get', async (_e, mediaId, kind) => {
    if (!store.settings.cloudSync) return { ok: false, reason: 'off' };
    const acc = cloud.usable(account) ? account : await getAccount();
    return cloud.friends(acc, mediaId, kindArg(kind));
  });
  ipcMain.handle('manga:info', (_e, ids, force) => mangaInfo(Array.isArray(ids) ? ids.slice(0, 500) : [], !!force));
  ipcMain.handle('friends:list', async (_e, kind) => {
    const acc = cloud.usable(account) ? account : await getAccount();
    return cloud.friendsList(acc, kindArg(kind));
  });
  // Profil d'un ami : sa liste en ligne, complétée par les fiches AniList (genres, durée…) pour les stats
  ipcMain.handle('friends:profile', async (_e, userId, k) => {
    const kind = kindArg(k);
    const acc = cloud.usable(account) ? account : await getAccount();
    const r = await cloud.friendEntries(acc, userId, kind);
    if (!r.ok) return r;
    try {
      const need = r.rows.filter(e => !friendMedia.has(e.id)).map(e => e.id);
      if (need.length) for (const m of await withCommunity(await anilist.cards(need, kind), kind)) friendMedia.set(m.id, anilist.slim(m));
    } catch { /* hors ligne : titres et affiches de la table seulement */ }
    for (const e of r.rows) {
      const m = friendMedia.get(e.id);
      if (m) e.media = { ...m, french: (store.translations['w2' + e.id] || {}).fr || m.french || '' };
    }
    return r;
  });
  ipcMain.handle('media:refresh', () => refreshMedia(true));

  ipcMain.handle('data:export', async () => {
    const r = await dialog.showSaveDialog(win, {
      title: 'Exporter ma liste',
      defaultPath: path.join(app.getPath('documents'), `AniRate-${L.today()}.json`),
      filters: [{ name: 'Liste AniRate', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, JSON.stringify({ app: 'AniRate', version: 1, exportedAt: new Date().toISOString(), entries: entries(), mangas: entries('MANGA'), customLists: store.settings.customLists }, null, 1));
    return r.filePath;
  });
  ipcMain.handle('data:import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Importer une liste AniRate', filters: [{ name: 'Liste AniRate', extensions: ['json'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const j = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    if (!j || !Array.isArray(j.entries)) throw new Error("Ce fichier n'est pas une liste AniRate.");
    let n = 0;
    for (const [kind, rows] of [['ANIME', j.entries], ['MANGA', Array.isArray(j.mangas) ? j.mangas : []]]) for (const e of rows) {
      if (!e || !+e.id || !L.STATUSES.includes(e.status)) continue;
      const list = entriesOf(kind);
      const cur = list[e.id];
      if (cur && (cur.updatedAt || 0) >= (e.updatedAt || 0)) continue;
      list[e.id] = { ...e, id: +e.id };
      if (kind === 'MANGA') list[e.id].media = { ...e.media, type: 'MANGA' };
      queuePush(list[e.id]);
      n++;
    }
    if (Array.isArray(j.customLists)) store.settings.customLists = [...new Set([...store.settings.customLists, ...j.customLists])];
    save('list'); save('manga'); save('settings');
    KINDS.forEach(sendList);
    refreshMedia();
    return n;
  });

  ipcMain.handle('open:external', (_e, url) => {
    if (/^https:\/\//i.test(String(url))) shell.openExternal(url);
  });
}

/* ------------------------------------ Fenêtre ------------------------------------ */
function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: process.env.EDNID_THEME === 'light' ? '#f3f3f7' : '#101016',
    title: 'AniRate',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); } });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', (_e, argv) => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
  if (ednid) ednid.handleArgv(argv);
});

app.whenReady().then(async () => {
  if (!gotLock) return;
  if (process.platform === 'win32') app.setAppUserModelId('com.ednidfactory.anirate');
  anilist.setFetch((...a) => net.fetch(...a), typeof fetch === 'function' ? (...a) => fetch(...a) : null);
  cloud.setFetch((...a) => net.fetch(...a));
  translate.setFetch((...a) => net.fetch(...a));
  frtitles.setFetch((...a) => net.fetch(...a));
  mangas.setFetch((...a) => net.fetch(...a));
  DATA_DIR = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  loadAll();
  registerIpc();
  ednid = ednidLink.bindElectron({ ipcMain, getWindow: () => win, nativeImage });
  createWindow();
  win.webContents.once('did-finish-load', async () => {
    // en arrière-plan : AniWatch, liste en ligne, fiches incomplètes
    if (store.settings.aniwatchSync) {
      const r = await aniwatchSync(true).catch(() => null);
      if (r && r.changes && r.changes.length) send('aniwatch:synced', r.changes.length);
    }
    await cloudSyncNow().catch(() => {});
    await refreshMedia().catch(() => {});
    await refreshScores().catch(() => {});
    await refreshTitles().catch(() => {});
    mangaInfo(entries('MANGA').filter(mangas.followed).map(e => e.id)); // derniers chapitres et tomes à paraître
  });
  // compte connecté ou déconnecté dans le launcher : on resynchronise
  ipcMain.on('account:changed', () => cloudSyncNow().catch(() => {}));
});

app.on('before-quit', () => { flushAll(); });
app.on('window-all-closed', () => { flushAll(); app.quit(); });
