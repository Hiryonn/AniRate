// Fiches d'animés et de mangas : API GraphQL publique d'AniList (gratuite pour un usage non commercial,
// 90 requêtes par minute au plus, parfois 30 quand leur serveur est chargé).
// https://docs.anilist.co/guide/terms-of-use
'use strict';

const ENDPOINT = 'https://graphql.anilist.co';
const UA = 'AniRate/1.0 (+https://github.com/Hiryonn/AniRate)';

// deux chemins réseau : celui de Chromium (proxy du système) puis celui de Node
let fetchers = [(...a) => fetch(...a)];
function setFetch(...fns) { fetchers = fns.filter(Boolean); }

async function fetchAny(url, opts = {}) {
  let lastErr = null, lastRes = null;
  for (const f of fetchers) {
    try {
      const res = await f(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
      if (res.ok || res.status === 404 || res.status === 429 || res.status === 400) return res;
      lastRes = res;
    } catch (err) { lastErr = err; }
  }
  if (lastRes) return lastRes;
  const e = new Error(`Pas de connexion aux fiches d'animés (internet, pare-feu ?) : ${lastErr ? lastErr.message : 'erreur réseau'}`);
  e.network = true;
  throw e;
}

// Une requête à la fois, espacées de 700 ms : on reste sous la limite même quand elle est à 90/min.
let chain = Promise.resolve();
let last = 0;
function queued(fn) {
  const run = chain.then(async () => {
    const wait = Math.max(0, last + 700 - Date.now());
    if (wait) await new Promise(r => setTimeout(r, wait));
    last = Date.now();
    return fn();
  });
  chain = run.catch(() => {});
  return run;
}

// Petit cache mémoire (5 min) : revenir sur une page ne refait pas la requête
const cache = new Map();
const CACHE_MS = 5 * 60 * 1000;

async function gql(query, variables = {}, tries = 3) {
  const key = query + JSON.stringify(variables);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const data = await queued(async () => {
    const res = await fetchAny(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 429 && tries > 1) {
      const s = parseInt(res.headers.get('retry-after') || '30', 10);
      await new Promise(r => setTimeout(r, Math.min(65, s + 1) * 1000));
      return { retry: true };
    }
    const text = await res.text().catch(() => '');
    let json = null;
    try { json = JSON.parse(text); } catch { /* page de blocage… */ }
    const msg = json && json.errors && json.errors[0] && json.errors[0].message;
    if (res.status === 429) throw Object.assign(new Error('Trop de requêtes, réessaie dans une minute'), { network: true });
    if (!json) throw Object.assign(new Error(`Réponse inattendue du serveur des fiches (HTTP ${res.status})`), { network: true });
    if (!res.ok || json.errors) throw new Error(`Fiches d'animés${res.status !== 200 ? ` (HTTP ${res.status})` : ''} : ${msg || 'erreur inconnue'}`);
    return { data: json.data };
  });
  if (data.retry) return gql(query, variables, tries - 1);
  cache.set(key, { at: Date.now(), data: data.data });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return data.data;
}

/* ------------------------------------ Champs ------------------------------------ */
const CARD = `
  id type chapters volumes countryOfOrigin idMal isAdult format status episodes duration season seasonYear genres
  startDate { year month day }
  title { romaji english native userPreferred }
  coverImage { extraLarge large color }
  bannerImage
  studios(isMain: true) { nodes { name } }
  nextAiringEpisode { episode airingAt }
`;

const DETAIL = `
  ${CARD}
  synonyms source hashtag countryOfOrigin
  description(asHtml: false)
  endDate { year month day }
  allStudios: studios { edges { isMain node { id name } } }
  tags { name rank isMediaSpoiler category }
  relations { edges { relationType node { id type format status seasonYear title { userPreferred romaji english } coverImage { large color } } } }
  characters(sort: [ROLE, RELEVANCE, ID], perPage: 12) {
    edges { role node { id name { full userPreferred } image { large } }
      voiceActors(language: JAPANESE, sort: RELEVANCE) { id name { full userPreferred } image { large } } }
  }
  staff(sort: [RELEVANCE, ID], perPage: 8) { edges { role node { id name { full } image { large } } } }
  recommendations(perPage: 12, sort: RATING_DESC) {
    nodes { rating mediaRecommendation { ${CARD} } }
  }
`;

// Un manga a en plus son auteur, et les sites où le lire légalement
const AUTHOR = 'authors: staff(perPage: 4, sort: [RELEVANCE, ID]) { edges { role node { name { full } } } }';
const cardOf = kind => (kind === 'MANGA' ? `${CARD} ${AUTHOR}` : CARD);
const typeOf = kind => (kind === 'MANGA' ? 'MANGA' : 'ANIME');

/* ------------------------------------ Requêtes ------------------------------------ */
async function details(id, kind) {
  const d = await gql(`query ($id: Int) { Media(id: $id, type: ${typeOf(kind)}) { ${DETAIL} ${kind === 'MANGA' ? `${AUTHOR} externalLinks { site url language type }` : ''} } }`, { id: +id });
  return d.Media;
}

// Plusieurs fiches légères d'un coup (liste importée, cache des stats)
async function cards(ids, kind) {
  const out = [];
  const list = [...new Set(ids.map(Number).filter(Boolean))];
  for (let i = 0; i < list.length; i += 50) {
    const d = await gql(`query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ${typeOf(kind)}) { ${cardOf(kind)} } } }`, { ids: list.slice(i, i + 50) });
    out.push(...d.Page.media);
  }
  return out;
}

const SORTS = {
  trending: 'TRENDING_DESC', popular: 'POPULARITY_DESC', recent: 'START_DATE_DESC',
  title: 'TITLE_ROMAJI', match: 'SEARCH_MATCH',
};

// Recherche et parcours : texte, genre, année, saison (animés), pays (mangas), format, tri
async function browse(f = {}, page = 1, perPage = 30) {
  const vars = { page, perPage, sort: [SORTS[f.sort] || (f.q ? 'SEARCH_MATCH' : 'POPULARITY_DESC')] };
  const manga = f.kind === 'MANGA';
  const args = [`type: ${typeOf(f.kind)}`, 'isAdult: false', 'sort: $sort'];
  const decl = ['$page: Int', '$perPage: Int', '$sort: [MediaSort]'];
  const add = (name, type, value, arg = `${name}: $${name}`) => {
    if (value === undefined || value === null || value === '') return;
    vars[name] = value; decl.push(`$${name}: ${type}`); args.push(arg);
  };
  add('search', 'String', f.q ? String(f.q).slice(0, 100) : '');
  add('genre', 'String', f.genre || '');
  if (manga && f.year) { // AniList ne donne pas d'année de saison aux mangas
    add('from', 'FuzzyDateInt', +f.year * 10000 - 1, 'startDate_greater: $from');
    add('to', 'FuzzyDateInt', (+f.year + 1) * 10000, 'startDate_lesser: $to');
  }
  if (!manga) add('seasonYear', 'Int', f.year ? +f.year : null);
  if (!manga) add('season', 'MediaSeason', f.season || '');
  if (manga) add('country', 'CountryCode', f.country || '', 'countryOfOrigin: $country');
  add('format', 'MediaFormat', f.format || '');
  add('status', 'MediaStatus', f.status || '');
  const q = `query (${decl.join(', ')}) { Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage } media(${args.join(', ')}) { ${cardOf(f.kind)} } } }`;
  const d = await gql(q, vars);
  return { items: d.Page.media, hasNext: d.Page.pageInfo.hasNextPage };
}

function currentSeason(date = new Date()) {
  const m = date.getMonth();
  return { season: ['WINTER', 'WINTER', 'SPRING', 'SPRING', 'SPRING', 'SUMMER', 'SUMMER', 'SUMMER', 'FALL', 'FALL', 'FALL', 'WINTER'][m], year: m === 11 ? date.getFullYear() + 1 : date.getFullYear() };
}

// Onglet « Sorties » : la saison en cours et les suivantes
function nextSeasons(n = 4, date = new Date()) {
  const order = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
  const out = [currentSeason(date)];
  while (out.length < n) {
    const p = out[out.length - 1];
    const i = (order.indexOf(p.season) + 1) % 4;
    out.push({ season: order[i], year: i ? p.year : p.year + 1 });
  }
  return out;
}
const inSeasons = (m, list) => list.some(s => s.season === m.season && s.year === m.seasonYear);

// Une page des sorties d'une saison, ou de « plus tard » (sans saison) : annoncés hors des saisons affichées
async function releases(f, page = 1) {
  const later = !(f && f.season);
  const q = `query ($page: Int${later ? '' : ', $season: MediaSeason, $year: Int'}) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage }
    media(type: ANIME, isAdult: false, sort: [POPULARITY_DESC, ID], ${later ? 'status: NOT_YET_RELEASED' : 'season: $season, seasonYear: $year, status_not: CANCELLED'}) { ${CARD} } } }`;
  const d = await gql(q, later ? { page } : { page, season: f.season, year: +f.year });
  const shown = nextSeasons();
  return { items: later ? d.Page.media.filter(m => !inSeasons(m, shown)) : d.Page.media, hasNext: d.Page.pageInfo.hasNextPage };
}

const fuzzy = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return fuzzy(d); };

