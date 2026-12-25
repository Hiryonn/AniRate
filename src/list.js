// Listes d'animés et de mangas : règles de mise à jour, journal d'activité et statistiques du profil.
// Pur (sans Electron) : testé par test/run.js, et partagé avec la page (renderer/list.js le recharge).
'use strict';

const STATUSES = ['CURRENT', 'REPEATING', 'COMPLETED', 'PAUSED', 'DROPPED', 'PLANNING'];
const STATUS_LABEL = {
  CURRENT: 'En cours', REPEATING: 'Je revois', COMPLETED: 'Terminé', PAUSED: 'En pause', DROPPED: 'Abandonné', PLANNING: 'À voir',
};
const STATUS_LABEL_MANGA = { ...STATUS_LABEL, REPEATING: 'Je relis', PLANNING: 'À lire' };
const isManga = media => !!media && media.type === 'MANGA';
const kindOf = e => (isManga(e && e.media) ? 'MANGA' : 'ANIME');
// Nombre d'épisodes d'un animé, de chapitres d'un manga (inconnu tant qu'il n'est pas fini)
const totalOf = media => (media && (isManga(media) ? media.chapters : media.episodes)) || null;
const statusLabel = (s, kind) => (kind === 'MANGA' ? STATUS_LABEL_MANGA : STATUS_LABEL)[s] || '';
const DEFAULT_DURATION = 24; // minutes, quand la fiche ne la donne pas

const today = (now = Date.now()) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

/**
 * Applique une modification à une entrée (ou en crée une), avec les automatismes habituels :
 * - progression au dernier épisode -> « Terminé » (et une revisite de plus si on revoyait)
 * - « Terminé » -> progression au dernier épisode
 * - premier épisode vu d'un animé « À voir » -> « En cours »
 * - manga terminé -> tous les tomes sont lus aussi
 * - dates de début et de fin remplies quand elles manquent
 */
function applyUpdate(entry, patch = {}, media = null, now = Date.now()) {
  const prev = entry || null;
  const e = prev ? { ...prev, lists: [...(prev.lists || [])] } : {
    id: +patch.id || (media && media.id) || null, status: 'PLANNING', score: 0, progress: 0, repeat: 0, notes: '',
    startedAt: null, completedAt: null, favourite: false, lists: [], createdAt: now, updatedAt: now, media: null,
  };
  if (media) e.media = media;
  const total = totalOf(e.media);
  const manga = isManga(e.media);
  const has = k => Object.prototype.hasOwnProperty.call(patch, k);

  if (has('score')) e.score = clamp(Math.round(+patch.score || 0), 0, 100);
  if (has('notes')) e.notes = String(patch.notes || '').slice(0, 2000);
  if (has('favourite')) e.favourite = !!patch.favourite;
  if (has('lists')) e.lists = [...new Set((patch.lists || []).map(String).filter(Boolean))].slice(0, 30);
  if (has('repeat')) e.repeat = clamp(Math.round(+patch.repeat || 0), 0, 999);
  if (manga && has('volumes')) {
    e.volumes = clamp(Math.round(+patch.volumes || 0), 0, 9999);
    if (e.media.volumes) e.volumes = Math.min(e.volumes, e.media.volumes);
  }
  if (has('startedAt')) e.startedAt = patch.startedAt || null;
  if (has('completedAt')) e.completedAt = patch.completedAt || null;

  const wasStatus = prev ? prev.status : null;
  if (has('status') && STATUSES.includes(patch.status)) {
    e.status = patch.status;
    if (e.status === 'COMPLETED' && total && !has('progress')) e.progress = total;
    if (e.status === 'REPEATING' && wasStatus !== 'REPEATING' && !has('progress')) e.progress = 0;
  }
  if (has('progress')) {
    let p = Math.max(0, Math.round(+patch.progress || 0));
    if (total) p = Math.min(p, total);
    const grew = p > (prev ? prev.progress || 0 : 0);
    e.progress = p;
    // statut laissé tel quel (ou renvoyé identique par l'éditeur) : on peut le faire suivre
    const auto = !has('status') || patch.status === wasStatus;
    if (auto && grew && p > 0 && e.status === 'PLANNING') e.status = 'CURRENT';
    if (auto && grew && total && p >= total && ['CURRENT', 'PAUSED', 'PLANNING'].includes(e.status)) e.status = 'COMPLETED';
    if (auto && grew && total && p >= total && e.status === 'REPEATING') { e.status = 'COMPLETED'; e.repeat = (e.repeat || 0) + 1; }
  }
  // passé à « Terminé » : tous les épisodes sont vus, même si l'éditeur renvoyait l'ancienne progression
  if (e.status === 'COMPLETED' && wasStatus !== 'COMPLETED' && total) e.progress = total;
  if (manga && e.status === 'COMPLETED' && wasStatus !== 'COMPLETED' && e.media.volumes) e.volumes = e.media.volumes;
  if (['CURRENT', 'REPEATING', 'COMPLETED'].includes(e.status) && !e.startedAt && (e.progress > 0 || e.status === 'COMPLETED') && !has('startedAt')) e.startedAt = today(now);
  if (e.status === 'COMPLETED' && wasStatus !== 'COMPLETED' && !has('completedAt')) e.completedAt = today(now);
  e.updatedAt = now;
  return e;
}

