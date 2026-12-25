// Sorties des mangas que l'on suit :
//  - derniers chapitres : API publique de MangaUpdates (chapitres sortis, jamais de date future) ;
//  - tomes français : Nouveautés Éditeurs (BnF), où les éditeurs annoncent leurs livres jusqu'à 6 mois avant.
// AniList ne donne ni l'un ni l'autre pour une série en cours. Aucune date n'est inventée : quand un manga
// sort régulièrement, l'appli affiche une estimation, toujours présentée comme telle.
'use strict';

let fetchImpl = (...a) => fetch(...a);
function setFetch(f) { if (f) fetchImpl = f; }

const UA = { 'User-Agent': 'AniRate (Ednid Factory)' };
const HOUR = 3600 * 1000, DAY = 24 * HOUR;
const CHAPTERS_TTL = 8 * HOUR, VOLUMES_TTL = 3 * DAY, RETRY = 20 * 60 * 1000;
const pause = ms => new Promise(r => setTimeout(r, ms));
const timeout = ms => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);

// « L'Atelier des Sorciers » -> « l atelier des sorciers »
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[×✕]/g, ' x ').replace(/œ/g, 'oe').replace(/&/g, ' et ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOf = s => { const [y, m, d] = String(s).split('-').map(Number); return Date.UTC(y, m - 1, d); };

/* ------------------------------------ Chapitres ------------------------------------ */
const MU = 'https://api.mangaupdates.com/v1/';
async function mu(path, body) {
  const res = await fetchImpl(MU + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...UA, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : null) },
    body: body ? JSON.stringify(body) : undefined, signal: timeout(20000),
  });
  if (!res.ok) throw new Error('mangaupdates ' + res.status);
  return res.json();
}