// Mangas annoncés (pas encore commencés) et séries commencées ces deux derniers mois
async function newManga(page = 1) {
  const q = `query ($page: Int, $from: FuzzyDateInt) {
    soon: Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(type: MANGA, isAdult: false, status: NOT_YET_RELEASED, sort: [POPULARITY_DESC, ID]) { ${cardOf('MANGA')} } }
    ${page === 1 ? `recent: Page(perPage: 30) { media(type: MANGA, isAdult: false, status: RELEASING, startDate_greater: $from, sort: [POPULARITY_DESC, ID]) { ${cardOf('MANGA')} } }` : ''} }`;
  const d = await gql(q, { page, from: daysAgo(61) });
  return { items: [...d.soon.media, ...((d.recent && d.recent.media) || [])], hasNext: d.soon.pageInfo.hasNextPage };
}

async function homeManga() {
  const c = cardOf('MANGA');
  const d = await gql(`query ($from: FuzzyDateInt) {
    trending: Page(perPage: 16) { media(type: MANGA, isAdult: false, sort: TRENDING_DESC) { ${c} } }
    fresh: Page(perPage: 16) { media(type: MANGA, isAdult: false, startDate_greater: $from, sort: POPULARITY_DESC) { ${c} } }
    popular: Page(perPage: 16) { media(type: MANGA, isAdult: false, sort: POPULARITY_DESC) { ${c} } }
  }`, { from: daysAgo(365) });
  return { trending: d.trending.media, season_: d.fresh.media, popular: d.popular.media, top: [] };
}

