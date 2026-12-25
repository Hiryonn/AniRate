'use strict';
/* global EdnidUI, EdnidWhatsNew */
const AL = window.AniRateList; // src/list.js
// window.api : exposé par preload.js (déjà une variable globale, ne pas la redéclarer)

/* ====================================== État ====================================== */
const S = {
  version: '',
  frTitles: {}, // id AniList -> titre français arrivé après l'affichage
  kind: 'ANIME', // côté affiché : ANIME | MANGA (bouton en haut)
  lists: { ANIME: new Map(), MANGA: new Map() }, // id -> entrée
  get entries() { return this.lists[this.kind]; },
  mangaInfo: {}, // id -> dernier chapitre, prochain tome français…
  settings: {},
  activities: { ANIME: [], MANGA: [] },
  get activity() { return this.activities[this.kind]; },
  aniwatch: { found: false },
  cloud: { status: 'off' },
  account: null,
  view: 'home',
  params: {},
  history: [],
  homeData: {}, // par côté
  genres: null,
  seasons: [], // saisons de l'onglet « Sorties »
  releases: { tab: 0, sort: 'popular', mine: false },
  mangaTab: 'mine', // onglet « Sorties » côté mangas
  listFilter: { tab: 'ALL', q: '', sort: 'updated', mode: 'table' },
  browse: { q: '', genre: '', year: '', season: '', format: '', status: '', sort: '', country: '' },
};
// Les mots qui changent entre les deux côtés
const WORDS = {
  ANIME: {
    one: 'animé', many: 'animés', unit: 'épisode', units: 'épisodes', done: 'vus', short: 'Ép.', now: 'Je regarde', again: 'Revu (fois)', already: 'Déjà vu',
    next: "J'ai vu l'épisode suivant", all: 'Tous les épisodes sont déjà vus', emission: 'Diffusion',
    browse: 'Cherche un animé, ou fouille par genre, année et saison.', season: 'Cette saison',
  },
  MANGA: {
    one: 'manga', many: 'mangas', unit: 'chapitre', units: 'chapitres', done: 'lus', short: 'Ch.', now: 'Je lis', again: 'Relu (fois)', already: 'Déjà lu',
    next: "J'ai lu le chapitre suivant", all: 'Tous les chapitres sont déjà lus', emission: 'Publication',
    browse: 'Cherche un manga, un manhwa ou un light novel, ou fouille par genre, année et pays.', season: 'Séries récentes',
  },
};
const W = () => WORDS[S.kind];
const onManga = () => S.kind === 'MANGA';
const statusOf = s => AL.statusLabel(s, S.kind);

/* ===================================== Outils ===================================== */
const $ = (sel, el = document) => el.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cssUrl = u => (u ? `background-image:url('${String(u).replace(/['"()\\\s]/g, encodeURIComponent)}')` : '');
const view = () => $('#view');

const FORMAT = { TV: 'Série TV', TV_SHORT: 'Format court', MOVIE: 'Film', SPECIAL: 'Spécial', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Clip', MANGA: 'Manga', NOVEL: 'Light novel', ONE_SHOT: 'One-shot' };
const COUNTRY = { JP: 'Japon', KR: 'Corée', CN: 'Chine', TW: 'Taïwan' };
// « Manhwa » et « Manhua » : mangas coréens et chinois
const formatOf = m => (m && m.format === 'MANGA' && { KR: 'Manhwa', CN: 'Manhua', TW: 'Manhua' }[m.countryOfOrigin || m.country]) || FORMAT[m && m.format] || (m && m.format) || '';
const formatsFor = kind => Object.entries(FORMAT).filter(([k]) => ['MANGA', 'NOVEL', 'ONE_SHOT'].includes(k) === (kind === 'MANGA'));
const MSTATUS = { FINISHED: 'Terminé', RELEASING: 'En diffusion', NOT_YET_RELEASED: 'Pas encore sorti', CANCELLED: 'Annulé', HIATUS: 'En pause' };
const SEASON = { WINTER: 'Hiver', SPRING: 'Printemps', SUMMER: 'Été', FALL: 'Automne' };
const SOURCE = {
  ORIGINAL: 'Original', MANGA: 'Manga', LIGHT_NOVEL: 'Light novel', VISUAL_NOVEL: 'Visual novel', VIDEO_GAME: 'Jeu vidéo',
  OTHER: 'Autre', NOVEL: 'Roman', DOUJINSHI: 'Doujinshi', ANIME: 'Anime', WEB_NOVEL: 'Web novel', LIVE_ACTION: 'Live action',
  GAME: 'Jeu', COMIC: 'Comics', MULTIMEDIA_PROJECT: 'Projet multimédia', PICTURE_BOOK: 'Livre illustré',
};
const RELATION = {
  ADAPTATION: 'Adaptation', PREQUEL: 'Préquelle', SEQUEL: 'Suite', PARENT: 'Histoire principale', SIDE_STORY: 'Histoire parallèle',
  CHARACTER: 'Personnages communs', SUMMARY: 'Résumé', ALTERNATIVE: 'Version alternative', SPIN_OFF: 'Spin-off', OTHER: 'Autre',
  SOURCE: 'Œuvre originale', COMPILATION: 'Compilation', CONTAINS: 'Contient',
};
const ROLE = { MAIN: 'Principal', SUPPORTING: 'Secondaire', BACKGROUND: 'Figurant' };
const GENRE = {
  Action: 'Action', Adventure: 'Aventure', Comedy: 'Comédie', Drama: 'Drame', Ecchi: 'Ecchi', Fantasy: 'Fantasy', Horror: 'Horreur',
  'Mahou Shoujo': 'Magical girl', Mecha: 'Mecha', Music: 'Musique', Mystery: 'Mystère', Psychological: 'Psychologique',
  Romance: 'Romance', 'Sci-Fi': 'Science-fiction', 'Slice of Life': 'Tranche de vie', Sports: 'Sport', Supernatural: 'Surnaturel', Thriller: 'Thriller',
};
const GENRE_COLORS = ['#58c95a', '#2fa8f5', '#8b5cf6', '#f06a9b', '#e9586a', '#f5a04a', '#36c5d0', '#c9a227', '#7b8cff', '#ff7a59'];
const STATUS_COLOR = { CURRENT: '#4ea4ff', REPEATING: '#36c5d0', COMPLETED: '#3ccf91', PAUSED: '#f5b041', DROPPED: '#f2545b', PLANNING: '#a2a2b8' };
const mstatus = (s, kind = S.kind) => (kind === 'MANGA' && s === 'RELEASING' ? 'En cours de publication' : MSTATUS[s] || s);
const genreFr = g => GENRE[g] || g;
const fmtNum = n => Number(n || 0).toLocaleString('fr-FR');
const fmtDate = d => {
  if (!d || !d.year) return '';
  if (!d.month) return String(d.year);
  return new Date(d.year, d.month - 1, d.day || 1).toLocaleDateString('fr-FR', d.day ? { day: 'numeric', month: 'long', year: 'numeric' } : { month: 'long', year: 'numeric' });
};
const ago = t => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  if (s < 7 * 86400) return `il y a ${Math.round(s / 86400)} j`;
  return new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};
const hours = min => (min >= 600 ? `${fmtNum(Math.round(min / 60))} h` : `${Math.round((min / 60) * 10) / 10} h`.replace('.', ','));

function titleOf(m) {
  if (!m) return '';
  const t = m.title && typeof m.title === 'object' ? m.title : m;
  const lang = S.settings.titleLang;
  if (lang === 'french') return (m.id && S.frTitles[m.id]) || t.french || t.english || t.romaji || t.userPreferred || t.title || '';
  if (lang === 'english') return t.english || t.romaji || t.userPreferred || t.title || '';
  if (lang === 'native') return t.native || t.romaji || t.userPreferred || t.title || '';
  return t.romaji || t.userPreferred || t.title || t.english || '';
}
const coverOf = m => (m && (m.coverImage ? m.coverImage.extraLarge || m.coverImage.large : m.cover)) || '';
const score = s => AL.formatScore(s, S.settings.scoreSystem);
const scoreUnit = () => (S.settings.scoreSystem === '100' ? '/100' : S.settings.scoreSystem === '5' ? '' : '/10');

const ICON = {
  plus: '<svg class="i" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  heart: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.6 4.5 7.2 4.5c2 0 3.6 1.1 4.8 2.7 1.2-1.6 2.8-2.7 4.8-2.7 3.6 0 5.7 3.5 4.5 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>',
  star: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.8l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 16.8l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  edit: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M4 17.2V20h2.8l8.3-8.3-2.8-2.8zM19.7 7.1a1 1 0 0 0 0-1.4l-1.4-1.4a1 1 0 0 0-1.4 0l-1.6 1.6 2.8 2.8z"/></svg>',
  play: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M8 5.5v13l10.5-6.5z"/></svg>',
  trophy: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M7 3h10v2h3v3a4 4 0 0 1-4 4 5 5 0 0 1-3 2.8V17h3v3H8v-3h3v-2.2A5 5 0 0 1 8 12a4 4 0 0 1-4-4V5h3zm0 4H6v1a2 2 0 0 0 1 1.7zm10 0v2.7A2 2 0 0 0 18 8V7z"/></svg>',
  grid: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z"/></svg>',
  rows: '<svg class="i" viewBox="0 0 24 24"><path fill="currentColor" d="M4 5h16v3H4zm0 5.5h16v3H4zM4 16h16v3H4z"/></svg>',
};

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), ms);
}
const loading = () => '<div class="loading"><div class="spin"></div></div>';
const errorBox = (e, retry) => `<div class="error-box"><b>Impossible de charger les fiches.</b><br><span class="muted">${esc(e)}</span>${retry ? `<div style="margin-top:10px"><button class="btn small" data-retry>Réessayer</button></div>` : ''}</div>`;

/* ===================================== Navigation ===================================== */
function go(v, params = {}, push = true, kind = S.kind) {
  if (push && (S.view !== v || S.kind !== kind || JSON.stringify(S.params) !== JSON.stringify(params))) S.history.push({ v: S.view, p: S.params, k: S.kind });
  if (S.history.length > 50) S.history.shift();
  setKind(kind);
  S.view = v;
  S.params = params;
  document.querySelectorAll('.nav-link').forEach(b => b.classList.toggle('active', b.dataset.go === v));
  view().scrollTop = 0;
  closeMenu();
  render();
}
function back() {
  const h = S.history.pop();
  if (h) go(h.v, h.p, false, h.k);
}
// Animés ou mangas : chaque côté a sa liste, ses recherches, son profil et ses amis
function setKind(kind) {
  document.querySelectorAll('[data-kind]').forEach(b => b.classList.toggle('on', b.dataset.kind === kind));
  $('#searchInput').placeholder = `Rechercher un ${WORDS[kind].one}…`;
  if (S.kind === kind) return;
  S.kind = kind;
  S.browse = { ...EMPTY_BROWSE };
  $('#searchInput').value = '';
  api.setSettings({ kind });
}
const EMPTY_BROWSE = { q: '', genre: '', year: '', season: '', format: '', status: '', sort: '', country: '' };
function switchKind(kind) {
  if (kind === S.kind) return;
  // une fiche ou un ami n'existe que d'un côté
  const v = S.view === 'anime' ? 'home' : S.view === 'friend' ? 'friend' : S.view;
  go(v, S.view === 'friend' ? S.params : {}, true, kind);
}
function render() {
  const v = S.view;
  if (v === 'home') return renderHome();
  if (v === 'search') return renderBrowse();
  if (v === 'releases') return onManga() ? renderMangaReleases() : renderReleases();
  if (v === 'anime') return renderAnime(S.params.id);
  if (v === 'list') return renderList();
  if (v === 'profile') return renderProfile();
  if (v === 'friends') return renderFriends();
  if (v === 'friend') return renderFriend(S.params.id);
  if (v === 'settings') return renderSettings();
}
function rerenderIfLocal() {
  // vues qui affichent la liste : on redessine après une modification
  if (['list', 'profile', 'home'].includes(S.view)) render();
}

/* ===================================== Cartes ===================================== */
function card(m) {
  const e = S.entries.get(m.id);
  const sc = m.averageScore ? `<span class="card-badge">${ICON.star.replace('class="i"', 'class="i" style="width:12px;height:12px;color:var(--accent)"')}${m.averageScore}%</span>` : '';
  const total = AL.totalOf(m);
  const meta = [formatOf(m), m.seasonYear || (m.startDate && m.startDate.year) || ''].filter(Boolean).join(' · ');
  const pct = e && total ? Math.min(100, (e.progress / total) * 100) : 0;
  return `<div class="card" data-anime="${m.id}">
    <div class="card-img" style="${cssUrl(coverOf(m))}">${sc}
      ${e ? `<span class="card-status st-${e.status}" title="${esc(statusOf(e.status))}"></span>` : ''}
      ${e && pct ? `<div class="card-progress"><div style="width:${pct}%"></div></div>` : ''}
      <button class="card-add" data-quick="${m.id}" title="${e ? 'Changer le statut' : 'Ajouter à ma liste'}">${e ? ICON.edit : ICON.plus}</button>
    </div>
    <div class="card-title">${esc(titleOf(m))}</div>
    <div class="card-meta">${esc(meta)}</div>
  </div>`;
}
// fiches vues récemment : pour ajouter sans recharger
const mediaCache = new Map();
const remember = list => { for (const m of list || []) if (m && m.id) mediaCache.set(m.id, m); return list; };