/** Phrase du journal pour une modification (null si rien de notable). */
function describe(before, after) {
  const t = (after && after.media && after.media.title) || (before && before.media && before.media.title) || (kindOf(after || before) === 'MANGA' ? 'un manga' : 'un animé');
  if (kindOf(after || before) === 'MANGA') return describeManga(before, after, t);
  if (!after) return before ? `A retiré ${t} de sa liste` : null;
  if (!before || before.status !== after.status) {
    switch (after.status) {
      case 'COMPLETED': return before && before.status === 'REPEATING' ? `A revu ${t} en entier` : `A terminé ${t}`;
      case 'PLANNING': return `Prévoit de regarder ${t}`;
      case 'DROPPED': return `A abandonné ${t}${after.progress ? ` à l'épisode ${after.progress}` : ''}`;
      case 'PAUSED': return `A mis ${t} en pause`;
      case 'REPEATING': return `Revoit ${t}`;
      case 'CURRENT': return after.progress ? `A regardé l'épisode ${after.progress} de ${t}` : `A commencé ${t}`;
    }
  }
  if (after.progress > (before.progress || 0)) return progressText((before.progress || 0) + 1, after.progress, t, 'ANIME');
  if (after.score !== before.score && after.score) return `A noté ${t}`; // la note est jointe par l'appelant
  if (after.favourite && !before.favourite) return `A ajouté ${t} à ses favoris`;
  return null;
}

function describeManga(before, after, t) {
  if (!after) return before ? `A retiré ${t} de sa liste` : null;
  if (!before || before.status !== after.status) {
    switch (after.status) {
      case 'COMPLETED': return before && before.status === 'REPEATING' ? `A relu ${t} en entier` : `A terminé ${t}`;
      case 'PLANNING': return `Prévoit de lire ${t}`;
      case 'DROPPED': return `A abandonné ${t}${after.progress ? ` au chapitre ${after.progress}` : ''}`;
      case 'PAUSED': return `A mis ${t} en pause`;
      case 'REPEATING': return `Relit ${t}`;
      case 'CURRENT': return after.progress ? `A lu le chapitre ${after.progress} de ${t}` : `A commencé ${t}`;
    }
  }
  if (after.progress > (before.progress || 0)) return progressText((before.progress || 0) + 1, after.progress, t, 'MANGA');
  if ((after.volumes || 0) > (before.volumes || 0)) return `A lu le tome ${after.volumes} de ${t}`;
  if (after.score !== before.score && after.score) return `A noté ${t}`;
  if (after.favourite && !before.favourite) return `A ajouté ${t} à ses favoris`;
  return null;
}
/** « A lu les chapitres 3 à 5 de … » */
function progressText(from, to, title, kind) {
  if (kind === 'MANGA') return from >= to ? `A lu le chapitre ${to} de ${title}` : `A lu les chapitres ${from} à ${to} de ${title}`;
  return from >= to ? `A regardé l'épisode ${to} de ${title}` : `A regardé les épisodes ${from} à ${to} de ${title}`;
}

/* ----------------------------------- Notes ----------------------------------- */
// Les notes sont gardées sur 100 ; affichées sur 10 (7,5), 100 (75) ou 5 étoiles.
function formatScore(score, system = '10') {
  if (!score) return '';
  if (system === '100') return String(Math.round(score));
  if (system === '5') { const n = clamp(Math.round(score / 20), 1, 5); return '★'.repeat(n) + '☆'.repeat(5 - n); }
  const v = Math.round(score / 5) / 2; // demi-points
  return String(v).replace('.', ',');
}
function scoreSteps(system = '10') {
  if (system === '100') return null; // champ libre
  if (system === '5') return [20, 40, 60, 80, 100];
  return Array.from({ length: 20 }, (_, i) => (i + 1) * 5);
}

/* ----------------------------------- Stats ----------------------------------- */
const watchedEpisodes = e => (e.progress || 0) + (e.repeat || 0) * (totalOf(e.media) || 0); // chapitres lus pour un manga
const readVolumes = e => (e.volumes || 0) + (e.repeat || 0) * ((isManga(e.media) && e.media.volumes) || 0);
const minutesOf = e => isManga(e.media) ? 0 : watchedEpisodes(e) * ((e.media && e.media.duration) || DEFAULT_DURATION);

