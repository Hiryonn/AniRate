// Lien avec AniWatch (le lecteur d'animés d'Ednid Factory) : on lit, sans jamais les modifier,
// sa bibliothèque et sa progression pour remplir la liste AniRate (épisodes vus, animés terminés).
// AniWatch s'appelait « Ednid Anime » : ses données peuvent être dans l'un ou l'autre dossier.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

function dataDirs(appData = process.env.APPDATA || path.join(os.homedir(), ...(process.platform === 'darwin' ? ['Library', 'Application Support'] : ['AppData', 'Roaming']))) {
  return ['Ednid Anime', 'AniWatch'].map(n => path.join(appData, n, 'data'));
}

function findDataDir(dirs = dataDirs()) {
  return dirs.find(d => fs.existsSync(path.join(d, 'library.json'))) || null;
}

const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

/**
 * Une ligne par saison reliée à une fiche : { anilistId, title, watched, total, lastAt, cover }.
 * Un épisode compte s'il est marqué vu (90 % ou générique de fin dans AniWatch).
 */
function parse(library, progress, lists) {
  const out = new Map();
  const mylist = new Set((lists && lists.mylist) || []);
  for (const a of (library && library.animes) || []) {
    for (const s of a.seasons || []) {
      if (s.special) continue;
      const id = (s.anilist && s.anilist.id) || (s.num <= 1 ? a.anilistId : null);
      if (!id) continue;
      // Les épisodes supprimés du PC après visionnage restent dans la bibliothèque (« fantômes ») : ils comptent.
      let watched = 0, lastAt = 0;
      for (const e of s.episodes || []) {
        const p = progress && progress[e.id];
        if (!p) continue;
        if (p.at) lastAt = Math.max(lastAt, p.at);
        if (p.watched) watched++;
      }
      if (!watched) continue;
      const total = (s.anilist && s.anilist.episodes) || (s.num <= 1 && a.meta && a.meta.episodes) || null;
      const prev = out.get(id);
      if (prev && prev.watched >= watched) continue;
      out.set(id, {
        anilistId: +id,
        title: (s.anilist && s.anilist.title) || a.title || '',
        watched: total ? Math.min(watched, total) : watched,
        total,
        lastAt: lastAt || null,
        cover: (a.meta && a.meta.posterUrl) || null,
      });
    }
  }
  // « Ma liste » d'AniWatch : les animés pas encore commencés vont dans « À voir » (fiche de la saison 1)
  for (const a of (library && library.animes) || []) {
    if (!mylist.has(a.id) || !a.anilistId || out.has(+a.anilistId)) continue;
    out.set(+a.anilistId, {
      anilistId: +a.anilistId,
      title: a.title || '',
      watched: 0,
      total: (a.meta && a.meta.episodes) || null,
      lastAt: null,
      cover: (a.meta && a.meta.posterUrl) || null,
      planned: true,
    });
  }
  return [...out.values()];
}

function read(dirs) {
  const dir = findDataDir(dirs);
  if (!dir) return { found: false, items: [] };
  const library = readJson(path.join(dir, 'library.json'));
  const progress = readJson(path.join(dir, 'progress.json')) || {};
  const lists = readJson(path.join(dir, 'lists.json')) || {};
  return { found: !!library, dir, items: parse(library, progress, lists) };
}

/**
 * Ce que la synchronisation change dans la liste : seulement vers l'avant.
 * Jamais de recul de progression, et un animé abandonné ou en pause n'est pas touché.
 */
function plan(items, entries) {
  const byId = new Map((entries || []).map(e => [e.id, e]));
  const changes = [];
  for (const it of items) {
    const e = byId.get(it.anilistId);
    if (!e && it.planned) {
      changes.push({ id: it.anilistId, isNew: true, title: it.title, patch: { status: 'PLANNING', progress: 0 } });
      continue;
    }
    if (it.planned) continue; // déjà dans la liste AniRate : on ne touche à rien
    if (!e) {
      const done = it.total && it.watched >= it.total;
      changes.push({ id: it.anilistId, isNew: true, title: it.title, patch: { status: done ? 'COMPLETED' : 'CURRENT', progress: it.watched } });
      continue;
    }
    if (['DROPPED', 'PAUSED'].includes(e.status)) continue;
    if (e.status === 'COMPLETED') continue; // déjà terminé : une revisite se gère à la main
    if (it.watched > (e.progress || 0)) changes.push({ id: it.anilistId, isNew: false, title: it.title, patch: { progress: it.watched } });
  }
  return changes;
}

module.exports = { dataDirs, findDataDir, parse, read, plan };