/* ===================================== Menus ===================================== */
function openMenu(x, y, html, onPick) {
  const m = $('#menu');
  m.innerHTML = html;
  m.classList.remove('hidden');
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  m.onclick = ev => {
    const b = ev.target.closest('[data-pick]');
    if (!b) return;
    closeMenu();
    onPick(b.dataset.pick);
  };
}
function closeMenu() { $('#menu').classList.add('hidden'); }

function statusMenu(id, x, y) {
  const e = S.entries.get(id);
  const html = AL.STATUSES.map(s => `<button data-pick="${s}"><span class="dot st-${s}"></span>${esc(statusOf(s))}${e && e.status === s ? ' ✓' : ''}</button>`).join('')
    + `<hr><button data-pick="edit">${ICON.edit} Tout modifier…</button>${e ? `<button data-pick="remove" style="color:var(--bad)">Retirer de ma liste</button>` : ''}`;
  openMenu(x, y, html, async pick => {
    if (pick === 'edit') return openEditor(id);
    if (pick === 'remove') return removeEntry(id);
    await saveEntry(id, { status: pick });
  });
}

/* ================================== Modifications ================================== */
async function saveEntry(id, patch, quiet) {
  const list = S.lists.MANGA.has(id) ? S.lists.MANGA : S.lists.ANIME.has(id) ? S.lists.ANIME : S.entries;
  const media = mediaCache.get(id) || null;
  if (!list.has(id) && !media) { toast('Fiche introuvable, ouvre-la puis réessaie.'); return null; }
  const r = await api.saveEntry(id, patch, media);
  if (!r) return null;
  const before = list.get(id);
  list.set(id, r.entry);
  if (r.activity) { if (S.activity[0] && S.activity[0].id === id && r.activity.from && S.activity[0].from) S.activity.shift(); S.activity.unshift(r.activity); }
  if (!quiet) {
    if (!before) toast(`Ajouté à ta liste : ${statusOf(r.entry.status)}`);
    else if (before.status !== r.entry.status) toast(statusOf(r.entry.status));
    if (r.entry.status === 'COMPLETED' && before && before.status !== 'COMPLETED') toast(`Terminé ! Pense à le noter ${'★'}`);
  }
  refreshAfterChange(id);
  return r.entry;
}
async function removeEntry(id) {
  const e = S.entries.get(id);
  if (!e) return;
  if (!confirm(`Retirer « ${titleOf(e.media)} » de ta liste ? Sa note et ta progression seront effacées.`)) return;
  await api.removeEntry(id);
  S.entries.delete(id);
  toast('Retiré de ta liste');
  refreshAfterChange(id);
}
function refreshAfterChange(id) {
  if (S.view === 'anime' && S.params.id === id) renderMine();
  else if (S.view === 'search') document.querySelectorAll(`.card[data-anime="${id}"]`).forEach(el => { const m = mediaCache.get(id); if (m) el.outerHTML = card(m); });
  else if (S.view === 'releases' && onManga()) drawMangaReleases();
  else if (S.view === 'releases') { if (S.releases.mine) drawReleases(); else document.querySelectorAll(`.release[data-anime="${id}"]`).forEach(el => { const m = mediaCache.get(id); if (m) el.outerHTML = releaseCard(m); }); }
  else rerenderIfLocal();
}
const plusOne = id => {
  const e = S.entries.get(id);
  if (!e) return;
  const total = AL.totalOf(e.media);
  if (total && e.progress >= total) return toast(W().all);
  return saveEntry(id, { progress: (e.progress || 0) + 1 }, true);
};

/* ----------------------------------- Éditeur ----------------------------------- */
function scoreInput(value, name = 'score') {
  const sys = S.settings.scoreSystem;
  if (sys === '100') return `<input class="input" type="number" min="0" max="100" step="1" name="${name}" value="${value || ''}" placeholder="—">`;
  const steps = AL.scoreSteps(sys);
  return `<select class="select" name="${name}"><option value="0">Pas de note</option>${steps.slice().reverse().map(s => `<option value="${s}" ${s === value ? 'selected' : ''}>${esc(AL.formatScore(s, sys))}${sys === '10' ? ' / 10' : ''}</option>`).join('')}</select>`;
}
function openEditor(id) {
  const e = S.entries.get(id);
  const m = e ? e.media : (mediaCache.get(id) ? { ...AL_slim(mediaCache.get(id)) } : null);
  if (!m) return;
  const total = AL.totalOf(m);
  const lists = S.settings.customLists || [];
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal-back"><form class="modal" autocomplete="off">
    <div class="modal-head" style="${cssUrl(m.banner)}"><div class="poster" style="${cssUrl(m.cover)}"></div><div><h2>${esc(titleOf(m))}</h2><div class="muted">${esc([formatOf(m), total ? `${total} ${W().units}` : ''].filter(Boolean).join(' · '))}</div></div></div>
    <div class="modal-body">
      <div class="field"><label>Statut</label><select class="select" name="status">${AL.STATUSES.map(s => `<option value="${s}" ${(e ? e.status : 'PLANNING') === s ? 'selected' : ''}>${esc(statusOf(s))}</option>`).join('')}</select></div>
      <div class="field"><label>Note</label>${scoreInput(e ? e.score : 0)}</div>
      <div class="field"><label>${onManga() ? 'Chapitres lus' : 'Épisodes vus'}${total ? ` (sur ${total})` : ''}</label><input class="input" type="number" min="0" ${total ? `max="${total}"` : ''} name="progress" value="${e ? e.progress : 0}"></div>
      ${onManga() ? `<div class="field"><label>Tomes lus${m.volumes ? ` (sur ${m.volumes})` : ''}</label><input class="input" type="number" min="0" ${m.volumes ? `max="${m.volumes}"` : ''} name="volumes" value="${(e && e.volumes) || 0}"></div>` : ''}
      <div class="field"><label>Commencé le</label><input class="input" type="date" name="startedAt" value="${esc((e && e.startedAt) || '')}"></div>
      <div class="field"><label>Terminé le</label><input class="input" type="date" name="completedAt" value="${esc((e && e.completedAt) || '')}"></div>
      <div class="field"><label>${W().again}</label><input class="input" type="number" min="0" name="repeat" value="${e ? e.repeat || 0 : 0}"></div>
      <div class="field wide"><span class="lbl">Listes</span><div>
        <label class="check"><input type="checkbox" name="favourite" ${e && e.favourite ? 'checked' : ''}> ❤ Favori</label>
        ${lists.map(l => `<label class="check"><input type="checkbox" name="list" value="${esc(l)}" ${e && (e.lists || []).includes(l) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}
        <a data-newlist class="small">+ Nouvelle liste</a>
      </div></div>
      <div class="field wide"><label>Notes perso (restent sur ton PC)</label><textarea class="input" name="notes" maxlength="2000" placeholder="Ce que tu en as pensé…">${esc((e && e.notes) || '')}</textarea></div>
    </div>
    <div class="modal-foot">${e ? '<button type="button" class="btn ghost danger" data-del>Retirer</button>' : ''}<span class="grow"></span><button type="button" class="btn ghost" data-close>Annuler</button><button class="btn primary">Enregistrer</button></div>
  </form></div>`;
  const form = $('form', root);
  const close = () => { root.innerHTML = ''; };
  $('.modal-back', root).addEventListener('mousedown', ev => { if (ev.target.classList.contains('modal-back')) close(); });
  $('[data-close]', root).onclick = close;
  if (e) $('[data-del]', root).onclick = async () => { close(); await removeEntry(id); };
  $('[data-newlist]', root).onclick = async () => {
    const name = prompt('Nom de la nouvelle liste (ex. « Coups de cœur 2026 ») :');
    if (!name || !name.trim()) return;
    S.settings = await api.setSettings({ customLists: [...lists, name.trim()] });
    const keep = new FormData(form);
    openEditor(id);
    // on garde ce qui avait déjà été saisi
    const f2 = $('#modalRoot form');
    for (const [k, v] of keep.entries()) if (k !== 'list' && k !== 'favourite' && f2.elements[k]) f2.elements[k].value = v;
    const box = [...f2.querySelectorAll('input[name="list"]')].find(x => x.value === name.trim());
    if (box) box.checked = true;
  };
  form.onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(form);
    const patch = {
      status: f.get('status'),
      score: +f.get('score') || 0,
      progress: +f.get('progress') || 0,
      ...(onManga() ? { volumes: +f.get('volumes') || 0 } : null),
      startedAt: f.get('startedAt') || null,
      completedAt: f.get('completedAt') || null,
      repeat: +f.get('repeat') || 0,
      favourite: !!f.get('favourite'),
      lists: f.getAll('list'),
      notes: f.get('notes') || '',
    };
    close();
    await saveEntry(id, patch);
  };
}
// version légère d'une fiche AniList côté page (comme src/anilist.js slim)
function AL_slim(m) {
  const t = m.title || {};
  return {
    ...(m.type === 'MANGA' ? { type: 'MANGA', chapters: m.chapters || null, volumes: m.volumes || null, country: m.countryOfOrigin || '' } : null),
    title: t.userPreferred || t.romaji || '', romaji: t.romaji || '', english: t.english || '', native: t.native || '',
    cover: coverOf(m), banner: m.bannerImage || '', format: m.format || '', episodes: m.episodes || null, genres: m.genres || [],
  };
}

/* ===================================== Découvrir ===================================== */
async function renderHome() {
  const cur = [...S.entries.values()].filter(e => e.status === 'CURRENT' || e.status === 'REPEATING').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 6);
  const contHtml = cur.length ? `<div class="section-title">${W().now}<a class="more" data-go="list" data-tab="CURRENT">Tout voir</a></div><div class="continue">${cur.map(contCard).join('')}</div>` : '';
  view().innerHTML = `<div class="page">${contHtml}<div id="homeRows">${loading()}</div></div>`;
  const kind = S.kind;
  try {
    if (!S.homeData[kind] || Date.now() - S.homeData[kind].at > 10 * 60 * 1000) {
      const r = await api.home(kind);
      if (!r.ok) throw new Error(r.error);
      S.homeData[kind] = { ...r.data, at: Date.now() };
    }
    const d = S.homeData[kind];
    remember(d.trending); remember(d.season_); remember(d.popular); remember(d.top);
    if (S.view !== 'home' || S.kind !== kind) return;
    const row = (title, items, filters) => `<div class="section-title">${esc(title)}<a class="more" data-browse='${esc(JSON.stringify(filters))}'>Voir plus</a></div><div class="row-scroll">${items.map(card).join('')}</div>`;
    $('#homeRows').innerHTML = [
      row('Tendances du moment', d.trending, { sort: 'trending' }),
      kind === 'MANGA' ? row(W().season, d.season_, { year: new Date().getFullYear(), sort: 'popular' })
        : row(`Cette saison · ${SEASON[d.season]} ${d.year}`, d.season_, { season: d.season, year: d.year, sort: 'popular' }),
      row('Les plus populaires', d.popular, { sort: 'popular' }),
      d.top.length ? row('Les mieux notés sur AniRate', d.top, { sort: 'score' }) : '',
    ].join('') + `<p class="dim small" style="margin-top:30px">Notes moyennes : uniquement les votes des utilisateurs d'AniRate. Fiches et affiches : AniList (API publique).</p>`;
  } catch (e) {
    const box = $('#homeRows');
    if (box && S.kind === kind) { box.innerHTML = errorBox(e.message, true); $('[data-retry]', box).onclick = () => { S.homeData = {}; renderHome(); }; }
  }
}
// Total affiché à côté de la progression : pour un manga encore publié, le dernier chapitre sorti
const latestOf = id => { const i = S.mangaInfo[id]; return (i && i.latest) || null; };
const outOf = e => AL.totalOf(e.media) || (AL.kindOf(e) === 'MANGA' ? latestOf(e.id) : null);
function contCard(e) {
  const m = e.media || {};
  const total = outOf(e);
  const pct = total ? Math.min(100, (e.progress / total) * 100) : 0;
  return `<div class="cont"><div class="cont-img" data-anime="${e.id}" style="${cssUrl(m.cover)}"></div>
    <div class="cont-body"><div class="cont-title" data-anime="${e.id}">${esc(titleOf(m))}</div>
      <div class="cont-bar"><div style="width:${pct}%"></div></div>
      <div class="muted small">${onManga() ? 'Chapitre' : 'Épisode'} ${e.progress}${total ? ` / ${total}` : ''}${e.score ? ` · ${esc(score(e.score))}${scoreUnit()}` : ''}</div></div>
    <button class="plus" data-plus="${e.id}" title="${esc(W().next)}">+1</button></div>`;
}