// Repères de la barre de progression : trois valeurs « rondes », la dernière juste au-dessus
// de la valeur (379,1 jours -> 300 / 350 / 400 ; 9 296 épisodes -> 5 000 / 7 500 / 10 000)
function milestones(value) {
  const v = Math.max(0, +value || 0);
  const steps = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000];
  const step = steps.find(s => v / s < 8) || 50000;
  let last = Math.ceil(v / step) * step;
  if (last === v) last += step;
  const first = Math.max(0, last - 2 * step);
  const ticks = [first, first + step, first + 2 * step];
  const pct = clamp(((v - first) / (2 * step)) * 100, 0, 100); // 0 % = premier repère, 100 % = dernier
  return { ticks, pct, step };
}

function stats(entries, now = Date.now()) {
  const all = (entries || []).filter(e => e && e.status);
  const seen = all.filter(e => e.status !== 'PLANNING');
  const scored = all.filter(e => e.score > 0);
  const minutes = seen.reduce((n, e) => n + minutesOf(e), 0);
  const episodes = seen.reduce((n, e) => n + watchedEpisodes(e), 0);
  const mean = scored.length ? scored.reduce((n, e) => n + e.score, 0) / scored.length : 0;
  const sd = scored.length ? Math.sqrt(scored.reduce((n, e) => n + (e.score - mean) ** 2, 0) / scored.length) : 0;

  const byStatus = Object.fromEntries(STATUSES.map(s => [s, 0]));
  for (const e of all) byStatus[e.status] = (byStatus[e.status] || 0) + 1;

  // Genres : nombre d'animés, note moyenne et temps passé (animés commencés)
  const g = new Map();
  for (const e of seen) {
    for (const name of (e.media && e.media.genres) || []) {
      const x = g.get(name) || { name, count: 0, minutes: 0, episodes: 0, scoreSum: 0, scored: 0 };
      x.count++; x.minutes += minutesOf(e); x.episodes += watchedEpisodes(e);
      if (e.score) { x.scoreSum += e.score; x.scored++; }
      g.set(name, x);
    }
  }
  const genres = [...g.values()]
    .map(x => ({ name: x.name, count: x.count, minutes: x.minutes, episodes: x.episodes, mean: x.scored ? x.scoreSum / x.scored : 0 }))
    .sort((a, b) => b.count - a.count || b.minutes - a.minutes || b.episodes - a.episodes || a.name.localeCompare(b.name));

  const scores = {};
  for (const e of scored) { const k = Math.round(e.score / 10) * 10 || 10; scores[k] = (scores[k] || 0) + 1; }

  const formats = {};
  for (const e of seen) { const f = (e.media && e.media.format) || 'Autre'; formats[f] = (formats[f] || 0) + 1; }

  const years = {};
  for (const e of seen) { const y = e.media && e.media.year; if (y) years[y] = (years[y] || 0) + 1; }

  const studios = {};
  for (const e of seen) { const s = e.media && e.media.studio; if (s) studios[s] = (studios[s] || 0) + 1; }

  // Animés terminés par mois (12 derniers mois)
  const months = [];
  const d = new Date(now);
  for (let i = 11; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    months.push({ key: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`, count: 0 });
  }
  for (const e of all) {
    if (e.status !== 'COMPLETED' || !e.completedAt) continue;
    const m = months.find(x => x.key === String(e.completedAt).slice(0, 7));
    if (m) m.count++;
  }

  return {
    total: seen.length,
    planned: byStatus.PLANNING,
    episodes,
    volumes: seen.reduce((n, e) => n + readVolumes(e), 0),
    minutes,
    days: Math.round((minutes / 1440) * 10) / 10,
    meanScore: Math.round(mean * 10) / 10,
    scoreDeviation: Math.round(sd * 10) / 10,
    scoredCount: scored.length,
    completed: byStatus.COMPLETED,
    byStatus,
    genres,
    scores,
    formats,
    years,
    studios: Object.entries(studios).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 8),
    months,
    favourites: all.filter(e => e.favourite).sort((a, b) => (b.score || 0) - (a.score || 0) || (b.updatedAt || 0) - (a.updatedAt || 0)),
  };
}

module.exports = { STATUSES, STATUS_LABEL, STATUS_LABEL_MANGA, DEFAULT_DURATION, isManga, kindOf, totalOf, statusLabel, applyUpdate, describe, progressText, formatScore, scoreSteps, milestones, stats, watchedEpisodes, today };
// dans la page : gardé à part (d'autres scripts réutilisent `module.exports`)
if (typeof window !== 'undefined') window.AniRateList = module.exports;
