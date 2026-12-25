// Tests sans Electron ni réseau : node test/run.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('../src/list');
const aniwatch = require('../src/aniwatch');
const cloud = require('../src/cloud');

let n = 0;
const test = (name, fn) => { try { fn(); n++; } catch (e) { console.error('✗ ' + name); throw e; } };
const NOW = Date.UTC(2026, 11, 4, 12);
const media = (o = {}) => ({ title: 'Frieren', episodes: 28, duration: 24, genres: ['Adventure', 'Drama', 'Fantasy'], format: 'TV', year: 2023, ...o });

test('nouvelle entrée « À voir »', () => {
  const e = L.applyUpdate(null, { id: 5, status: 'PLANNING' }, media(), NOW);
  assert.strictEqual(e.id, 5); assert.strictEqual(e.status, 'PLANNING'); assert.strictEqual(e.progress, 0); assert.strictEqual(e.startedAt, null);
});
test('premier épisode -> En cours + date de début', () => {
  const e = L.applyUpdate(L.applyUpdate(null, { id: 5 }, media(), NOW), { progress: 1 }, null, NOW);
  assert.strictEqual(e.status, 'CURRENT'); assert.strictEqual(e.startedAt, '2026-12-04');
});
test('dernier épisode -> Terminé + date de fin', () => {
  let e = L.applyUpdate(null, { id: 5, status: 'CURRENT', progress: 27 }, media(), NOW);
  e = L.applyUpdate(e, { progress: 28 }, null, NOW);
  assert.strictEqual(e.status, 'COMPLETED'); assert.strictEqual(e.completedAt, '2026-12-04');
});
test('progression bornée au nombre d\'épisodes', () => {
  const e = L.applyUpdate(L.applyUpdate(null, { id: 5, status: 'CURRENT' }, media(), NOW), { status: 'CURRENT', progress: 99 }, null, NOW);
  assert.strictEqual(e.progress, 28); assert.strictEqual(e.status, 'COMPLETED', "l'éditeur renvoie le même statut : fin automatique");
  const f = L.applyUpdate(null, { id: 5, status: 'PAUSED', progress: 28 }, media(), NOW);
  assert.strictEqual(f.status, 'PAUSED', 'statut choisi explicitement : respecté');
});
test('Terminé -> progression au maximum', () => {
  const e = L.applyUpdate(null, { id: 5, status: 'COMPLETED' }, media(), NOW);
  assert.strictEqual(e.progress, 28);
});
test('revoir puis finir -> une revisite de plus', () => {
  let e = L.applyUpdate(null, { id: 5, status: 'COMPLETED' }, media(), NOW);
  e = L.applyUpdate(e, { status: 'REPEATING' }, null, NOW);
  assert.strictEqual(e.progress, 0);
  e = L.applyUpdate(e, { progress: 28 }, null, NOW);
  assert.strictEqual(e.status, 'COMPLETED'); assert.strictEqual(e.repeat, 1);
});
test('épisodes inconnus (en diffusion) : pas de fin automatique', () => {
  const e = L.applyUpdate(null, { id: 9, status: 'CURRENT', progress: 500 }, media({ episodes: null }), NOW);
  assert.strictEqual(e.progress, 500); assert.strictEqual(e.status, 'CURRENT');
});
test('note bornée et arrondie', () => {
  assert.strictEqual(L.applyUpdate(null, { id: 1, score: 140 }, media(), NOW).score, 100);
  assert.strictEqual(L.applyUpdate(null, { id: 1, score: 72.4 }, media(), NOW).score, 72);
});
test('affichage des notes', () => {
  assert.strictEqual(L.formatScore(75, '10'), '7,5');
  assert.strictEqual(L.formatScore(80, '10'), '8');
  assert.strictEqual(L.formatScore(73, '100'), '73');
  assert.strictEqual(L.formatScore(80, '5'), '★★★★☆');
  assert.strictEqual(L.formatScore(0, '10'), '');
});
test('journal', () => {
  const a = L.applyUpdate(null, { id: 5, status: 'CURRENT', progress: 2 }, media(), NOW);
  const b = L.applyUpdate(a, { progress: 5 }, null, NOW);
  assert.strictEqual(L.describe(a, b), 'A regardé les épisodes 3 à 5 de Frieren');
  assert.strictEqual(L.describe(null, L.applyUpdate(null, { id: 5 }, media(), NOW)), 'Prévoit de regarder Frieren');
  assert.strictEqual(L.describe(b, L.applyUpdate(b, { status: 'DROPPED' }, null, NOW)), "A abandonné Frieren à l'épisode 5");
  assert.strictEqual(L.describe(b, null), 'A retiré Frieren de sa liste');
});
test('repères de la barre', () => {
  const m = L.milestones(379.1);
  assert.deepStrictEqual(m.ticks, [300, 350, 400]);
  assert.ok(Math.abs(m.pct - 79.1) < 0.01);
  assert.deepStrictEqual(L.milestones(9296).ticks, [5000, 7500, 10000]);
  assert.deepStrictEqual(L.milestones(0).ticks, [0, 1, 2]);
  assert.deepStrictEqual(L.milestones(3).ticks, [2, 3, 4]);
});
test('stats du profil', () => {
  const list = [
    L.applyUpdate(null, { id: 1, status: 'COMPLETED', score: 90, favourite: true }, media({ title: 'A', episodes: 12, genres: ['Action', 'Fantasy'] }), NOW),
    L.applyUpdate(null, { id: 2, status: 'CURRENT', progress: 6, score: 70 }, media({ title: 'B', episodes: 24, genres: ['Action'], duration: 25 }), NOW),
    L.applyUpdate(null, { id: 3, status: 'PLANNING' }, media({ title: 'C', genres: ['Romance'] }), NOW),
  ];
  const s = L.stats(list, NOW);
  assert.strictEqual(s.total, 2);
  assert.strictEqual(s.planned, 1);
  assert.strictEqual(s.episodes, 18);
  assert.strictEqual(s.minutes, 12 * 24 + 6 * 25);
  assert.strictEqual(s.meanScore, 80);
  assert.strictEqual(s.genres[0].name, 'Action');
  assert.strictEqual(s.genres[0].count, 2);
  assert.ok(!s.genres.some(g => g.name === 'Romance'), 'les animés « À voir » ne comptent pas dans les genres');
  assert.strictEqual(s.favourites.length, 1);
  assert.strictEqual(s.months[11].count, 1);
  assert.strictEqual(s.scores[90], 1);
});