/* ===================================== Parcourir ===================================== */
const YEARS = (() => { const y = new Date().getFullYear() + 1; return Array.from({ length: y - 1939 }, (_, i) => y - i); })();
async function renderBrowse() {
  const f = S.browse;
  if (!S.genres) { const r = await api.genres(); S.genres = r.ok ? r.data : Object.keys(GENRE); }
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
  view().innerHTML = `<div class="page">
    <h1 class="page-title">Parcourir</h1><p class="page-sub">${W().browse}</p>
    <form class="filters" id="filters">
      <div class="field" style="flex:1;min-width:220px"><label>Recherche</label><input class="input" name="q" value="${esc(f.q)}" placeholder="Titre (romaji, anglais ou japonais)"></div>
      <div class="field"><label>Genre</label><select class="select" name="genre">${opt('', 'Tous', f.genre)}${S.genres.map(g => opt(g, genreFr(g), f.genre)).join('')}</select></div>
      <div class="field"><label>Année</label><select class="select" name="year">${opt('', 'Toutes', f.year)}${YEARS.map(y => opt(y, y, f.year)).join('')}</select></div>
      ${onManga() ? `<div class="field"><label>Pays</label><select class="select" name="country">${opt('', 'Tous', f.country)}${Object.entries(COUNTRY).map(([k, v]) => opt(k, v, f.country)).join('')}</select></div>` : `<div class="field"><label>Saison</label><select class="select" name="season">${opt('', 'Toutes', f.season)}${Object.entries(SEASON).map(([k, v]) => opt(k, v, f.season)).join('')}</select></div>`}
      <div class="field"><label>Format</label><select class="select" name="format">${opt('', 'Tous', f.format)}${formatsFor(S.kind).map(([k, v]) => opt(k, v, f.format)).join('')}</select></div>
      <div class="field"><label>${W().emission}</label><select class="select" name="status">${opt('', 'Toutes', f.status)}${Object.entries(MSTATUS).filter(([k]) => onManga() || k !== 'HIATUS').map(([k]) => opt(k, mstatus(k), f.status)).join('')}</select></div>
      <div class="field"><label>Trier par</label><select class="select" name="sort">${opt('', 'Pertinence', f.sort)}${opt('popular', 'Popularité', f.sort)}${opt('score', 'Note AniRate', f.sort)}${opt('trending', 'Tendance', f.sort)}${opt('recent', 'Plus récents', f.sort)}${opt('title', 'Titre', f.sort)}</select></div>
    </form>
    <div id="results">${loading()}</div>
  </div>`;
  const form = $('#filters');
  let t = null;
  const apply = () => { const d = new FormData(form); for (const k of Object.keys(S.browse)) S.browse[k] = d.get(k) || ''; $('#searchInput').value = S.browse.q; loadResults(1); };
  form.addEventListener('change', apply);
  form.addEventListener('input', ev => { if (ev.target.name === 'q') { clearTimeout(t); t = setTimeout(apply, 450); } });
  form.addEventListener('submit', ev => { ev.preventDefault(); apply(); });
  loadResults(1);
}
let browseToken = 0;
async function loadResults(page) {
  const tok = ++browseToken;
  const box = $('#results');
  if (!box) return;
  if (page === 1) box.innerHTML = loading();
  const r = await api.browse({ ...S.browse, kind: S.kind }, page);
  if (tok !== browseToken || !$('#results')) return;
  if (!r.ok) { box.innerHTML = errorBox(r.error, true); $('[data-retry]', box).onclick = () => loadResults(page); return; }
  remember(r.data.items);
  if (page === 1 && !r.data.items.length) { box.innerHTML = '<div class="empty"><h2>Aucun résultat</h2>Essaie un autre titre ou enlève un filtre.</div>'; return; }
  let grid = $('.grid', box);
  if (page === 1) { box.innerHTML = '<div class="grid"></div><div id="moreBox" style="text-align:center;margin-top:26px"></div>'; grid = $('.grid', box); }
  grid.insertAdjacentHTML('beforeend', r.data.items.map(card).join(''));
  $('#moreBox').innerHTML = r.data.hasNext ? '<button class="btn" id="moreBtn">Plus de résultats</button>' : '';
  if (r.data.hasNext) $('#moreBtn').onclick = ev => { ev.target.disabled = true; loadResults(page + 1); };
}

/* ===================================== Sorties ===================================== */
// Une saison par onglet, puis « Plus tard » : ce qui est annoncé sans date ou pour plus loin
const releaseData = new Map(); // onglet -> { items, page, hasNext, at }
const releaseTabs = () => [...S.seasons.map(s => ({ ...s, label: `${SEASON[s.season]} ${s.year}` })), { label: 'Plus tard' }];
let releaseToken = 0;

function renderReleases() {
  const f = S.releases;
  view().innerHTML = `<div class="page">
    <h1 class="page-title">Prochaines sorties</h1><p class="page-sub">Les animés qui arrivent, saison par saison.</p>
    <div class="release-tabs">${releaseTabs().map((t, i) => `<button class="${i === f.tab ? 'on' : ''}" data-rtab="${i}">${esc(t.label)}</button>`).join('')}</div>
    <div class="release-tools">
      <div class="seg">${[['popular', 'Par format'], ['date', 'Par date']].map(([k, l]) => `<button class="${f.sort === k ? 'on' : ''}" data-rsort="${k}">${l}</button>`).join('')}</div>
      <label class="check"><input type="checkbox" id="releaseMine" ${f.mine ? 'checked' : ''}> Seulement ma liste</label>
    </div>
    <div id="releaseBox">${loading()}</div>
  </div>`;
  view().querySelectorAll('[data-rtab]').forEach(b => b.onclick = () => { f.tab = +b.dataset.rtab; renderReleases(); });
  const on = $('.release-tabs .on');
  on.parentElement.scrollLeft = on.offsetLeft - on.parentElement.offsetLeft - 14;
  view().querySelectorAll('[data-rsort]').forEach(b => b.onclick = () => {
    f.sort = b.dataset.rsort;
    view().querySelectorAll('[data-rsort]').forEach(x => x.classList.toggle('on', x === b));
    drawReleases();
  });
  $('#releaseMine').onchange = ev => { f.mine = ev.target.checked; drawReleases(); };
  loadReleases();
}

// Une saison se charge en entier ; « Plus tard » par paquets, avec un bouton
async function loadReleases(more = false) {
  const tok = ++releaseToken;
  const tab = S.releases.tab;
  const later = tab === S.seasons.length;
  let d = releaseData.get(tab);
  if (!d || Date.now() - d.at > 30 * 60 * 1000) { d = { items: [], page: 0, hasNext: true, at: Date.now() }; releaseData.set(tab, d); }
  if (d.page) drawReleases();
  const goal = later ? (more || !d.page ? d.items.length + 30 : 0) : Infinity;
  while (d.hasNext && d.items.length < goal) {
    const r = await api.releases(later ? null : S.seasons[tab], d.page + 1);
    if (tok !== releaseToken || S.view !== 'releases') return;
    if (!r.ok) {
      drawReleases();
      const box = $('#releaseBox');
      box.insertAdjacentHTML('beforeend', errorBox(r.error, true));
      $('[data-retry]', box).onclick = () => { box.innerHTML = loading(); loadReleases(true); };
      return;
    }
    const seen = new Set(d.items.map(m => m.id));
    d.items.push(...remember(r.data.items).filter(m => !seen.has(m.id)));
    d.page++;
    d.hasNext = r.data.hasNext;
    drawReleases();
  }
}

const dateKey = d => (d && d.year ? d.year * 10000 + (d.month || 99) * 100 + (d.day || 99) : Infinity);
function releaseGroups(items) {
  const groups = new Map();
  const put = (k, m) => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); };
  if (S.releases.sort === 'date') {
    const sorted = [...items].sort((a, b) => { const x = dateKey(a.startDate), y = dateKey(b.startDate); return x === y ? 0 : x - y; });
    for (const m of sorted) {
      const d = m.startDate || {};
      const t = !d.year ? 'Date inconnue' : !d.month ? `${d.year}, mois inconnu` : fmtDate({ year: d.year, month: d.month });
      put(t[0].toUpperCase() + t.slice(1), m);
    }
    return [...groups];
  }
  const label = { TV: 'Séries TV', TV_SHORT: 'Formats courts', MOVIE: 'Films', ONA: 'ONA (sortie en ligne)', OVA: 'OVA', SPECIAL: 'Épisodes spéciaux', MUSIC: 'Clips' };
  for (const k of [...Object.keys(label), '']) for (const m of items) if ((label[m.format] ? m.format : '') === k) put(label[k] || 'Format inconnu', m);
  return [...groups];
}
function drawReleases() {
  const box = $('#releaseBox');
  const d = releaseData.get(S.releases.tab);
  if (!box || !d) return;
  const later = S.releases.tab === S.seasons.length;
  const items = S.releases.mine ? d.items.filter(m => S.entries.has(m.id)) : d.items;
  const busy = d.hasNext && !later;
  const top = view().scrollTop;
  box.innerHTML = releaseGroups(items).map(([t, list]) => `<div class="section-title">${esc(t)}<span class="dim small">${list.length}</span></div><div class="release-grid">${list.map(releaseCard).join('')}</div>`).join('')
    + (!items.length && !busy ? `<div class="empty"><h2>Rien ici</h2>${S.releases.mine ? 'Aucun animé de ta liste parmi ces sorties.' : 'Aucune sortie annoncée pour le moment.'}</div>` : '')
    + (busy ? loading() : '')
    + (d.hasNext && later ? '<div style="text-align:center;margin-top:26px"><button class="btn" id="releaseMore">Plus de sorties</button></div>' : '');
  view().scrollTop = top;
  const b = $('#releaseMore');
  if (b) b.onclick = () => { b.disabled = true; loadReleases(true); };
}

// « Épisode 1 dans 11 j » quand l'heure est connue, sinon le nombre de jours avant la date annoncée
function countdown(m) {
  const n = m.nextAiringEpisode;
  if (n) {
    const min = Math.max(0, Math.round((n.airingAt * 1000 - Date.now()) / 60000));
    return `Ép. ${n.episode} ${min >= 2880 ? `dans ${Math.floor(min / 1440)} j` : min >= 60 ? `dans ${Math.floor(min / 60)} h` : min ? `dans ${min} min` : 'maintenant'}`;
  }
  if (m.status !== 'NOT_YET_RELEASED') return m.type === 'MANGA' ? 'Vient de commencer' : MSTATUS[m.status] || '';
  const d = m.startDate;
  if (!d || !d.day) return '';
  const now = new Date();
  const days = Math.round((Date.UTC(d.year, d.month - 1, d.day) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  return days > 1 ? `Dans ${days} j` : days === 1 ? 'Demain' : days === 0 ? "Aujourd'hui" : '';
}
function releaseCard(m) {
  const e = S.entries.get(m.id);
  const studio = m.type === 'MANGA' ? authorOf(m) : m.studios && m.studios.nodes && m.studios.nodes[0] && m.studios.nodes[0].name;
  const count = countdown(m);
  return `<div class="release" data-anime="${m.id}">
    <div class="release-img" style="${cssUrl(coverOf(m))}"></div>
    <div class="release-body">
      <div class="mini-title">${esc(titleOf(m))}</div>
      <div class="release-date">${esc(fmtDate(m.startDate) || 'Date inconnue')}</div>
      ${count ? `<div class="release-count">${esc(count)}</div>` : ''}
      <div class="mini-sub">${esc([studio, formatOf(m), m.episodes > 1 ? `${m.episodes} épisodes` : ''].filter(Boolean).join(' · '))}</div>
      <div class="mini-sub release-genres">${esc((m.genres || []).slice(0, 3).map(genreFr).join(', '))}</div>
      <button class="btn small" data-quick="${m.id}">${e ? `<span class="dot st-${e.status}"></span>${esc(statusOf(e.status))}` : `${ICON.plus} Ajouter`}</button>
    </div>
  </div>`;
}

/* ================================= Sorties des mangas ================================= */
// Mes chapitres (MangaUpdates), tomes français annoncés (BnF), nouvelles séries (AniList)
const MANGA_TABS = [['mine', 'Mes chapitres'], ['volumes', 'Tomes français'], ['new', 'Nouvelles séries']];
let mangaPending = 0; // mangas encore en cours de recherche
let newManga = null; // { items, page, hasNext, at }
const dayFr = (iso, year = !iso.startsWith(String(new Date().getFullYear()))) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : null) });
const isFollowed = e => ['CURRENT', 'REPEATING', 'PAUSED'].includes(e.status) || e.favourite; // comme src/mangas.js
const plural = (n, word) => `${fmtNum(n)} ${word}${n > 1 ? 's' : ''}`;

async function loadMangaInfo(ids, force) {
  if (!ids.length) return;
  Object.assign(S.mangaInfo, await api.mangaInfo(ids, force));
  if (S.view === 'anime' && onManga()) { drawMangaNews(); renderMine(); }
}
function onMangaInfo(map, left) {
  Object.assign(S.mangaInfo, map);
  mangaPending = left || 0;
  if (!onManga()) return;
  if (S.view === 'anime' && currentMedia && map[currentMedia.id]) { drawMangaNews(); renderMine(); }
  else if (S.view === 'releases') { clearTimeout(onMangaInfo.timer); onMangaInfo.timer = setTimeout(drawMangaReleases, 250); }
}

