'use strict';
// AniRate et GameRate sur téléphone (fichier identique dans les deux logiciels) :
// des icônes aux onglets, et la touche Retour d'Android.
(() => {
  const icons = {
    home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
    search: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    releases: '<path d="M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM4 10.500h16M8.500 3.500v4M15.500 3.500v4"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    profile: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20c.8-4 3.8-6 7.5-6s6.7 2 7.5 6"/>',
    friends: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 19.500c.6-3.4 3.2-5 6.5-5s5.9 1.6 6.5 5M16 5.400a3.5 3.5 0 0 1 0 6.200M18 14.900c2 .7 3.2 2.2 3.5 4.6"/>',
  };
  for (const b of document.querySelectorAll('.nav-link')) {
    b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${icons[b.dataset.go] || ''}</svg>`);
  }
  // La barre du haut crée un cadre qui retiendrait les onglets : ils en sortent
  document.body.append(document.querySelector('.nav'));

  window.ednidRetour = () => {
    const box = document.querySelector('.lightbox');
    if (box) { box.click(); return true; }
    if ($('#modalRoot').innerHTML) { $('#modalRoot').innerHTML = ''; return true; }
    if (!$('#menu').classList.contains('hidden')) { closeMenu(); return true; }
    if (S.history.length) { back(); return true; }
    if (S.view !== 'home') { go('home', {}, false); return true; }
    return false;
  };
})();