// ------------------------------------ AniWatch ------------------------------------
const library = {
  animes: [
    { title: 'Railgun', anilistId: 6213, meta: { episodes: 24, posterUrl: 'https://x/p.jpg' }, seasons: [
      { num: 1, anilist: { id: 6213, episodes: 3, title: 'Toaru Kagaku no Railgun' }, episodes: [{ id: 'a1', number: 1 }, { id: 'a2', number: 2 }, { id: 'a3', number: 3 }] },
      { num: 2, anilist: { id: 16049, episodes: 24, title: 'Railgun S' }, episodes: [{ id: 'b1', number: 1 }] },
      { num: 0, special: true, episodes: [{ id: 'c1', number: 1 }] },
    ] },
    { title: 'Sans fiche', anilistId: null, seasons: [{ num: 1, episodes: [{ id: 'd1', number: 1 }] }] },
  ],
};
const progress = { a1: { watched: true, at: 5 }, a2: { watched: true, at: 6 }, a3: { watched: true, at: 7 }, b1: { pos: 30, at: 8 }, c1: { watched: true }, d1: { watched: true } };
test('AniWatch : lecture des saisons reliées', () => {
  const items = aniwatch.parse(library, progress);
  assert.strictEqual(items.length, 1);
  assert.deepStrictEqual({ id: items[0].anilistId, w: items[0].watched, t: items[0].total }, { id: 6213, w: 3, t: 3 });
});
test('AniWatch : seulement vers l\'avant', () => {
  const items = [{ anilistId: 1, watched: 5, total: 12, title: 'A' }, { anilistId: 2, watched: 12, total: 12, title: 'B' }, { anilistId: 3, watched: 4, total: 12 }, { anilistId: 4, watched: 2, total: 12 }, { anilistId: 5, watched: 9, total: 12 }];
  const entries = [
    { id: 3, status: 'DROPPED', progress: 1 },
    { id: 4, status: 'CURRENT', progress: 6 },
    { id: 5, status: 'PLANNING', progress: 0 },
  ];
  const p = aniwatch.plan(items, entries);
  assert.deepStrictEqual(p.map(c => [c.id, c.isNew, c.patch]), [
    [1, true, { status: 'CURRENT', progress: 5 }],
    [2, true, { status: 'COMPLETED', progress: 12 }],
    [5, false, { progress: 9 }],
  ]);
});
test('AniWatch : dossier Ednid Anime ou AniWatch', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'anirate-'));
  assert.strictEqual(aniwatch.read(aniwatch.dataDirs(tmp)).found, false);
  const dir = path.join(tmp, 'Ednid Anime', 'data');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(library));
  fs.writeFileSync(path.join(dir, 'progress.json'), JSON.stringify(progress));
  const r = aniwatch.read(aniwatch.dataDirs(tmp));
  assert.strictEqual(r.found, true); assert.strictEqual(r.items.length, 1);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ------------------------------------ En ligne ------------------------------------