function renderMangaReleases() {
  view().innerHTML = `<div class="page">
    <h1 class="page-title">Prochaines sorties</h1><p class="page-sub">Les chapitres et les tomes des mangas que tu lis, et les séries qui arrivent.</p>
    <div class="release-tabs">${MANGA_TABS.map(([k, l]) => `<button class="${S.mangaTab === k ? 'on' : ''}" data-mtab="${k}">${l}</button>`).join('')}</div>
    <div id="releaseBox"></div>
  </div>`;
  view().querySelectorAll('[data-mtab]').forEach(b => b.onclick = () => { S.mangaTab = b.dataset.mtab; renderMangaReleases(); });
  drawMangaReleases();
  if (S.mangaTab === 'new') loadNewManga();
  else loadMangaInfo([...S.entries.values()].filter(isFollowed).map(e => e.id)).then(() => S.view === 'releases' && onManga() && drawMangaReleases());
}
function drawMangaReleases() {
  const box = $('#releaseBox');
  if (!box || S.view !== 'releases' || !onManga()) return;
  const top = view().scrollTop;
  box.innerHTML = { mine: chaptersHtml, volumes: volumesHtml, new: newMangaHtml }[S.mangaTab]();
  view().scrollTop = top;
  const more = $('#releaseMore');
  if (more) more.onclick = () => { more.disabled = true; loadNewManga(true); };
}
const searching = () => (mangaPending ? `<p class="dim small">Recherche en cours, encore ${plural(mangaPending, 'manga')}…</p>` : '');
const noFollowed = () => `<div class="empty"><h2>Rien à suivre pour l'instant</h2>Passe un manga « En cours » : ses chapitres et ses tomes français s'afficheront ici.<br><br><button class="btn primary" data-go="search">Trouver un manga</button></div>`;
const section = (title, cards) => (cards.length ? `<div class="section-title">${esc(title)}<span class="dim small">${cards.length}</span></div><div class="release-grid">${cards.join('')}</div>` : '');

const unread = e => Math.max(0, (AL.totalOf(e.media) || latestOf(e.id) || 0) - (e.progress || 0));
// « Sort chaque semaine · prochain vers le 28 décembre (estimation) »
function rhythmText(r) {
  if (!r) return '';
  if (r.quiet) return 'Pas de nouveau chapitre depuis longtemps';
  return `Sort ${r.label}${r.next ? ` · prochain vers le ${dayFr(r.next, false)} (estimation)` : ''}`;
}
function chapterCard(e) {
  const i = S.mangaInfo[e.id] || {};
  const n = unread(e);
  const last = AL.totalOf(e.media) || i.latest;
  return `<div class="release" data-anime="${e.id}">
    <div class="release-img" style="${cssUrl(e.media && e.media.cover)}"></div>
    <div class="release-body">
      <div class="mini-title">${esc(titleOf(asMedia(e)))}</div>
      <div class="release-date">${last ? `${AL.totalOf(e.media) ? 'Fini au chapitre' : 'Chapitre'} ${last}${i.latestAt && !AL.totalOf(e.media) ? `, sorti le ${esc(dayFr(i.latestAt))}` : ''}` : S.mangaInfo[e.id] ? 'Dernier chapitre inconnu' : 'Recherche…'}</div>
      ${last ? `<div class="release-count">${n ? `${plural(n, 'chapitre')} à lire` : 'À jour'}</div>` : ''}
      <div class="mini-sub">${esc(e.media && e.media.status === 'RELEASING' ? rhythmText(i.rhythm) : '')}</div>
      <div class="release-foot"><span class="muted small">Lu : ${e.progress || 0}</span>${n || !last ? `<button class="btn small" data-plus="${e.id}" title="${esc(W().next)}">${ICON.plus} 1 chapitre</button>` : ''}</div>
    </div>
  </div>`;
}
function chaptersHtml() {
  const list = [...S.entries.values()].filter(isFollowed).filter(e => e.status !== 'COMPLETED');
  if (!list.length) return noFollowed();
  const at = e => (S.mangaInfo[e.id] && S.mangaInfo[e.id].latestAt) || '';
  list.sort((a, b) => at(b).localeCompare(at(a)) || titleOf(a.media).localeCompare(titleOf(b.media), 'fr'));
  const active = list.filter(e => e.status !== 'PAUSED');
  return searching()
    + section('À lire', active.filter(e => unread(e)).map(chapterCard))
    + section('À jour', active.filter(e => !unread(e)).map(chapterCard))
    + section('En pause', list.filter(e => e.status === 'PAUSED').map(chapterCard))
    + '<p class="dim small" style="margin-top:26px">Dates de première sortie relevées par MangaUpdates, le plus souvent en anglais. Le prochain chapitre est une estimation d\'après le rythme habituel, affichée seulement quand il est régulier.</p>';
}