// Numéro MangaUpdates d'une fiche AniList : Wikidata fait le lien, sinon recherche par titre exact
async function findSeries(media) {
  const q = `SELECT ?mu WHERE { ?item wdt:P8731 "${+media.id}" ; wdt:P11149 ?mu } LIMIT 1`;
  try {
    const res = await fetchImpl('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), { headers: { ...UA, Accept: 'application/sparql-results+json' }, signal: timeout(20000) });
    const b = res.ok ? (await res.json()).results.bindings[0] : null;
    if (b && /^[0-9a-z]{6,8}$/.test(b.mu.value)) return parseInt(b.mu.value, 36);
  } catch { /* on cherche par titre */ }
  const names = [...new Set([media.romaji, media.english].filter(Boolean))];
  for (const name of names) {
    const r = await mu('series/search', { search: name, perpage: 10 });
    const hit = pickSeries(r.results || [], media);
    if (hit) return hit;
    await pause(400);
  }
  return null;
}
function pickSeries(results, media) {
  const want = new Set([media.romaji, media.english, media.french].filter(Boolean).map(norm));
  const ok = results.filter(x => x.record
    && [x.record.title, x.hit_title].some(t => want.has(norm(String(t || '').replace(/\s*\((novel|light novel)\)\s*$/i, ''))))
    && (x.record.type === 'Novel') === (media.format === 'NOVEL')
    && (!media.year || !+x.record.year || Math.abs(+x.record.year - media.year) <= 1));
  return ok.length ? ok[0].record.series_id : null;
}

// « 1201-1202 » -> 1202 ; « 12.5 » -> 12 ; « Oneshot » -> null
function chapterNumber(s) {
  const n = (String(s || '').match(/\d+(?:\.\d+)?/g) || []).map(Number);
  return n.length ? Math.floor(Math.max(...n)) : null;
}
// Jour de première sortie de chaque chapitre, du plus récent au plus ancien : [[1202, '2026-12-20'], …]
function firstDates(rows, latest) {
  const by = new Map();
  for (const r of rows) {
    const n = chapterNumber(r.chapter);
    if (!n || !/^[12]\d{3}-\d\d-\d\d$/.test(r.release_date || '') || (latest && n > latest)) continue;
    if (!by.has(n) || r.release_date < by.get(n)) by.set(n, r.release_date);
  }
  return [...by].sort((a, b) => b[0] - a[0]).slice(0, 14);
}

const RHYTHMS = [[1.6, 'tous les jours'], [5, 'plusieurs fois par semaine'], [9, 'chaque semaine'], [18, 'toutes les deux semaines'], [45, 'chaque mois'], [80, 'tous les deux mois'], [Infinity, 'de temps en temps']];
/**
 * Rythme de sortie, d'après les vraies dates des derniers chapitres.
 * next = date estimée du prochain, seulement si le rythme est régulier et que cette date n'est pas passée.
 */
function rhythm(dates, now = Date.now()) {
  const days = [...new Set((dates || []).map(x => x[1]))].sort().reverse().slice(0, 11);
  if (days.length < 4) return null;
  const gaps = days.slice(1).map((d, i) => Math.round((dayOf(days[i]) - dayOf(d)) / DAY));
  const mid = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  const label = RHYTHMS.find(r => mid <= r[0])[1];
  const today = dayOf(iso(new Date(now)));
  const last = dayOf(days[0]);
  const regular = gaps.length >= 5 && mid >= 5 && gaps.filter(g => Math.abs(g - mid) <= Math.max(1, mid * 0.2)).length / gaps.length >= 0.7;
  const next = last + mid * DAY;
  // silence bien plus long que d'habitude : sans doute une pause
  const quiet = today - last > Math.max(3 * mid, 30) * DAY;
  return { label: quiet ? '' : label, next: regular && next >= today ? new Date(next).toISOString().slice(0, 10) : null, quiet };
}

async function chapters(info, media) {
  if (!info.mu) {
    info.mu = await findSeries(media);
    if (!info.mu) return; // inconnu de MangaUpdates
    await pause(400);
  }
  const s = await mu(`series/${info.mu}`);
  info.latest = Math.floor(+s.latest_chapter) || null;
  info.url = /^https:\/\/www\.mangaupdates\.com\//.test(s.url || '') ? s.url : '';
  await pause(400);
  const r = await mu('releases/search', { search: String(info.mu), search_type: 'series', perpage: 50, orderby: 'date' });
  info.dates = firstDates((r.results || []).map(x => x.record || {}), info.latest);
}

/* ---------------------------------- Tomes français ---------------------------------- */
const BNF = 'https://nouveautes-editeurs.bnf.fr';
let session = null; // { path, at }

// Le site range la recherche dans une session : on l'ouvre une fois, puis on cherche avec
async function openSession() {
  const res = await fetchImpl(`${BNF}/accueil`, { headers: UA, signal: timeout(30000) });
  if (!res.ok) throw new Error('bnf ' + res.status);
  const m = /action="(\/accueil;jsessionid=[0-9A-F]+)"/.exec(await res.text());
  if (!m) throw new Error('bnf : page inattendue');
  session = { path: m[1], at: Date.now() };
}
// Le site tourne sur plusieurs serveurs : la session n'est retrouvée à coup sûr que sur la même connexion, d'où les essais
async function searchBnf(title) {
  for (let i = 0; i < 6; i++) {
    if (!session || Date.now() - session.at > 10 * 60 * 1000) { await openSession(); await pause(300); }
    const res = await fetchImpl(BNF + session.path, {
      method: 'POST',
      headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: `JSESSIONID=${session.path.split('=')[1]}` },
      body: new URLSearchParams({ refineValue: title, category: 'FULL_TEXT', action: 'ADD_FILTER', page: '1', onRebondBySearch: 'true', modeAffichage: 'gridMode' }).toString(),
      signal: timeout(30000),
    });
    if (!res.ok) throw new Error('bnf ' + res.status);
    const books = readBnf(await res.text(), title);
    if (books) return books;
    session = null; // session perdue : le site a répondu ses nouveautés générales, à ne surtout pas prendre
    await pause(500 * (i + 1));
  }
  throw new Error('bnf : recherche impossible');
}