test('fusion en ligne : le plus récent gagne', () => {
  const local = [{ id: 1, status: 'CURRENT', progress: 3, updatedAt: 1000, media: { title: 'A', genres: ['Action'] } }, { id: 2, status: 'PLANNING', updatedAt: 9000 }, { id: 4, status: 'PLANNING', updatedAt: 5 }];
  const remote = [{ id: 1, status: 'COMPLETED', progress: 12, updatedAt: 50000, media: { title: 'A', cover: 'c' } }, { id: 2, status: 'PLANNING', updatedAt: 100 }, { id: 3, status: 'DROPPED', updatedAt: 7, media: { title: 'C' } }];
  const r = cloud.merge(local, remote);
  assert.deepStrictEqual(r.local.map(e => [e.id, e.status]), [[1, 'COMPLETED'], [3, 'DROPPED']]);
  assert.deepStrictEqual(r.local[0].media.genres, ['Action'], 'les infos locales de la fiche sont gardées');
  assert.deepStrictEqual(r.upload.map(e => e.id).sort(), [2, 4]);
});
test('ligne en ligne sans notes perso', () => {
  const row = cloud.toRow({ id: 1, status: 'CURRENT', score: 80, progress: 2, notes: 'secret', updatedAt: NOW, media: { title: 'A' } });
  assert.ok(!('notes' in row));
  assert.strictEqual(cloud.fromRow({ ...row, media_id: 1 }).score, 80);
});
test('notes AniRate à la place de celles d\'AniList', () => {
  const m = cloud.applyCommunity({ id: 5, averageScore: 88, popularity: 99999, rankings: [{ rank: 1 }] }, { members: 3, scored: 2, mean: 72.5, favourites: 1, scoreDistribution: [{ score: 70, amount: 1 }], statusDistribution: [{ status: 'COMPLETED', amount: 3 }] });
  assert.strictEqual(m.averageScore, 73);
  assert.strictEqual(m.scoreCount, 2);
  assert.strictEqual(m.popularity, 3);
  assert.deepStrictEqual(m.rankings, []);
  const none = cloud.applyCommunity({ id: 6, averageScore: 90, popularity: 5000, favourites: 300 }, null);
  assert.strictEqual(none.averageScore, null, 'sans vote AniRate : pas de note');
  assert.strictEqual(none.popularity, 0);
  assert.strictEqual(none.favourites, 0);
});
test('découpage des résumés à traduire', () => {
  const tr = require('../src/translate');
  const long = ('Phrase un. '.repeat(600)).trim() + '\n\nFin.';
  const c = tr.chunks(long);
  assert.ok(c.length >= 2 && c.every(x => x.length <= 4500));
  assert.notStrictEqual(tr.hash('a'), tr.hash('b'));
});
test('titres français (Wikidata) remis en forme', () => {
  const f = require('../src/frtitles');
  assert.strictEqual(f.pick({ fr: "saison 2 de L'Attaque des Titans" }), "L'Attaque des Titans, saison 2");
  assert.strictEqual(f.pick({ fr: "Les Carnets de l'apothicaire, saison 1" }), "Les Carnets de l'apothicaire");
  assert.strictEqual(f.pick({ series: 'My Hero Academia' }, { title: { romaji: 'Boku no Hero Academia 7th Season' } }), 'My Hero Academia, saison 7');
  assert.strictEqual(f.pick(undefined, {}), '');
});

