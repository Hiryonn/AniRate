'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
const on = (ch, fn) => { const h = (_e, ...a) => fn(...a); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); };

// Launcher Ednid Factory : compte, thème, présence, « Reprendre », compteurs (src/ednid-link.js)
contextBridge.exposeInMainWorld('ednid', {
  prefs: () => call('ednid:prefs'),
  account: () => call('ednid:account'),
  presence: a => call('ednid:presence', a || null),
  resume: r => call('ednid:resume', r || null),
  stat: (key, amount) => call('ednid:stat', key, amount),
  takeResume: () => call('ednid:take-resume'),
  on: (ch, cb) => {
    if (!['prefs', 'account', 'resume-open'].includes(ch)) return;
    ipcRenderer.on('ednid:' + ch, (_e, d) => cb(d));
  },
});

contextBridge.exposeInMainWorld('api', {
  getState: () => call('state:get'),
  home: () => call('anilist:home'),
  browse: (filters, page) => call('anilist:browse', filters, page),
  releases: (season, page) => call('anilist:releases', season, page),
  details: id => call('anilist:details', id),
  genres: () => call('anilist:genres'),

  saveEntry: (id, patch, media) => call('entry:save', id, patch, media || null),
  removeEntry: id => call('entry:remove', id),
  setSettings: patch => call('settings:set', patch),

  aniwatchSync: apply => call('aniwatch:sync', apply),
  cloudSync: () => call('cloud:sync'),
  friends: id => call('friends:get', id),
  friendsList: () => call('friends:list'),
  friendProfile: userId => call('friends:profile', userId),
  refreshMedia: () => call('media:refresh'),
  exportData: () => call('data:export'),
  importData: () => call('data:import'),
  openExternal: url => call('open:external', url),
  accountChanged: () => ipcRenderer.send('account:changed'),

  onListReplaced: fn => on('list:replaced', fn),
  onCloudState: fn => on('cloud:state', fn),
  onAniwatchSynced: fn => on('aniwatch:synced', fn),
  onFrenchTitles: fn => on('titles:french', fn),
});