const volumeLabel = v => `Tome ${v.num}${v.special ? ' (édition spéciale)' : ''}`;
function daysTo(iso) {
  const n = new Date();
  const d = Math.round((Date.parse(iso + 'T00:00Z') - Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())) / 86400000);
  return d > 1 ? `Dans ${d} j` : d === 1 ? 'Demain' : d === 0 ? "Aujourd'hui" : '';
}
function volumesHtml() {
  const list = [...S.entries.values()].filter(isFollowed);
  if (!list.length) return noFollowed();
  const coming = [], out = [];
  for (const e of list) {
    const i = S.mangaInfo[e.id];
    if (!i) continue;
    for (const v of i.coming) coming.push([e, v]);
    if (i.out) out.push([e, i.out]);
  }
  coming.sort((a, b) => a[1].date.localeCompare(b[1].date));
  out.sort((a, b) => b[1].date.localeCompare(a[1].date));
  const cardOf = ([e, v]) => `<div class="release" data-anime="${e.id}">
    <div class="release-img" style="${cssUrl(e.media && e.media.cover)}"></div>
    <div class="release-body">
      <div class="mini-title">${esc(titleOf(asMedia(e)))}</div>
      <div class="release-date">${esc(volumeLabel(v))}</div>
      <div class="release-count">${esc(dayFr(v.date, true))}</div>
      <div class="mini-sub">${esc([daysTo(v.date), v.publisher].filter(Boolean).join(' · '))}</div>
      <div class="release-foot"><span class="muted small">Lu : ${plural(e.volumes || 0, 'tome')}</span><button class="btn small" data-url="${esc(v.url)}">Voir l'annonce</button></div>
    </div>
  </div>`;
  const months = new Map();
  for (const x of coming) { const k = new Date(x[1].date + 'T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); if (!months.has(k)) months.set(k, []); months.get(k).push(x); }
  return searching()
    + (coming.length ? [...months].map(([k, l]) => section(k[0].toUpperCase() + k.slice(1), l.map(cardOf))).join('') : mangaPending ? '' : '<div class="empty"><h2>Aucun tome annoncé</h2>Aucun éditeur français n\'a encore annoncé de prochain tome pour les mangas que tu suis.</div>')
    + section('Derniers tomes parus', out.map(cardOf))
    + '<p class="dim small" style="margin-top:26px">Dates annoncées par les éditeurs français sur Nouveautés Éditeurs (BnF), jusqu\'à six mois à l\'avance. Elles peuvent encore changer.</p>';
}

async function loadNewManga(more) {
  if (newManga && !more && Date.now() - newManga.at < 30 * 60 * 1000) return;
  const r = await api.newManga(more ? newManga.page + 1 : 1);
  if (!r.ok) {
    const box = $('#releaseBox');
    if (box && onManga() && S.view === 'releases' && S.mangaTab === 'new') { box.innerHTML = errorBox(r.error, true); $('[data-retry]', box).onclick = () => loadNewManga(more); }
    return;
  }
  const old = more ? newManga.items : [];
  const seen = new Set(old.map(m => m.id));
  newManga = { items: [...old, ...remember(r.data.items).filter(m => !seen.has(m.id))], page: more ? newManga.page + 1 : 1, hasNext: r.data.hasNext, at: Date.now() };
  drawMangaReleases();
}
function newMangaHtml() {
  if (!newManga) return loading();
  const by = m => dateKey(m.startDate);
  const soon = newManga.items.filter(m => m.status === 'NOT_YET_RELEASED').sort((a, b) => (by(a) === by(b) ? 0 : by(a) - by(b)));
  // une date déjà passée pour une série « pas encore sortie » : AniList attend une nouvelle date
  const now = new Date(), today = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
  const late = soon.filter(m => by(m) < today);
  return section('Bientôt', soon.filter(m => !late.includes(m)).map(releaseCard))
    + section('Annoncées, date à confirmer', late.map(releaseCard))
    + (newManga.hasNext ? '<div style="text-align:center;margin:26px 0"><button class="btn" id="releaseMore">Plus de sorties</button></div>' : '')
    + section('Commencées récemment', newManga.items.filter(m => m.status === 'RELEASING').sort((a, b) => by(b) - by(a)).map(releaseCard))
    + '<p class="dim small" style="margin-top:26px">Débuts de publication dans le pays d\'origine, d\'après AniList.</p>';
}

// Fiche d'un manga : dernier chapitre et prochain tome, en haut des infos
function drawMangaNews() {
  const box = $('#mangaNews');
  if (!box || !currentMedia || !onManga()) return;
  const i = S.mangaInfo[currentMedia.id];
  const rows = [];
  if (i && i.latest && !AL.totalOf(currentMedia)) rows.push(['Dernier chapitre', `${i.latest}${i.latestAt ? `\n${dayFr(i.latestAt, true)}` : ''}`]);
  if (i && currentMedia.status === 'RELEASING' && i.rhythm) rows.push(['Rythme', rhythmText(i.rhythm)]);
  for (const v of (i && i.coming) || []) rows.push(['Prochain tome français', `${volumeLabel(v)}\n${dayFr(v.date, true)}\n${v.publisher}`]);
  if (i && i.out) rows.push(['Dernier tome français', `${volumeLabel(i.out)}\n${dayFr(i.out.date, true)}\n${i.out.publisher}`]);
  box.innerHTML = rows.map(([k, v]) => `<div class="info"><div class="k">${esc(k)}</div><div class="v" style="white-space:pre-line">${esc(v)}</div></div>`).join('');
}
const authorOf = m => [...new Set(((m.authors && m.authors.edges) || []).filter(x => /^(story|art|original (creator|story))/i.test(x.role || '')).map(x => x.node.name.full))].slice(0, 3).join(', ');
// Où le lire légalement : en français d'abord, sinon en anglais
function readLinks(m) {
  const all = (m.externalLinks || []).filter(l => l.type === 'STREAMING' && /^https:\/\//.test(l.url || ''));
  const fr = all.filter(l => l.language === 'French');
  const list = (fr.length ? fr : all.filter(l => l.language === 'English')).slice(0, 5);
  return list.length ? `<div class="section-title">Lire en ligne${fr.length ? '' : ' (en anglais)'}</div><div class="links">${list.map(l => `<button class="btn small" data-url="${esc(l.url)}">${esc(l.site)}</button>`).join('')}</div>` : '';
}

/* ===================================== Fiche ===================================== */
let currentMedia = null;
async function renderAnime(id) {
  view().innerHTML = loading();
  const kind = S.kind;
  const r = await api.details(id, kind);
  if (S.kind !== kind || S.view !== 'anime' || S.params.id !== id) return;
  if (!r.ok) { view().innerHTML = `<div class="page">${errorBox(r.error, true)}</div>`; $('[data-retry]').onclick = () => renderAnime(id); return; }
  const m = r.data;
  currentMedia = m;
  mediaCache.set(m.id, m);
  const e = S.entries.get(m.id);
  if (e) { e.media = { ...e.media, ...AL_slim(m), format: m.format, episodes: m.episodes, genres: m.genres }; }
  if (onManga()) loadMangaInfo([m.id]);
  if (window.ednid) {
    window.ednid.presence({ details: 'Regarde une fiche', state: titleOf(m) }).catch(() => {});
  }
  const alt = [m.title.english, m.title.native].filter(x => x && x !== titleOf(m));
  const studios = ((m.allStudios && m.allStudios.edges) || []).filter(s => s.isMain).map(s => s.node.name);
  const tab = S.params.tab || 'overview';
  view().innerHTML = `
    ${m.bannerImage ? `<div class="banner" style="${cssUrl(m.bannerImage)}"></div>` : ''}
    <div class="head ${m.bannerImage ? '' : 'no-banner'}">
      <div><div class="poster" style="${cssUrl(coverOf(m))}"></div><div class="head-actions" id="headActions"></div></div>
      <div class="head-info">
        <h1 class="anime-title">${esc(titleOf(m))}</h1>
        ${alt.length ? `<div class="alt-title">${alt.map(esc).join(' · ')}</div>` : ''}
        <div class="chips">
          ${m.averageScore ? `<span class="chip" style="color:var(--accent)">${ICON.star.replace('class="i"', 'class="i" style="width:13px;height:13px;display:inline;vertical-align:-2px"')} ${m.averageScore}%</span>` : ''}
          ${m.format ? `<span class="chip">${esc(formatOf(m))}</span>` : ''}
          ${m.season && m.seasonYear ? `<span class="chip click" data-browse='${esc(JSON.stringify({ season: m.season, year: m.seasonYear }))}'>${esc(SEASON[m.season])} ${m.seasonYear}</span>` : ''}
          ${(m.genres || []).map(g => `<span class="chip click" data-browse='${esc(JSON.stringify({ genre: g, sort: 'popular' }))}'>${esc(genreFr(g))}</span>`).join('')}
        </div>
        <div class="synopsis clamp" id="synopsis">${esc(m.descriptionFr || m.description || `Pas de résumé pour cet ${W().one}.`.replace('cet manga', 'ce manga'))}</div>
        <div class="small" style="display:flex;gap:14px;margin-top:4px">${(m.descriptionFr || m.description || '').length > 420 ? '<a id="moreSyn">Lire la suite</a>' : ''}${m.descriptionFr ? '<a class="dim" id="synLang" title="Résumé traduit automatiquement de l\'anglais">Voir l\'original (anglais)</a>' : ''}</div>
        <div id="mine"></div>
      </div>
    </div>
    <div style="padding:0 var(--pad);max-width:1500px;margin:0 auto"><div class="tabs">
      ${[['overview', 'Aperçu'], ['characters', 'Personnages'], ['staff', 'Équipe'], ['stats', 'Stats']].map(([k, l]) => `<button class="tab ${tab === k ? 'active' : ''}" data-tab="${k}">${l}</button>`).join('')}
    </div></div>
    <div class="detail-body">
      <aside class="infos"><div id="mangaNews"></div>${infoList(m, studios)}</aside>
      <div id="tabBody">${tabBody(m, tab)}</div>
    </div>`;
  renderMine();
  drawMangaNews();
  const more = $('#moreSyn');
  if (more) more.onclick = () => { $('#synopsis').classList.toggle('clamp'); more.textContent = $('#synopsis').classList.contains('clamp') ? 'Lire la suite' : 'Réduire'; };
  const lang = $('#synLang');
  if (lang) lang.onclick = () => {
    const fr = lang.dataset.en !== '1';
    $('#synopsis').textContent = fr ? m.description : m.descriptionFr;
    lang.dataset.en = fr ? '1' : '';
    lang.textContent = fr ? 'Voir en français' : 'Voir l\'original (anglais)';
  };
  view().querySelectorAll('.tab').forEach(b => b.onclick = () => {
    S.params = { ...S.params, tab: b.dataset.tab };
    view().querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
    $('#tabBody').innerHTML = tabBody(m, b.dataset.tab);
    if (b.dataset.tab === 'overview') loadFriends(m.id);
  });
  if (tab === 'overview') loadFriends(m.id);
}

function renderMine() {
  const m = currentMedia;
  if (!m || !$('#mine')) return;
  const e = S.entries.get(m.id);
  const total = AL.totalOf(m) || (onManga() ? latestOf(m.id) : null);
  $('#headActions').innerHTML = `<button class="btn primary" data-quick="${m.id}">${e ? `<span class="dot st-${e.status}" style="width:9px;height:9px;border-radius:50%;background:#fff"></span>${esc(statusOf(e.status))}` : `${ICON.plus} Ajouter`}</button>
    <button class="btn square heart ${e && e.favourite ? 'on' : ''}" data-fav="${m.id}" title="${e && e.favourite ? 'Retirer des favoris' : 'Ajouter aux favoris'}">${ICON.heart}</button>`;
  if (!e) {
    $('#mine').innerHTML = `<div class="mine"><span class="muted">Pas encore dans ta liste.</span>
      <button class="btn small" data-set-status="PLANNING">${esc(statusOf('PLANNING'))}</button><button class="btn small" data-set-status="CURRENT">${W().now}</button><button class="btn small" data-set-status="COMPLETED">${W().already}</button></div>`;
    return;
  }
  const sys = S.settings.scoreSystem;
  const stars = sys === '5'
    ? `<div class="score-pick">${[1, 2, 3, 4, 5].map(i => `<span class="star ${e.score >= i * 20 ? 'on' : ''}" data-score="${i * 20}">${ICON.star}</span>`).join('')}</div>`
    : `<div class="score-pick">${scoreInput(e.score, 'quickScore')}</div>`;
  $('#mine').innerHTML = `<div class="mine">
    <div><div class="small muted">Statut</div><b class="c-${e.status}">${esc(statusOf(e.status))}</b></div><span class="sep"></span>
    <div><div class="small muted">Ma note</div>${stars}</div><span class="sep"></span>
    <div><div class="small muted">${onManga() ? 'Chapitres lus' : 'Épisodes vus'}</div><div class="stepper"><button class="btn small square" data-step="-1">−</button><b>${e.progress}${total ? ` / ${total}` : ''}</b><button class="btn small square" data-step="1">+</button></div></div>
    ${onManga() ? `<span class="sep"></span><div><div class="small muted">Tomes lus</div><div class="stepper"><button class="btn small square" data-vstep="-1">−</button><b>${e.volumes || 0}${m.volumes ? ` / ${m.volumes}` : ''}</b><button class="btn small square" data-vstep="1">+</button></div></div>` : ''}
    <span style="flex:1"></span><button class="btn small" data-edit="${m.id}">${ICON.edit} Modifier</button>
  </div>${e.notes ? `<div class="muted small" style="margin-top:8px;white-space:pre-line">📝 ${esc(e.notes)}</div>` : ''}`;
  const sel = $('#mine select[name="quickScore"]');
  const num = $('#mine input[name="quickScore"]');
  if (sel) sel.onchange = () => saveEntry(m.id, { score: +sel.value }, true);
  if (num) num.onchange = () => saveEntry(m.id, { score: +num.value || 0 }, true);
}

function infoList(m, studios) {
  const rows = [
    ['Format', formatOf(m)],
    ['Auteur', onManga() ? authorOf(m) : ''],
    ['Chapitres', m.chapters],
    ['Tomes (Japon)', m.countryOfOrigin === 'JP' ? m.volumes : ''],
    ['Tomes', m.countryOfOrigin === 'JP' ? '' : m.volumes],
    ['Épisodes', m.episodes],
    ['Durée', m.duration ? `${m.duration} min${m.episodes > 1 ? ' par épisode' : ''}` : ''],
    [W().emission, mstatus(m.status)],
    ['Prochain épisode', m.nextAiringEpisode ? `Ép. ${m.nextAiringEpisode.episode}, ${new Date(m.nextAiringEpisode.airingAt * 1000).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : ''],
    ['Début', fmtDate(m.startDate)],
    ['Fin', fmtDate(m.endDate)],
    ['Saison', m.season ? `${SEASON[m.season]} ${m.seasonYear || ''}` : ''],
    ['Note moyenne AniRate', m.averageScore ? `${m.averageScore} % (${m.scoreCount} vote${m.scoreCount > 1 ? 's' : ''})` : 'Pas encore de vote'],
    ['Dans les listes', m.popularity ? fmtNum(m.popularity) + ' utilisateur' + (m.popularity > 1 ? 's' : '') + ' AniRate' : ''],
    ['Favoris', m.favourites ? fmtNum(m.favourites) : ''],
    ['Studios', studios.join(', ')],
    ['Source', SOURCE[m.source] || m.source],
    ['Romaji', m.title.romaji],
    ['Anglais', m.title.english],
    [onManga() && m.countryOfOrigin !== 'JP' ? 'Titre original' : 'Japonais', m.title.native],
    ['Autres titres', (m.synonyms || []).slice(0, 6).join('\n')],
  ];
  return rows.filter(r => r[1]).map(([k, v]) => `<div class="info"><div class="k">${esc(k)}</div><div class="v" style="white-space:pre-line">${esc(v)}</div></div>`).join('');
}

function tabBody(m, tab) {
  if (tab === 'characters') return charsHtml(m, 99) || '<div class="empty">Pas de personnages connus.</div>';
  if (tab === 'staff') return staffHtml(m, 99) || '<div class="empty">Pas d\'équipe connue.</div>';
  if (tab === 'stats') return statsTab(m);
  // Aperçu
  const rel = ((m.relations && m.relations.edges) || []).filter(x => x.node && (onManga() || x.node.type === 'ANIME' || x.relationType === 'ADAPTATION' || x.relationType === 'SOURCE'));
  const order = ['PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY', 'SPIN_OFF', 'ALTERNATIVE', 'SOURCE', 'ADAPTATION'];
  rel.sort((a, b) => (order.indexOf(a.relationType) + 99) % 99 - (order.indexOf(b.relationType) + 99) % 99);
  const recs = ((m.recommendations && m.recommendations.nodes) || []).map(n => n.mediaRecommendation).filter(x => x && (x.type === 'MANGA') === onManga());
  remember(recs);
  const tags = (m.tags || []).filter(t => !t.isMediaSpoiler).slice(0, 12);
  const ranks = (m.rankings || []).filter(r => r.allTime || r.year).slice(0, 4);
  return `
    ${ranks.length ? `<div class="rankings" style="margin-bottom:6px">${ranks.map(r => `<span class="rank">${ICON.trophy}#${r.rank} ${r.type === 'RATED' ? 'mieux noté' : 'plus populaire'}${r.allTime ? ' de tous les temps' : ` ${r.season ? SEASON[r.season].toLowerCase() + ' ' : ''}${r.year}`}</span>`).join('')}</div>` : ''}
    <div id="friendsBox"></div>
    ${onManga() ? readLinks(m) : ''}
    ${rel.length ? `<div class="section-title">Liées</div><div class="mini-grid">${rel.map(x => {
      const n = x.node;
      return `<div class="mini click" data-anime="${n.id}" data-of="${n.type === 'MANGA' ? 'MANGA' : 'ANIME'}"><div class="mini-img" style="${cssUrl(n.coverImage && n.coverImage.large)}"></div><div class="mini-body"><div class="mini-kicker">${esc(RELATION[x.relationType] || x.relationType)}</div><div class="mini-title">${esc(titleOf(n))}</div><div class="mini-sub">${esc([formatOf(n), mstatus(n.status, n.type)].filter(Boolean).join(' · '))}</div></div></div>`;
    }).join('')}</div>` : ''}
    ${charsHtml(m, 6) ? `<div class="section-title">Personnages<a class="more" data-tabgo="characters">Tout voir</a></div>${charsHtml(m, 6)}` : ''}
    ${staffHtml(m, 4) ? `<div class="section-title">Équipe<a class="more" data-tabgo="staff">Tout voir</a></div>${staffHtml(m, 4)}` : ''}
    ${tags.length ? `<div class="section-title">Thèmes</div><div class="tags-list">${tags.map(t => `<div class="tag-row"><span>${esc(t.name)}</span><b>${t.rank}%</b></div>`).join('')}</div>` : ''}
    ${recs.length ? `<div class="section-title">Si tu as aimé, essaie aussi</div><div class="row-scroll">${recs.map(card).join('')}</div>` : ''}`;
}
function charsHtml(m, n) {
  const edges = ((m.characters && m.characters.edges) || []).slice(0, n);
  if (!edges.length) return '';
  return `<div class="mini-grid" style="grid-template-columns:repeat(auto-fill,minmax(380px,1fr))">${edges.map(c => {
    const va = (c.voiceActors || [])[0];
    return `<div class="char"><div><div class="mini-img" style="${cssUrl(c.node.image && c.node.image.large)}"></div><div class="mini-body"><div class="mini-title">${esc(c.node.name.userPreferred || c.node.name.full)}</div><div class="mini-sub">${esc(ROLE[c.role] || c.role)}</div></div></div>
      ${va ? `<div><div class="mini-img" style="${cssUrl(va.image && va.image.large)}"></div><div class="mini-body"><div class="mini-title">${esc(va.name.userPreferred || va.name.full)}</div><div class="mini-sub">Voix japonaise</div></div></div>` : '<div></div>'}</div>`;
  }).join('')}</div>`;
}
function staffHtml(m, n) {
  const edges = ((m.staff && m.staff.edges) || []).slice(0, n);
  if (!edges.length) return '';
  return `<div class="mini-grid">${edges.map(s => `<div class="mini"><div class="mini-img" style="${cssUrl(s.node.image && s.node.image.large)}"></div><div class="mini-body"><div class="mini-title">${esc(s.node.name.full)}</div><div class="mini-sub">${esc(s.role)}</div></div></div>`).join('')}</div>`;
}
function statsTab(m) {
  const st = (m.stats && m.stats.statusDistribution) || [];
  const sc = ((m.stats && m.stats.scoreDistribution) || []).slice().sort((a, b) => a.score - b.score);
  const map = { CURRENT: 'CURRENT', PLANNING: 'PLANNING', COMPLETED: 'COMPLETED', DROPPED: 'DROPPED', PAUSED: 'PAUSED', REPEATING: 'REPEATING' };
  const total = st.reduce((n, x) => n + x.amount, 0) || 1;
  const maxS = Math.max(1, ...sc.map(x => x.amount));
  if (!st.length) return `<div class="empty"><h2>Pas encore de chiffres</h2>Personne sur AniRate n'a encore ajouté ${onManga() ? 'ce manga' : 'cet animé'} à sa liste. Sois le premier à le noter !</div>`;
  return `
    <div class="section-title">Dans les listes AniRate</div>
    <div class="panel"><div class="dist">${st.map(x => `<div style="width:${(x.amount / total) * 100}%;background:${STATUS_COLOR[map[x.status]] || '#888'}" title="${esc(statusOf(map[x.status]) || x.status)}"></div>`).join('')}</div>
      <div class="legend">${st.map(x => `<span><i style="background:${STATUS_COLOR[map[x.status]] || '#888'}"></i>${esc(statusOf(map[x.status]) || x.status)} <b>${fmtNum(x.amount)}</b></span>`).join('')}</div></div>
    ${sc.length ? `<div class="section-title">Répartition des notes</div><div class="panel"><div class="bars">${sc.map(x => `<div class="bar"><div class="bar-val">${x.amount >= 1000 ? Math.round(x.amount / 100) / 10 + 'k' : x.amount}</div><div class="bar-fill" style="height:${(x.amount / maxS) * 100}%;background:hsl(${(x.score / 100) * 130} 70% 55%)"></div><div class="bar-lbl">${x.score}</div></div>`).join('')}</div></div>` : ''}
    <p class="dim small">Chiffres des utilisateurs d'AniRate (comptes Ednid) uniquement.</p>`;
}
async function loadFriends(id) {
  const box = $('#friendsBox');
  if (!box || !S.settings.cloudSync) return;
  const r = await api.friends(id, S.kind);
  if (!r || !r.ok || !r.rows.length || !$('#friendsBox')) return;
  $('#friendsBox').innerHTML = `<div class="section-title">Tes amis</div><div class="friends">${r.rows.map(f => `<div class="friend">
    <div class="av" style="${f.avatar ? cssUrl(f.avatar) : `background:hsl(${[...f.userId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0)} 45% 42%)`}">${f.avatar ? '' : esc(f.name[0].toUpperCase())}</div>
    <div style="flex:1;min-width:0"><b>${esc(f.name)}</b>${f.favourite ? ' <span style="color:var(--accent)">❤</span>' : ''}<div class="small c-${f.status}">${esc(statusOf(f.status))}${f.progress && f.status !== 'COMPLETED' ? ` · ${W().short.toLowerCase()} ${f.progress}` : ''}</div></div>
    ${f.score ? `<b style="color:var(--accent)">${esc(score(f.score))}</b>` : ''}</div>`).join('')}</div>`;
}

/* ===================================== Ma liste ===================================== */
function renderList() {
  const F = S.listFilter;
  if (S.params.tab) { F.tab = S.params.tab; S.params = {}; }
  const all = [...S.entries.values()];
  const count = t => (t === 'ALL' ? all.length : t === 'FAV' ? all.filter(e => e.favourite).length : t.startsWith('L:') ? all.filter(e => (e.lists || []).includes(t.slice(2))).length : all.filter(e => e.status === t).length);
  const side = [['ALL', 'Tout'], ...AL.STATUSES.map(s => [s, statusOf(s)]), ['FAV', '❤ Favoris']];
  const lists = S.settings.customLists || [];
  view().innerHTML = `<div class="page"><h1 class="page-title">Ma liste</h1><p class="page-sub">${all.length ? `${all.length} ${all.length > 1 ? W().many : W().one}` : `Ajoute des ${W().many} depuis Découvrir ou Parcourir.`}</p>
    <div class="list-layout">
      <div class="side">${side.map(([k, l]) => `<button class="side-btn ${F.tab === k ? 'active' : ''}" data-ltab="${k}"><span>${AL.STATUSES.includes(k) ? `<span class="dot st-${k}" style="display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:8px"></span>` : ''}${esc(l)}</span><span class="n">${count(k)}</span></button>`).join('')}
        <div class="side-sep"></div><div class="side-head">Mes listes</div>
        ${lists.map(l => `<button class="side-btn ${F.tab === 'L:' + l ? 'active' : ''}" data-ltab="L:${esc(l)}"><span>${esc(l)}</span><span class="n">${count('L:' + l)}</span></button>`).join('')}
        <button class="side-btn" data-newlist><span>+ Nouvelle liste</span></button>
      </div>
      <div>
        <div class="list-tools">
          <input class="input" id="lq" placeholder="Filtrer ma liste…" value="${esc(F.q)}">
          <select class="select" id="lsort">${[['updated', 'Dernière modification'], ['title', 'Titre'], ['score', 'Ma note'], ['progress', 'Progression'], ['year', 'Année'], ['average', 'Note moyenne']].map(([k, l]) => `<option value="${k}" ${F.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <div class="seg"><button class="${F.mode === 'table' ? 'on' : ''}" data-mode="table" title="Tableau">${ICON.rows}</button><button class="${F.mode === 'grid' ? 'on' : ''}" data-mode="grid" title="Affiches">${ICON.grid}</button></div>
          ${F.tab.startsWith('L:') ? '<button class="btn small ghost danger" data-dellist>Supprimer cette liste</button>' : ''}
        </div>
        <div id="listBody"></div>
      </div>
    </div></div>`;
  $('#lq').oninput = ev => { F.q = ev.target.value; drawListBody(); };
  $('#lsort').onchange = ev => { F.sort = ev.target.value; drawListBody(); };
  view().querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { F.mode = b.dataset.mode; renderList(); });
  view().querySelectorAll('[data-ltab]').forEach(b => b.onclick = () => { F.tab = b.dataset.ltab; renderList(); });
  $('[data-newlist]').onclick = async () => {
    const name = prompt('Nom de la nouvelle liste :');
    if (!name || !name.trim()) return;
    S.settings = await api.setSettings({ customLists: [...lists, name.trim()] });
    F.tab = 'L:' + name.trim();
    renderList();
    toast(`Liste créée : ajoute des ${W().many} avec « Modifier »`);
  };
  const del = $('[data-dellist]');
  if (del) del.onclick = async () => {
    const name = F.tab.slice(2);
    if (!confirm(`Supprimer la liste « ${name} » ? Ce qu'elle contient reste dans ta liste principale.`)) return;
    S.settings = await api.setSettings({ customLists: lists.filter(l => l !== name) });
    for (const e of [...S.lists.ANIME.values(), ...S.lists.MANGA.values()]) if ((e.lists || []).includes(name)) await saveEntry(e.id, { lists: e.lists.filter(l => l !== name) }, true);
    F.tab = 'ALL';
    renderList();
  };
  drawListBody();
}
function drawListBody() {
  const F = S.listFilter;
  const q = F.q.trim().toLowerCase();
  let rows = [...S.entries.values()].filter(e => {
    if (F.tab === 'FAV' && !e.favourite) return false;
    if (F.tab.startsWith('L:') && !(e.lists || []).includes(F.tab.slice(2))) return false;
    if (AL.STATUSES.includes(F.tab) && e.status !== F.tab) return false;
    if (q) { const m = e.media || {}; return [m.title, m.french, m.romaji, m.english, m.native, m.author, e.notes].some(x => x && String(x).toLowerCase().includes(q)); }
    return true;
  });
  const by = {
    updated: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
    title: (a, b) => titleOf(a.media).localeCompare(titleOf(b.media), 'fr'),
    score: (a, b) => (b.score || 0) - (a.score || 0) || titleOf(a.media).localeCompare(titleOf(b.media), 'fr'),
    progress: (a, b) => (b.progress || 0) - (a.progress || 0),
    year: (a, b) => ((b.media && b.media.year) || 0) - ((a.media && a.media.year) || 0),
    average: (a, b) => ((b.media && b.media.averageScore) || 0) - ((a.media && a.media.averageScore) || 0),
  };
  rows.sort(by[F.sort] || by.updated);
  const box = $('#listBody');
  if (!rows.length) { box.innerHTML = `<div class="empty"><h2>Rien ici</h2>${q ? `Aucun ${W().one} ne correspond.` : `Ajoute des ${W().many} depuis <a data-go="home">Découvrir</a> ou <a data-go="search">Parcourir</a>.`}</div>`; return; }
  if (F.mode === 'grid') {
    box.innerHTML = `<div class="grid">${rows.map(e => card(asMedia(e))).join('')}</div>`;
    return;
  }
  // « Tout » : regroupé par statut, comme une étagère
  const groups = F.tab === 'ALL' ? AL.STATUSES.map(s => [s, rows.filter(e => e.status === s)]).filter(g => g[1].length) : [[null, rows]];
  box.innerHTML = groups.map(([s, list]) => `<div class="lgroup">${s ? `<h3><span class="dot st-${s}" style="width:10px;height:10px;border-radius:50%;display:inline-block"></span>${esc(statusOf(s))} <span class="dim small">${list.length}</span></h3>` : ''}
    <div class="ltable"><div class="lrow lhead"><span></span><span>Titre</span><span>Note</span><span>Progression</span><span>Format</span><span></span></div>
    ${list.map(lrow).join('')}</div></div>`).join('');
}
const asMedia = e => ({ id: e.id, type: AL.kindOf(e), chapters: e.media && e.media.chapters, volumes: e.media && e.media.volumes, countryOfOrigin: e.media && e.media.country, genres: e.media && e.media.genres, title: { french: e.media && e.media.french, romaji: e.media && e.media.romaji, english: e.media && e.media.english, native: e.media && e.media.native, userPreferred: e.media && e.media.title }, coverImage: { large: e.media && e.media.cover }, format: e.media && e.media.format, seasonYear: e.media && e.media.year, episodes: e.media && e.media.episodes, averageScore: e.media && e.media.averageScore });
function lrow(e) {
  const m = e.media || {};
  const total = outOf(e);
  const vol = AL.kindOf(e) === 'MANGA' && e.volumes ? `${e.volumes} tome${e.volumes > 1 ? 's' : ''}` : '';
  return `<div class="lrow">
    <div class="lrow-img" data-anime="${e.id}" style="${cssUrl(m.cover)}"></div>
    <div class="lrow-title" data-anime="${e.id}">${esc(titleOf(m))}${e.favourite ? ' <span style="color:var(--accent)">❤</span>' : ''}<div class="sub">${esc([...(m.genres || []).slice(0, 3).map(genreFr), e.lists && e.lists.length ? '· ' + e.lists.join(', ') : ''].join(' '))}</div></div>
    <div class="score" data-edit="${e.id}" title="Modifier la note">${e.score ? esc(score(e.score)) : '<span class="dim">—</span>'}</div>
    <div class="prog"><span>${e.progress}${total ? ` / ${total}` : ''}${vol ? `<small class="dim">${vol}</small>` : ''}</span>${!total || e.progress < total ? `<button class="plus" data-plus="${e.id}" title="+1 ${W().unit}">+</button>` : ''}</div>
    <div class="dim small">${esc([formatOf(m), m.year || ''].filter(Boolean).join(' · '))}</div>
    <button class="btn small square ghost edit" data-edit="${e.id}" title="Modifier">${ICON.edit}</button>
  </div>`;
}

/* ===================================== Profil ===================================== */
function renderProfile(friend) {
  if (S.view === 'friend' && !friend) return renderFriend(S.params.id);
  const entries = friend ? friend.entries : [...S.entries.values()];
  const st = AL.stats(entries);
  const u = friend ? { displayName: friend.name, avatarUrl: friend.avatar } : S.account && S.account.signedIn && S.account.user;
  const name = friend ? friend.name : u ? u.displayName || u.username : 'Mon profil';
  const dm = AL.milestones(onManga() ? st.volumes : st.days);
  const em = AL.milestones(st.episodes);
  const sys = S.settings.scoreSystem;
  const meanTxt = st.meanScore ? (sys === '100' ? String(Math.round(st.meanScore)) : sys === '5' ? (Math.round(st.meanScore / 2) / 10).toString().replace('.', ',') : (Math.round(st.meanScore) / 10).toString().replace('.', ',')) : '—';
  const top = st.genres.slice(0, 5);
  const allGenres = st.genres.reduce((n, g) => n + g.count, 0) || 1;
  const gColor = i => GENRE_COLORS[i % GENRE_COLORS.length];
  const track = (ms, fmt) => `<div class="ov-track"><div class="ov-ticks">${ms.ticks.map((t, i) => `<span class="ov-tick" style="left:${[0, 50, 100][i] * 0.84 + 8}%">${fmt(t)}</span>`).join('')}</div><div class="ov-bar"><div style="width:${ms.pct * 0.84 + 8}%"></div></div></div>`;
  const maxScore = Math.max(1, ...Object.values(st.scores));
  const maxMonth = Math.max(1, ...st.months.map(x => x.count));
  const years = Object.entries(st.years).sort((a, b) => a[0] - b[0]);
  const maxYear = Math.max(1, ...years.map(y => y[1]));
  const formats = Object.entries(st.formats).sort((a, b) => b[1] - a[1]);
  const maxFmt = Math.max(1, ...formats.map(f => f[1]));
  const statusTotal = entries.length || 1;
  const monthName = k => new Date(k + '-01').toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');

  view().innerHTML = `<div class="page">
    <div class="profile-head">
      <div class="profile-av" style="${u && u.avatarUrl ? cssUrl(u.avatarUrl) : ''}">${u && u.avatarUrl ? '' : esc(name[0].toUpperCase())}</div>
      <div><h1 class="page-title">${esc(name)}</h1><div class="muted">${st.completed} terminé${st.completed > 1 ? 's' : ''} · ${st.planned} ${statusOf('PLANNING').toLowerCase()} · ${onManga() ? `${fmtNum(st.episodes)} chapitre${st.episodes > 1 ? 's' : ''} lu${st.episodes > 1 ? 's' : ''}` : `${hours(st.minutes)} devant des animés`}</div></div>
    </div>
    ${friend ? `<button class="btn small" data-go="friends" style="margin:-6px 0 14px">← Tous mes amis</button>` : ''}
    ${!entries.length && friend ? `<div class="empty"><h2>Liste vide</h2>${esc(name)} n'a encore ajouté aucun ${W().one}.</div>` : !entries.length ? `<div class="empty"><h2>Ton profil se remplira tout seul</h2>Ajoute et note des ${W().many} : tes stats, tes genres préférés et tes favoris apparaîtront ici.${S.aniwatch.found && !onManga() ? '<br><br><button class="btn primary" data-aw-sync>Importer ce que j\'ai vu dans AniWatch</button>' : ''}</div>` : `
    <div class="overview">
      <div class="ov"><div class="ov-nums">
        <div><div class="ov-num">${fmtNum(st.total)}</div><div class="ov-lbl">${onManga() ? 'Mangas' : 'Animés'}</div></div>
        <div><div class="ov-num">${onManga() ? fmtNum(st.volumes) : String(st.days).replace('.', ',')}</div><div class="ov-lbl">${onManga() ? 'Tomes lus' : 'Jours regardés'}</div></div>
        <div><div class="ov-num">${meanTxt}</div><div class="ov-lbl">Note moyenne</div></div>
      </div>${track(dm, fmtNum)}</div>
      <div class="ov"><div class="ov-nums">
        <div><div class="ov-num">${fmtNum(st.episodes)}</div><div class="ov-lbl">${onManga() ? 'Chapitres lus' : 'Épisodes vus'}</div></div>
        <div><div class="ov-num">${fmtNum(onManga() ? st.byStatus.CURRENT + st.byStatus.REPEATING : Math.round(st.minutes / 60))}</div><div class="ov-lbl">${onManga() ? 'En cours' : 'Heures'}</div></div>
        <div><div class="ov-num">${fmtNum(st.completed)}</div><div class="ov-lbl">Terminés</div></div>
      </div>${track(em, fmtNum)}</div>
    </div>

    ${top.length ? `<div class="section-title">Genres préférés</div>
    <div class="genre-ov"><div class="genre-chips">${top.map((g, i) => `<div class="genre-chip"><span class="name" style="background:${gColor(i)}">${esc(genreFr(g.name))}</span><div class="cnt"><b style="color:${gColor(i)}">${g.count}</b> ${g.count > 1 ? W().many : W().one}</div></div>`).join('')}</div>
      <div class="genre-bar">${st.genres.slice(0, 6).map((g, i) => `<div style="flex:${g.count};background:${gColor(i)}" title="${esc(genreFr(g.name))}"></div>`).join('')}${st.genres.length > 6 ? `<div style="flex:${st.genres.slice(6).reduce((n, g) => n + g.count, 0)};background:var(--panel3)" title="Autres"></div>` : ''}</div>
    </div>` : ''}

    ${st.favourites.length ? `<div class="section-title">Favoris <span class="dim small">${st.favourites.length}</span></div><div class="fav-grid">${st.favourites.map(e => `<div class="fav" data-anime="${e.id}" title="${esc(titleOf(e.media))}" style="${cssUrl(e.media && e.media.cover)}"></div>`).join('')}</div>` : ''}

    <div class="two">
      <div><div class="section-title">${friend ? 'Ses notes' : 'Mes notes'}</div><div class="panel">${st.scoredCount ? `<div class="bars">${[10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(k => `<div class="bar"><div class="bar-val">${st.scores[k] || ''}</div><div class="bar-fill" style="height:${((st.scores[k] || 0) / maxScore) * 100}%;background:hsl(${(k / 100) * 130} 70% 55%)"></div><div class="bar-lbl">${sys === '100' ? k : sys === '5' ? (k / 20).toString().replace('.', ',') : k / 10}</div></div>`).join('')}</div>` : '<div class="muted">Pas encore de note.</div>'}</div></div>
      <div><div class="section-title">Statuts</div><div class="panel"><div class="dist">${AL.STATUSES.map(s => `<div style="width:${(st.byStatus[s] / statusTotal) * 100}%;background:${STATUS_COLOR[s]}"></div>`).join('')}</div>
        <div class="legend">${AL.STATUSES.filter(s => st.byStatus[s]).map(s => `<span><i style="background:${STATUS_COLOR[s]}"></i>${esc(statusOf(s))} <b>${st.byStatus[s]}</b></span>`).join('')}</div>
        <div class="hbars" style="margin-top:20px">${formats.map(([f, n]) => `<div class="hbar"><span>${esc(FORMAT[f] || f)}</span><div class="track"><div style="width:${(n / maxFmt) * 100}%"></div></div><span class="n">${n}</span></div>`).join('')}</div></div></div>
    </div>

    <div class="two">
      <div><div class="section-title">Terminés ces 12 derniers mois</div><div class="panel"><div class="bars">${st.months.map(x => `<div class="bar"><div class="bar-val">${x.count || ''}</div><div class="bar-fill" style="height:${(x.count / maxMonth) * 100}%;background:var(--violet)"></div><div class="bar-lbl">${esc(monthName(x.key))}</div></div>`).join('')}</div></div></div>
      <div><div class="section-title">Années de sortie</div><div class="panel">${years.length ? `<div class="bars">${years.slice(-14).map(([y, n]) => `<div class="bar"><div class="bar-val">${n}</div><div class="bar-fill" style="height:${(n / maxYear) * 100}%"></div><div class="bar-lbl">${String(y).slice(2)}</div></div>`).join('')}</div>` : '<div class="muted">—</div>'}</div></div>
    </div>

    ${st.genres.length ? `<div class="section-title">Détail par genre</div><div class="panel" style="padding:6px 10px"><table class="table"><tr><th>Genre</th><th>${onManga() ? 'Mangas' : 'Animés'}</th><th>Note moyenne</th><th>${onManga() ? 'Chapitres' : 'Temps'}</th></tr>
      ${st.genres.slice(0, 12).map(g => `<tr><td>${esc(genreFr(g.name))}</td><td>${g.count}</td><td>${g.mean ? esc(score(Math.round(g.mean))) : '—'}</td><td class="muted">${onManga() ? fmtNum(g.episodes) : hours(g.minutes)}</td></tr>`).join('')}</table></div>` : ''}

    ${st.studios.length ? `<div class="section-title">Studios</div><div class="panel"><div class="hbars">${st.studios.map(s => `<div class="hbar"><span>${esc(s.name)}</span><div class="track"><div style="width:${(s.count / st.studios[0].count) * 100}%;background:var(--accent)"></div></div><span class="n">${s.count}</span></div>`).join('')}</div></div>` : ''}

    ${friend ? friendListHtml(friend) : `<div class="section-title">Activité récente</div>
    <div class="activity">${S.activity.length ? S.activity.slice(0, 30).map(a => `<div class="act"><div class="act-img" data-anime="${a.id}" style="${cssUrl(a.cover)}"></div><div class="act-text">${esc(a.text)}${/^A noté/.test(a.text) && a.score ? ` : <b style="color:var(--accent)">${esc(score(a.score))}${scoreUnit()}</b>` : ''}</div><div class="act-when">${esc(ago(a.at))}</div></div>`).join('') : '<div class="muted">Rien pour l\'instant.</div>'}</div>`}
    `}
  </div>`;
  const aw = $('[data-aw-sync]');
  if (aw) aw.onclick = runAniwatchSync;
}

/* ====================================== Amis ====================================== */
const avatarHtml = (name, url, id, cls = 'av') => `<div class="${cls}" style="${url ? cssUrl(url) : `background:hsl(${[...String(id || name)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0)} 45% 42%)`}">${url ? '' : esc(String(name || '?')[0].toUpperCase())}</div>`;

async function renderFriends() {
  view().innerHTML = `<div class="page"><h1 class="page-title">Amis</h1><p class="page-sub">Les profils AniRate de tes amis Ednid : leurs ${W().many}, leurs notes et leurs stats.</p><div id="friendsGrid">${loading()}</div></div>`;
  const kind = S.kind;
  const r = await api.friendsList(kind);
  const box = $('#friendsGrid');
  if (!box || S.view !== 'friends' || S.kind !== kind) return;
  if (r && r.reason === 'missing-table' && kind === 'MANGA') { box.innerHTML = '<div class="empty"><h2>Bientôt</h2>Les mangas de tes amis ne sont pas encore activés sur le serveur.</div>'; return; }
  if (!r || !r.ok) {
    box.innerHTML = `<div class="empty"><h2>Amis indisponibles</h2>${r && r.reason === 'no-account' ? 'Connecte-toi au launcher Ednid Factory et lance AniRate depuis le launcher pour voir tes amis.' : 'Impossible de joindre le serveur pour le moment.'}</div>`;
    return;
  }
  if (!r.rows.length) { box.innerHTML = `<div class="empty"><h2>Personne pour l'instant</h2>Aucun de tes amis Ednid n'a encore ajouté de ${W().one}. Ils apparaîtront ici dès le premier.</div>`; return; }
  box.innerHTML = `<div class="friends">${r.rows.map(f => `<div class="friend click" data-friend="${esc(f.userId)}">
    ${avatarHtml(f.name, f.avatar, f.userId)}
    <div style="flex:1;min-width:0"><b>${esc(f.name)}</b><div class="small muted">${f.total} ${f.total > 1 ? W().many : W().one} · ${f.completed} terminé${f.completed > 1 ? 's' : ''}${f.watching ? ` · ${f.watching} en cours` : ''}</div></div></div>`).join('')}</div>`;
}

async function renderFriend(userId) {
  view().innerHTML = `<div class="page">${loading()}</div>`;
  const kind = S.kind;
  const r = await api.friendProfile(userId, kind);
  if (S.kind !== kind || S.view !== 'friend' || S.params.id !== userId) return;
  if (!r || !r.ok) { view().innerHTML = `<div class="page">${errorBox((r && r.error) || 'Profil indisponible.', false)}</div>`; return; }
  const entries = r.rows.map(e => ({ ...e, lists: [], notes: '' }));
  for (const e of entries) if (!mediaCache.has(e.id)) mediaCache.set(e.id, asMedia(e));
  renderProfile({ userId, name: r.name, avatar: r.avatar, entries });
}

// Sa liste (par statut) et nos notes en commun
function friendListHtml(friend) {
  const common = friend.entries.filter(e => e.score && S.entries.get(e.id) && S.entries.get(e.id).score)
    .sort((a, b) => b.score - a.score).slice(0, 24);
  const by = s => friend.entries.filter(e => e.status === s).sort((a, b) => (b.score || 0) - (a.score || 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
  const row = e => `<div class="card" data-anime="${e.id}"><div class="card-img" style="${cssUrl(e.media && e.media.cover)}">${e.score ? `<span class="card-badge">${esc(score(e.score))}${scoreUnit()}</span>` : ''}</div>
      <div class="card-title">${esc(titleOf(asMedia(e)))}</div><div class="card-meta">${e.status === 'COMPLETED' || !e.progress ? esc(statusOf(e.status)) : `${W().short} ${e.progress}${AL.totalOf(e.media) ? ' / ' + AL.totalOf(e.media) : ''}`}</div></div>`;
  return `
    ${common.length ? `<div class="section-title">Vos notes en commun</div><div class="panel" style="padding:6px 10px"><table class="table"><tr><th>${onManga() ? 'Manga' : 'Animé'}</th><th>${esc(friend.name)}</th><th>Moi</th></tr>
      ${common.map(e => `<tr class="click" data-anime="${e.id}"><td>${esc(titleOf(asMedia(e)))}</td><td><b style="color:var(--accent)">${esc(score(e.score))}</b></td><td>${esc(score(S.entries.get(e.id).score))}</td></tr>`).join('')}</table></div>` : ''}
    ${AL.STATUSES.map(s => { const list = by(s); return list.length ? `<div class="section-title">${esc(statusOf(s))} <span class="dim small">${list.length}</span></div><div class="grid">${list.map(row).join('')}</div>` : ''; }).join('')}`;
}

/* ===================================== Réglages ===================================== */
function renderSettings() {
  const s = S.settings;
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${s[key] === v ? 'on' : ''}" data-set="${key}" data-val="${v}">${esc(l)}</button>`).join('')}</div>`;
  const sw = key => `<button class="switch ${s[key] ? 'on' : ''}" data-toggle="${key}"></button>`;
  const cloudTxt = {
    ok: 'Synchronisée avec ton compte Ednid.',
    'no-account': 'Connecte-toi au launcher Ednid Factory (onglet Amis) et lance AniRate depuis le launcher pour sauvegarder ta liste en ligne.',
    'missing-table': "Le serveur Ednid n'a pas encore la place pour les listes AniRate (une mise à jour de la base est nécessaire). Ta liste reste sur ce PC en attendant.",
    network: 'Pas de connexion : ta liste sera envoyée plus tard.',
    expired: 'Session expirée : relance AniRate depuis le launcher.',
    error: 'Erreur du serveur : ' + (S.cloud.message || ''),
    off: 'Désactivée : ta liste reste seulement sur ce PC.',
  }[S.cloud.status] || '';
  view().innerHTML = `<div class="page settings">
    <h1 class="page-title">Réglages</h1><p class="page-sub">AniRate ${esc(S.version)} · Ednid Factory</p>
    <div class="panel">
      <div class="set"><div class="set-txt"><b>Titres</b><span>Comment afficher le nom des animés. En français : le titre français officiel quand il est connu (Wikipédia / Wikidata), sinon le titre anglais.</span></div>${seg('titleLang', [['french', 'Français'], ['romaji', 'Romaji'], ['english', 'Anglais'], ['native', 'Japonais']])}</div>
      <div class="set"><div class="set-txt"><b>Résumés, thèmes et équipe en français</b><span>AniList est en anglais : AniRate traduit automatiquement les résumés, les thèmes et les rôles de l'équipe (une seule fois, gardé sur ce PC).</span></div>${sw('frSynopsis')}</div>
      <div class="set"><div class="set-txt"><b>Notation</b><span>Tes notes sont gardées sur 100 : changer d'échelle ne perd rien.</span></div>${seg('scoreSystem', [['10', 'Sur 10'], ['100', 'Sur 100'], ['5', '5 étoiles']])}</div>
    </div>
    <div class="section-title">AniWatch</div>
    <div class="panel">
      <div class="set"><div class="set-txt"><b>Remplir ma liste avec ce que je regarde dans AniWatch</b><span>${S.aniwatch.found ? "Au démarrage, les épisodes vus dans AniWatch font avancer ta progression (jamais en arrière), et les animés terminés passent en « Terminé ». Les animés abandonnés ou en pause ne sont pas touchés." : "AniWatch n'est pas encore installé sur ce PC (ou n'a rien regardé)."}</span></div>${sw('aniwatchSync')}</div>
      ${S.aniwatch.found ? `<div class="set"><div class="set-txt"><b>Synchroniser maintenant</b><span id="awRes"></span></div><button class="btn" data-aw-sync>Synchroniser</button></div>` : ''}
    </div>
    <div class="section-title">Liste en ligne</div>
    <div class="panel">
      <div class="set"><div class="set-txt"><b>Sauvegarder ma liste avec mon compte Ednid</b><span>${esc(cloudTxt)}${S.cloud.status === 'ok' && S.cloud.manga === 'missing-table' ? ' Pour les mangas, le serveur n\'est pas encore prêt : ils restent sur ce PC.' : ''} Tes amis voient tes notes sur les fiches ; tes notes perso (texte) restent sur ton PC.</span></div>${sw('cloudSync')}</div>
      ${s.cloudSync ? '<div class="set"><div class="set-txt"><b>Synchroniser maintenant</b><span>Récupère ta liste depuis un autre PC.</span></div><button class="btn" data-cloud-sync>Synchroniser</button></div>' : ''}
    </div>
    <div class="section-title">Données</div>
    <div class="panel">
      <div class="set"><div class="set-txt"><b>Exporter ma liste</b><span>Un fichier .json à garder en sauvegarde ou à importer sur un autre PC.</span></div><button class="btn" data-export>Exporter</button></div>
      <div class="set"><div class="set-txt"><b>Importer une liste</b><span>Fusionne avec ta liste, animés et mangas : pour chaque titre, la version la plus récente gagne.</span></div><button class="btn" data-import>Importer</button></div>
      <div class="set"><div class="set-txt"><b>Actualiser les fiches</b><span>Met à jour épisodes, chapitres, genres et affiches de toute ta liste.</span></div><button class="btn" data-refresh>Actualiser</button></div>
    </div>
    <p class="dim small" style="margin-top:22px">Fiches et images : AniList (API publique, usage non commercial). Notes et chiffres de la communauté : utilisateurs d'AniRate uniquement. AniRate n'est pas lié à AniList.<br>Derniers chapitres : MangaUpdates. Tomes français : Nouveautés Éditeurs (BnF), d'après les annonces des éditeurs.</p>
  </div>`;
  view().querySelectorAll('[data-set]').forEach(b => b.onclick = async () => { S.settings = await api.setSettings({ [b.dataset.set]: b.dataset.val }); if (b.dataset.set === 'titleLang') S.homeData = {}; renderSettings(); });
  view().querySelectorAll('[data-toggle]').forEach(b => b.onclick = async () => { const k = b.dataset.toggle; S.settings = await api.setSettings({ [k]: !S.settings[k] }); renderSettings(); });
  const aw = $('[data-aw-sync]');
  if (aw) aw.onclick = runAniwatchSync;
  const cs = $('[data-cloud-sync]');
  if (cs) cs.onclick = async () => { cs.disabled = true; S.cloud = await api.cloudSync(); toast(S.cloud.status === 'ok' ? 'Liste synchronisée' : 'Synchronisation impossible'); renderSettings(); };
  $('[data-export]').onclick = async () => { const p = await api.exportData(); if (p) toast('Liste exportée'); };
  $('[data-import]').onclick = async () => { try { const n = await api.importData(); if (n != null) toast(`${n} titre${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''}`); } catch (e) { toast(e.message); } };
  $('[data-refresh]').onclick = async ev => { ev.target.disabled = true; const n = await api.refreshMedia(); toast(`${n} fiche${n > 1 ? 's' : ''} mise${n > 1 ? 's' : ''} à jour`); ev.target.disabled = false; };
}
async function runAniwatchSync() {
  const r = await api.aniwatchSync(true);
  const n = (r && r.changes && r.changes.length) || 0;
  const msg = !r || !r.found ? 'AniWatch introuvable sur ce PC' : n ? `${n} animé${n > 1 ? 's' : ''} mis à jour depuis AniWatch` : 'Ta liste est déjà à jour avec AniWatch';
  toast(msg);
  const res = $('#awRes');
  if (res) res.textContent = msg;
}

/* ===================================== Événements ===================================== */
document.addEventListener('click', ev => {
  const t = ev.target;
  if (!t.closest('#menu')) closeMenu();
  const kd = t.closest('[data-kind]');
  if (kd) return switchKind(kd.dataset.kind);
  const q = t.closest('[data-quick]');
  if (q) { ev.stopPropagation(); const r = q.getBoundingClientRect(); return statusMenu(+q.dataset.quick, r.left, r.bottom + 4); }
  const plus = t.closest('[data-plus]');
  if (plus) return plusOne(+plus.dataset.plus);
  const ed = t.closest('[data-edit]');
  if (ed) return openEditor(+ed.dataset.edit);
  const fav = t.closest('[data-fav]');
  if (fav) {
    const id = +fav.dataset.fav;
    const e = S.entries.get(id);
    return saveEntry(id, e ? { favourite: !e.favourite } : { status: 'PLANNING', favourite: true }, true).then(x => x && toast(x.favourite ? 'Ajouté aux favoris' : 'Retiré des favoris'));
  }
  const ss = t.closest('[data-set-status]');
  if (ss && currentMedia) return saveEntry(currentMedia.id, { status: ss.dataset.setStatus });
  const stp = t.closest('[data-step]');
  if (stp && currentMedia) { const e = S.entries.get(currentMedia.id); if (e) return saveEntry(currentMedia.id, { progress: Math.max(0, e.progress + +stp.dataset.step) }, true); }
  const vs = t.closest('[data-vstep]');
  if (vs && currentMedia) { const e = S.entries.get(currentMedia.id); if (e) return saveEntry(currentMedia.id, { volumes: Math.max(0, (e.volumes || 0) + +vs.dataset.vstep) }, true); }
  const star = t.closest('[data-score]');
  if (star && currentMedia) { const e = S.entries.get(currentMedia.id); const v = +star.dataset.score; return saveEntry(currentMedia.id, { score: e && e.score === v ? 0 : v }, true); }
  const tg = t.closest('[data-tabgo]');
  if (tg) { const b = document.querySelector(`.tab[data-tab="${tg.dataset.tabgo}"]`); if (b) b.click(); view().scrollTo({ top: 300, behavior: 'smooth' }); return; }
  const url = t.closest('[data-url]');
  if (url) return api.openExternal(url.dataset.url);
  const br = t.closest('[data-browse]');
  if (br) { S.browse = { ...EMPTY_BROWSE, ...JSON.parse(br.dataset.browse) }; $('#searchInput').value = ''; return go('search'); }
  const fr = t.closest('[data-friend]');
  if (fr) return go('friend', { id: fr.dataset.friend });
  const a = t.closest('[data-anime]');
  if (a) return go('anime', { id: +a.dataset.anime }, true, a.dataset.of || S.kind);
  const g = t.closest('[data-go]');
  if (g) return go(g.dataset.go, g.dataset.tab ? { tab: g.dataset.tab } : {});
});
document.addEventListener('contextmenu', ev => {
  const a = ev.target.closest('[data-anime]');
  if (!a) return;
  ev.preventDefault();
  if (a.dataset.of && a.dataset.of !== S.kind) return; // fiche de l'autre côté : clic simple pour l'ouvrir
  statusMenu(+a.dataset.anime, ev.clientX, ev.clientY);
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') { if ($('#modalRoot').innerHTML) $('#modalRoot').innerHTML = ''; else if (!$('#menu').classList.contains('hidden')) closeMenu(); else back(); }
  if ((ev.key === 'f' && (ev.ctrlKey || ev.metaKey)) || (ev.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) { ev.preventDefault(); $('#searchInput').focus(); }
  if (ev.key === 'BrowserBack' || (ev.altKey && ev.key === 'ArrowLeft')) back();
});
document.addEventListener('mouseup', ev => { if (ev.button === 3) back(); });
let searchT = null;
$('#searchInput').addEventListener('input', ev => {
  clearTimeout(searchT);
  searchT = setTimeout(() => {
    S.browse = { ...S.browse, q: ev.target.value.trim() };
    if (S.view !== 'search') go('search');
    else { const f = $('#filters'); if (f) f.elements.q.value = S.browse.q; loadResults(1); }
  }, 400);
});
$('#searchInput').addEventListener('keydown', ev => { if (ev.key === 'Enter') { clearTimeout(searchT); S.browse = { ...S.browse, q: ev.target.value.trim() }; go('search'); } });

/* ===================================== Démarrage ===================================== */
function setCloudDot() {
  const d = $('#cloudDot');
  const st = S.cloud.status;
  d.classList.toggle('hidden', !S.settings.cloudSync || st === 'off' || st === 'no-account');
  d.classList.toggle('warn', st !== 'ok');
  d.title = st === 'ok' ? 'Liste synchronisée en ligne' : 'Liste en ligne : à voir dans Réglages';
}
(async function init() {
  const st = await api.getState();
  S.version = st.version;
  S.settings = st.settings;
  S.seasons = st.seasons;
  S.activities = { ANIME: st.activity, MANGA: st.mangaActivity };
  S.mangaInfo = st.mangaInfo;
  S.aniwatch = st.aniwatch;
  S.cloud = st.cloud;
  for (const e of st.entries) S.lists.ANIME.set(e.id, e);
  for (const e of st.mangas) S.lists.MANGA.set(e.id, e);
  setKind(st.settings.kind === 'MANGA' ? 'MANGA' : 'ANIME');
  api.onListReplaced((list, kind) => { S.lists[kind || 'ANIME'] = new Map(list.map(e => [e.id, e])); if ((kind || 'ANIME') === S.kind) rerenderIfLocal(); });
  api.onMangaInfo(onMangaInfo);
  // titres français arrivés après coup : on remplace le texte des cartes déjà affichées
  api.onFrenchTitles(map => {
    Object.assign(S.frTitles, map);
    for (const [id, fr] of Object.entries(map)) {
      document.querySelectorAll(`[data-anime="${id}"] .card-title, [data-anime="${id}"] .mini-title`).forEach(el => { el.textContent = fr; });
    }
    if (S.view === 'anime' && map[S.params.id]) { const h = document.querySelector('h1.anime-title'); if (h) h.textContent = map[S.params.id]; }
  });
  api.onCloudState(c => { S.cloud = c; setCloudDot(); if (S.view === 'settings') renderSettings(); });
  api.onAniwatchSynced(n => toast(`AniWatch : ${n} animé${n > 1 ? 's' : ''} mis à jour dans ta liste`, 4000));
  setCloudDot();
  if (window.EdnidUI) {
    EdnidUI.init({
      accentVars: ['--accent'], softVar: '--accent-soft', softAlpha: 0.16, accountEl: $('#ednidAccount'),
      onAccount: acc => { const changed = (S.account && S.account.user && S.account.user.id) !== (acc && acc.user && acc.user.id); S.account = acc; if (changed) api.accountChanged(); if (S.view === 'profile') renderProfile(); },
    });
  }
  if (window.EdnidWhatsNew) { try { EdnidWhatsNew.show({ appId: 'anirate', appName: 'AniRate', version: S.version }); } catch { /* hors ligne */ } }
  // « Reprendre » depuis le launcher : rouvre la dernière fiche
  const openToken = tok => { const m = /^(anime|manga):(\d+)$/.exec(tok || ''); if (m) go('anime', { id: +m[2] }, true, m[1].toUpperCase()); };
  if (window.ednid) {
    window.ednid.resume(null).catch(() => {}); // plus de carte AniRate dans le launcher (efface l'ancienne)
    window.ednid.on('resume-open', openToken);
    const tok = await window.ednid.takeResume().catch(() => null);
    if (tok) return openToken(tok);
  }
  go(S.entries.size ? 'home' : 'home', {}, false);
})();
