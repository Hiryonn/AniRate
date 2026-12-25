// Liste en ligne (facultatif) : avec le compte Ednid du launcher, la liste est copiée dans la table
// Supabase « anirate_entries » (voir ednid-factory/supabase/anirate.sql). Elle suit alors l'utilisateur
// d'un PC à l'autre, et ses amis voient ses notes sur la fiche d'un animé.
// Sans compte, ou tant que la table n'existe pas, tout reste en local, sans erreur.
'use strict';

let fetchImpl = (...a) => fetch(...a);
function setFetch(f) { if (f) fetchImpl = f; }

// Deux tables séparées : AniQuizz, AniDeck et AniWatch lisent celle des animés, les mangas ne s'y mélangent pas
const TABLES = { ANIME: 'anirate_entries', MANGA: 'anirate_manga_entries' };
const RPC = { ANIME: 'anirate', MANGA: 'anirate_manga' };
const tableOf = kind => TABLES[kind] || TABLES.ANIME;

function headers(acc, extra = {}) {
  return {
    apikey: acc.supabase.anonKey,
    Authorization: `Bearer ${acc.supabase.accessToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...extra,
  };
}
const usable = acc => !!(acc && acc.signedIn && acc.user && acc.supabase && acc.supabase.url && acc.supabase.anonKey && acc.supabase.accessToken);

async function call(acc, method, query, body, extra) {
  if (!usable(acc)) return { ok: false, reason: 'no-account' };
  const url = `${acc.supabase.url.replace(/\/$/, '')}/rest/v1/${query}`;
  let res;
  try {
    res = await fetchImpl(url, { method, headers: headers(acc, extra), body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    return { ok: false, reason: 'network', error: e.message };
  }
  const text = await res.text().catch(() => '');
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* vide */ }
  if (!res.ok) {
    // table absente (anirate.sql pas encore exécuté) : 404 / code PGRST205 ou 42P01
    const missing = res.status === 404 || /PGRST205|42P01|does not exist|Could not find the table/i.test(text);
    return { ok: false, reason: missing ? 'missing-table' : res.status === 401 ? 'expired' : 'error', status: res.status, error: (data && data.message) || text.slice(0, 200) };
  }
  return { ok: true, data };
}

// Ce qui part en ligne : jamais les notes personnelles (texte), seulement statut, note et progression
function toRow(e) {
  const m = e.media || {};
  return {
    media_id: e.id,
    status: e.status,
    score: e.score || 0,
    progress: e.progress || 0,
    repeat: e.repeat || 0,
    favourite: !!e.favourite,
    title: String(m.title || '').slice(0, 300),
    cover: String(m.cover || '').slice(0, 500),
    ...(m.type === 'MANGA'
      ? { volumes_read: e.volumes || 0, chapters: m.chapters || null, volumes: m.volumes || null }
      : { episodes: m.episodes || null }),
    started_at: e.startedAt || null,
    completed_at: e.completedAt || null,
    updated_at: new Date(e.updatedAt || Date.now()).toISOString(),
  };
}

function fromRow(r, kind) {
  const manga = kind === 'MANGA';
  return {
    id: r.media_id,
    status: r.status,
    score: r.score || 0,
    progress: r.progress || 0,
    repeat: r.repeat || 0,
    favourite: !!r.favourite,
    startedAt: r.started_at || null,
    completedAt: r.completed_at || null,
    updatedAt: Date.parse(r.updated_at) || 0,
    ...(manga ? { volumes: r.volumes_read || 0 } : null),
    media: { title: r.title || '', cover: r.cover || '', ...(manga ? { type: 'MANGA', chapters: r.chapters || null, volumes: r.volumes || null } : { episodes: r.episodes || null }) },
  };
}

const NO_ACCOUNT = { ok: false, reason: 'no-account' };

async function push(acc, entries, kind) {
  if (!usable(acc)) return NO_ACCOUNT;
  const rows = entries.filter(e => e && e.id && e.status).map(e => ({ user_id: acc.user.id, ...toRow(e) }));
  if (!rows.length) return { ok: true };
  for (let i = 0; i < rows.length; i += 200) {
    const r = await call(acc, 'POST', `${tableOf(kind)}?on_conflict=user_id,media_id`, rows.slice(i, i + 200), { Prefer: 'resolution=merge-duplicates,return=minimal' });
    if (!r.ok) return r;
  }
  return { ok: true };
}

async function remove(acc, mediaId, kind) {
  if (!usable(acc)) return NO_ACCOUNT;
  return call(acc, 'DELETE', `${tableOf(kind)}?user_id=eq.${encodeURIComponent(acc.user.id)}&media_id=eq.${+mediaId}`, null, { Prefer: 'return=minimal' });
}

async function pull(acc, kind) {
  if (!usable(acc)) return NO_ACCOUNT;
  const r = await call(acc, 'GET', `${tableOf(kind)}?select=*&user_id=eq.${encodeURIComponent(acc.user.id)}&limit=5000`);
  return r.ok ? { ok: true, rows: (r.data || []).map(x => fromRow(x, kind)) } : r;
}

// Notes des amis sur un animé (la sécurité de la table ne renvoie que les miennes et celles de mes amis)
async function friends(acc, mediaId, kind) {
  if (!usable(acc)) return NO_ACCOUNT;
  const r = await call(acc, 'GET', `${tableOf(kind)}?select=status,score,progress,favourite,updated_at,user_id,profiles(username,display_name,avatar_url)&media_id=eq.${+mediaId}&user_id=neq.${encodeURIComponent(acc.user.id)}&order=updated_at.desc&limit=50`);
  if (!r.ok) return r;
  return {
    ok: true,
    rows: (r.data || []).map(x => ({
      userId: x.user_id,
      name: (x.profiles && (x.profiles.display_name || x.profiles.username)) || 'Ami',
      avatar: (x.profiles && x.profiles.avatar_url) || '',
      status: x.status, score: x.score || 0, progress: x.progress || 0, favourite: !!x.favourite,
    })),
  };
}

/* ------------------------------ Profils des amis ------------------------------
 * La sécurité de la table ne renvoie que ma liste et celles de mes amis : les autres
 * user_id visibles sont donc forcément des amis qui utilisent AniRate. */
async function friendsList(acc, kind) {
  if (!usable(acc)) return NO_ACCOUNT;
  const r = await call(acc, 'GET', `${tableOf(kind)}?select=user_id,status&user_id=neq.${encodeURIComponent(acc.user.id)}&limit=20000`);
  if (!r.ok) return r;
  const by = new Map();
  for (const x of r.data || []) {
    const f = by.get(x.user_id) || { userId: x.user_id, total: 0, completed: 0, watching: 0 };
    f.total++;
    if (x.status === 'COMPLETED') f.completed++;
    if (x.status === 'CURRENT' || x.status === 'REPEATING') f.watching++;
    by.set(x.user_id, f);
  }
  if (!by.size) return { ok: true, rows: [] };
  const p = await call(acc, 'GET', `profiles?select=id,username,display_name,avatar_url&id=in.(${[...by.keys()].map(encodeURIComponent).join(',')})`);
  const prof = new Map(((p.ok && p.data) || []).map(x => [x.id, x]));
  return {
    ok: true,
    rows: [...by.values()].map(f => {
      const x = prof.get(f.userId) || {};
      return { ...f, name: x.display_name || x.username || 'Ami', avatar: x.avatar_url || '' };
    }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
  };
}

async function friendEntries(acc, userId, kind) {
  if (!usable(acc)) return NO_ACCOUNT;
  const id = encodeURIComponent(String(userId || ''));
  const [r, p] = await Promise.all([
    call(acc, 'GET', `${tableOf(kind)}?select=*&user_id=eq.${id}&limit=5000`),
    call(acc, 'GET', `profiles?select=id,username,display_name,avatar_url&id=eq.${id}`),
  ]);
  if (!r.ok) return r;
  const x = (p.ok && p.data && p.data[0]) || {};
  return { ok: true, name: x.display_name || x.username || 'Ami', avatar: x.avatar_url || '', rows: (r.data || []).map(y => fromRow(y, kind)) };
}

/* ----------------------- Notes de la communauté AniRate -----------------------
 * Seulement les utilisateurs d'AniRate (comptes Ednid) : moyenne, nombre de votes,
 * répartition des notes et des statuts. Fonctions SQL anirate_community / anirate_top
 * (anonymes : aucun nom ni identifiant ne sort). */
async function community(acc, ids, kind) {
  if (!usable(acc)) return NO_ACCOUNT;
  const list = [...new Set(ids.map(Number).filter(n => n > 0))];
  const out = new Map();
  for (let i = 0; i < list.length; i += 200) {
    const r = await call(acc, 'POST', `rpc/${RPC[kind] || RPC.ANIME}_community`, { ids: list.slice(i, i + 200) });
    if (!r.ok) return r;
    for (const x of r.data || []) {
      out.set(x.media_id, {
        members: x.members || 0, scored: x.scored || 0, mean: x.mean == null ? null : +x.mean, favourites: x.favourites || 0,
        scoreDistribution: x.score_dist || [], statusDistribution: x.status_dist || [],
      });
    }
  }
  return { ok: true, stats: out };
}

async function top(acc, n = 30, kind = 'ANIME') {
  if (!usable(acc)) return NO_ACCOUNT;
  const r = await call(acc, 'POST', `rpc/${RPC[kind] || RPC.ANIME}_top`, { n });
  return r.ok ? { ok: true, rows: (r.data || []).map(x => ({ id: x.media_id, mean: +x.mean, scored: x.scored })) } : r;
}

// Remplace les chiffres d'AniList (note, popularité, favoris, classements, répartitions) par ceux d'AniRate
function applyCommunity(m, s) {
  if (!m) return m;
  m.averageScore = s && s.scored ? Math.round(s.mean) : null;
  m.meanScore = m.averageScore;
  m.scoreCount = s ? s.scored : 0;
  m.popularity = s ? s.members : 0;
  m.favourites = s ? s.favourites : 0;
  m.rankings = [];
  m.stats = { scoreDistribution: s ? s.scoreDistribution : [], statusDistribution: s ? s.statusDistribution : [] };
  return m;
}

/**
 * Fusion au démarrage : la version la plus récente de chaque animé gagne.
 * Renvoie { local: entrées à écrire en local, upload: entrées locales plus récentes à envoyer }.
 */
function merge(localEntries, remoteEntries) {
  const local = new Map(localEntries.map(e => [e.id, e]));
  const toLocal = [], upload = [];
  const seen = new Set();
  for (const r of remoteEntries) {
    seen.add(r.id);
    const l = local.get(r.id);
    if (!l) toLocal.push({ ...r, notes: '', lists: [], createdAt: r.updatedAt });
    else if ((r.updatedAt || 0) > (l.updatedAt || 0) + 1000) toLocal.push({ ...l, ...r, media: { ...(r.media || {}), ...(l.media || {}) } });
    else if ((l.updatedAt || 0) > (r.updatedAt || 0) + 1000) upload.push(l);
  }
  for (const l of localEntries) if (!seen.has(l.id)) upload.push(l);
  return { local: toLocal, upload };
}

module.exports = { setFetch, usable, push, remove, pull, friends, friendsList, friendEntries, community, top, applyCommunity, merge, toRow, fromRow };