// Accueil : quatre rangées en une seule requête
async function home() {
  const { season, year } = currentSeason();
  const q = `query ($season: MediaSeason, $year: Int) {
    trending: Page(perPage: 16) { media(type: ANIME, isAdult: false, sort: TRENDING_DESC) { ${CARD} } }
    season: Page(perPage: 16) { media(type: ANIME, isAdult: false, season: $season, seasonYear: $year, sort: POPULARITY_DESC) { ${CARD} } }
    popular: Page(perPage: 16) { media(type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${CARD} } }
  }`;
  const d = await gql(q, { season, year });
  // « Les mieux notés » vient des notes AniRate (ajouté par main.js)
  return { season, year, trending: d.trending.media, season_: d.season.media, popular: d.popular.media, top: [] };
}

async function genres() {
  const d = await gql('query { GenreCollection }');
  return (d.GenreCollection || []).filter(g => g !== 'Hentai');
}

/* --------------------------------- Mise en forme --------------------------------- */
function cleanDescription(d) {
  return String(d || '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n').replace(/\(Source:[^)]*\)\s*$/i, '').trim();
}

// Auteur d'un manga : scénario et dessin d'abord, jamais les assistants ou traducteurs
function authorOf(m) {
  const edges = (m && m.authors && m.authors.edges) || [];
  const names = edges.filter(x => /^(story|art|original (creator|story))/i.test(x.role || '')).map(x => x.node && x.node.name && x.node.name.full).filter(Boolean);
  return [...new Set(names)].slice(0, 2).join(', ');
}

// Ce qu'on garde avec chaque entrée de la liste : de quoi l'afficher et calculer les stats hors ligne
function slim(m) {
  if (!m) return null;
  const t = m.title || {};
  const manga = m.type === 'MANGA' ? { type: 'MANGA', chapters: m.chapters || null, volumes: m.volumes || null, country: m.countryOfOrigin || '', author: authorOf(m) } : null;
  return {
    ...manga,
    title: t.userPreferred || t.romaji || t.english || '',
    romaji: t.romaji || '', english: t.english || '', native: t.native || '',
    french: t.french || '',
    cover: (m.coverImage && (m.coverImage.large || m.coverImage.extraLarge)) || '',
    color: (m.coverImage && m.coverImage.color) || '',
    banner: m.bannerImage || '',
    format: m.format || '', status: m.status || '',
    episodes: m.episodes || null, duration: m.duration || null,
    year: m.seasonYear || (m.startDate && m.startDate.year) || null,
    season: m.season || '',
    genres: m.genres || [],
    averageScore: m.averageScore || null, // note AniRate quand main.js l'a ajoutée, jamais celle d'AniList
    studio: (m.studios && m.studios.nodes && m.studios.nodes[0] && m.studios.nodes[0].name) || '',
  };
}

module.exports = { setFetch, gql, details, cards, browse, home, genres, slim, authorOf, newManga, homeManga, cleanDescription, currentSeason, nextSeasons, releases, SORTS };