test('onglet Sorties : saison en cours et suivantes', () => {
  const { nextSeasons } = require('../src/anilist');
  const s = d => nextSeasons(4, d).map(x => `${x.season} ${x.year}`);
  assert.deepStrictEqual(s(new Date(2026, 11, 24)), ['WINTER 2027', 'SPRING 2027', 'SUMMER 2027', 'FALL 2027']);
  assert.deepStrictEqual(s(new Date(2026, 9, 2)), ['FALL 2026', 'WINTER 2027', 'SPRING 2027', 'SUMMER 2027']);
});

// ------------------------------------- Mangas -------------------------------------
const mangas = require('../src/mangas');
const manga = (o = {}) => ({ type: 'MANGA', title: 'Dandadan', romaji: 'Dandadan', chapters: null, volumes: null, status: 'RELEASING', format: 'MANGA', genres: ['Action'], ...o });
test('manga : chapitres, tomes et fin automatique', () => {
  let e = L.applyUpdate(null, { id: 7, progress: 3, volumes: 1 }, manga(), NOW);
  assert.strictEqual(e.status, 'CURRENT'); assert.strictEqual(e.progress, 3); assert.strictEqual(e.volumes, 1);
  e = L.applyUpdate(e, { progress: 256 }, null, NOW);
  assert.strictEqual(e.status, 'CURRENT', 'série en cours : jamais terminée toute seule');
  e = L.applyUpdate(e, { progress: 300 }, manga({ chapters: 300, volumes: 28 }), NOW);
  assert.strictEqual(e.status, 'COMPLETED'); assert.strictEqual(e.volumes, 28);
});
test('manga : journal et stats', () => {
  const a = L.applyUpdate(null, { id: 7, status: 'CURRENT', progress: 2 }, manga(), NOW);
  assert.strictEqual(L.describe(a, L.applyUpdate(a, { progress: 5 }, null, NOW)), 'A lu les chapitres 3 à 5 de Dandadan');
  assert.strictEqual(L.describe(a, L.applyUpdate(a, { volumes: 1 }, null, NOW)), 'A lu le tome 1 de Dandadan');
  assert.strictEqual(L.describe(null, L.applyUpdate(null, { id: 7 }, manga(), NOW)), 'Prévoit de lire Dandadan');
  const s = L.stats([L.applyUpdate(a, { volumes: 4 }, null, NOW)], NOW);
  assert.deepStrictEqual([s.episodes, s.volumes, s.minutes, s.genres[0].episodes], [2, 4, 0, 2]);
});
test('manga : aller-retour en ligne, sans toucher aux lignes des animés', () => {
  const e = L.applyUpdate(null, { id: 7, status: 'CURRENT', progress: 9, volumes: 2, score: 80 }, manga(), NOW);
  const row = cloud.toRow(e);
  assert.ok(!('episodes' in row)); assert.strictEqual(row.volumes_read, 2);
  const back = cloud.fromRow({ ...row, media_id: 7 }, 'MANGA');
  assert.deepStrictEqual([L.kindOf(back), back.progress, back.volumes, back.score], ['MANGA', 9, 2, 80]);
  assert.ok(!('volumes_read' in cloud.toRow({ id: 1, status: 'CURRENT', media: media() })));
});
test('manga : numéros et dates des chapitres', () => {
  assert.deepStrictEqual(['1201-1202', '12.5', 'Oneshot', null].map(mangas.chapterNumber), [1202, 12, null, null]);
  assert.deepStrictEqual(mangas.firstDates([
    { chapter: '10', release_date: '2026-12-03' }, { chapter: '10', release_date: '2026-12-01' }, { chapter: '9', release_date: '2026-11-24' },
    { chapter: '999', release_date: '2026-12-02' }, { chapter: '8', release_date: '0000-00-00' }], 10), [[10, '2026-12-01'], [9, '2026-11-24']]);
});
test('manga : estimation seulement si le rythme est régulier', () => {
  const at = gaps => { let t = Date.UTC(2026, 11, 1); return gaps.map((g, i) => { const d = [50 - i, new Date(t).toISOString().slice(0, 10)]; t -= g * 86400000; return d; }); };
  assert.deepStrictEqual(mangas.rhythm(at([7, 7, 7, 7, 14, 7, 7, 7]), NOW), { label: 'chaque semaine', next: '2026-12-08', quiet: false });
  assert.strictEqual(mangas.rhythm(at([7, 21, 14, 7, 28, 7, 14, 7]), NOW).next, null, 'irrégulier : aucune date');
  assert.strictEqual(mangas.rhythm(at([7, 7, 7, 7, 7, 7]), Date.UTC(2026, 11, 20, 12)).next, null, 'date dépassée : on ne la montre plus');
  assert.strictEqual(mangas.rhythm(at([7, 7, 7, 7, 7, 7]), Date.UTC(2027, 3, 1, 12)).quiet, true);
  assert.strictEqual(mangas.rhythm(at([7, 7]), NOW), null);
});
test('manga : tomes français de la bonne série', () => {
  const b = (title, date, x = {}) => ({ id: 1, title, sub: '', date, publisher: 'Glénat', collection: '', ...x });
  const pick = (books, m) => mangas.pickVolumes(books, m).map(v => [v.num, v.date, v.special]);
  assert.deepStrictEqual(pick([
    b('One Piece - Édition originale - Tome 114', '02/12/2026'), b('One Piece - Édition originale - Tome 113 Coffre au trésor', '23/09/2026'),
    b('One Piece - Édition originale - Tome 113', '23/09/2026'), b('One Piece - Calendrier 2027', '07/10/2026'),
    b('One Piece Vivre Card - Saison 01 - Tome 11', '10/09/2026'), b('One Piece Party - Tome 7', '01/09/2026')], { romaji: 'ONE PIECE', format: 'MANGA' }),
  [[113, '2026-09-23', false], [114, '2026-12-02', false]]);
  assert.deepStrictEqual(pick([b("L'Atelier des Sorciers T16", '12/11/2026'), b("L'Atelier des Sorciers T06 Edition Grimoire", '12/11/2026')], { french: "L'Atelier des sorciers", format: 'MANGA' }),
    [[6, '2026-11-12', true], [16, '2026-11-12', false]]);
  assert.deepStrictEqual(pick([b('Spy x Family - Tome 17', '12/11/2026')], { romaji: 'SPY×FAMILY', format: 'MANGA' }), [[17, '2026-11-12', false]]);
});
test('manga : réponse de la BnF hors recherche refusée', () => {
  const page = o => `<script>var session = ${JSON.stringify({ NouveautesEditeursUserSession: { lastSearch: o } })};</script>`;
  const livresToDetail = { livreModel: [{ idDeclarationDlEditeur: 5, titre: 'Dandadan "T25" }', datePrevuePublication: '20/01/2027', nomEditeur: 'Crunchyroll' }] };
  assert.strictEqual(mangas.readBnf(page({ searchAction: 'RESULTATS', filters: { FULL_TEXT: 'Dandadan' }, livresToDetail }), 'Dandadan')[0].id, 5);
  assert.strictEqual(mangas.readBnf(page({ searchAction: 'NONE', filters: { FULL_TEXT: 'Dandadan' }, livresToDetail }), 'Dandadan'), null);
  assert.strictEqual(mangas.readBnf('<html>maintenance</html>', 'Dandadan'), null);
});
test('manga : bonne série chez MangaUpdates', () => {
  const r = (series_id, title, type, year) => ({ hit_title: title, record: { series_id, title, type, year } });
  const list = [r(1, 'Solo Leveling (Novel)', 'Novel', '2016'), r(2, 'Solo Leveling: Ragnarok', 'Manhwa', '2024'), r(3, 'Solo Leveling', 'Manhwa', '2018')];
  assert.strictEqual(mangas.pickSeries(list, { english: 'Solo Leveling', format: 'MANGA', year: 2018 }), 3);
  assert.strictEqual(mangas.pickSeries(list, { english: 'Solo Leveling', format: 'NOVEL', year: 2016 }), 1);
  assert.strictEqual(mangas.pickSeries(list, { english: 'Solo', format: 'MANGA' }), null);
});

console.log(`${n} tests OK`);