// Fin de l'objet JSON qui commence à text[start]
function jsonAt(text, start) {
  let depth = 0, str = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (str) { if (c === '\\') i++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === '{') depth++;
    else if (c === '}' && !--depth) { try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
}
// Résultats de la recherche ; null si la page répond à autre chose que notre recherche
function readBnf(html, title) {
  const at = html.indexOf('var session = {');
  const j = at < 0 ? null : jsonAt(html, at + 14);
  const s = j && j.NouveautesEditeursUserSession && j.NouveautesEditeursUserSession.lastSearch;
  if (!s || s.searchAction !== 'RESULTATS' || !s.filters || s.filters.FULL_TEXT !== title) return null;
  return ((s.livresToDetail && s.livresToDetail.livreModel) || []).map(x => ({
    id: x.idDeclarationDlEditeur, title: x.titre || '', sub: x.sousTitre || '', date: x.datePrevuePublication || '',
    publisher: x.nomEditeur || '', collection: x.nomCollection || '',
  }));
}

// Mots permis entre le titre et le numéro : « One Piece - Édition originale - Tome 114 », mais pas « One Piece Vivre Card - Tome 11 »
const EDITION = /^(?:(?:edition|editions|originale?|nouvelle|collector|perfect|deluxe|luxe|ultimate|star|double|triple|full|color|couleurs?|coffret|manga|webtoon|le|la|the)\s*)*$/;
const SPECIAL = /collector|coffret|coffre|grimoire|artbook|deluxe|luxe|perfect|ultimate|integrale|variant|(nouvelle|star|double|triple) edition|edition (?!originale)\w+/;
/** Garde les tomes de cette série, avec leur numéro et leur date. */
function pickVolumes(books, media) {
  const names = [...new Set([media.french, media.english, media.romaji].map(norm).filter(n => n.length > 1))].sort((a, b) => b.length - a.length);
  const out = new Map();
  for (const b of books) {
    const d = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(b.date);
    if (!d) continue;
    const t = norm(`${b.title} ${b.sub}`);
    const name = names.find(n => t === n || t.startsWith(n + ' '));
    if (!name) continue;
    if (media.format !== 'NOVEL' && /\b(light novel|roman)\b/.test(norm(`${b.title} ${b.sub} ${b.collection}`))) continue;
    const rest = t.slice(name.length).trim();
    const m = /^(.*?)\b(?:tome|t|vol|volume)\s*0*(\d{1,3})\b(.*)$/.exec(rest);
    if (!m || !EDITION.test(m[1].trim())) continue;
    const special = SPECIAL.test(rest);
    const v = { num: +m[2], date: `${d[3]}-${d[2]}-${d[1]}`, publisher: b.publisher, special, id: b.id };
    const key = `${v.num}|${v.date}`;
    const old = out.get(key);
    if (!old || (old.special && !special)) out.set(key, v); // même jour : l'édition normale plutôt que la collector
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.num - b.num);
}

async function volumes(info, media) {
  const names = [...new Set([media.french, media.english, media.romaji].filter(Boolean).map(s => s.replace(/\s*[×✕]\s*/g, ' x ').slice(0, 70)))].slice(0, 3);
  let found = [];
  const seen = new Set();
  for (const name of names) {
    if (seen.has(norm(name))) continue;
    seen.add(norm(name));
    found = pickVolumes(await searchBnf(name), media);
    if (found.length) break;
    await pause(600);
  }
  info.volumes = found;
}

/* ------------------------------------ Ensemble ------------------------------------ */
const running = media => !['FINISHED', 'CANCELLED'].includes(media.status); // fini : AniList donne le nombre de chapitres
const chaptersStale = (info, media, now) => running(media) && now - ((info && info.at) || 0) > CHAPTERS_TTL;
const volumesStale = (info, now) => now - ((info && info.volumesAt) || 0) > VOLUMES_TTL;
const stale = (info, media, now = Date.now()) => chaptersStale(info, media, now) || volumesStale(info, now);

/** Met à jour ce qui date (tout si force). Un site en panne n'efface rien : on réessaiera plus tard. */
async function refresh(old, media, force = false, now = Date.now()) {
  const info = { ...old };
  if (running(media) && (force || chaptersStale(old, media, now))) {
    try { await chapters(info, media); info.at = now; } catch { info.at = now - CHAPTERS_TTL + RETRY; }
  }
  if (force || volumesStale(old, now)) {
    try { await volumes(info, media); info.volumesAt = now; } catch { info.volumesAt = now - VOLUMES_TTL + RETRY; }
  }
  return info;
}

/** Ce que la page affiche. */
function view(info, now = Date.now()) {
  const today = iso(new Date(now));
  const list = (info.volumes || []).map(v => ({ ...v, url: `${BNF}/accueil?id_declaration=${encodeURIComponent(v.id)}` }));
  const out = list.filter(v => v.date <= today && !v.special);
  return {
    latest: info.latest || null, latestAt: (info.dates && info.dates[0] && info.dates[0][1]) || null, url: info.url || '',
    rhythm: rhythm(info.dates, now), coming: list.filter(v => v.date > today), out: out[out.length - 1] || null,
  };
}

/** Mangas dont on cherche les sorties : en cours, en pause, relus, et les favoris. */
const followed = e => !!e && (['CURRENT', 'REPEATING', 'PAUSED'].includes(e.status) || !!e.favourite);

module.exports = { setFetch, norm, pickSeries, chapterNumber, firstDates, rhythm, readBnf, pickVolumes, stale, refresh, view, followed };
