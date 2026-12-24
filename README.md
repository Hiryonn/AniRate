# AniRate

AniRate est le carnet d'animés d'Ednid Factory : tu notes ce que tu regardes, tu ranges tes animés (en cours, terminés, à voir, en pause, abandonnés) et ton profil se remplit de stats. Il va avec AniWatch, le lecteur d'animés de la suite : ce que tu regardes dans AniWatch avance tout seul dans ta liste.

## Lancer le logiciel

1. Installe [Node.js](https://nodejs.org) (version LTS).
2. Double-clique sur `lancer.bat`, ou dans un terminal :

```bash
npm install
npm start
```

Pour fabriquer le `.exe` (installateur + version portable) : `construire-exe.bat`, ou `npm run dist`. Le résultat arrive dans `dist/`.

## Fonctions

**Découvrir et Parcourir**
- Accueil : *Je regarde* (avec un bouton +1 pour l'épisode suivant), tendances, saison en cours, plus populaires, mieux notés.
- Recherche (titre romaji, anglais ou japonais) et filtres : genre, année, saison, format, diffusion, tri.
- *Sorties* : les prochains animés, saison par saison (celle en cours et les trois suivantes), puis « Plus tard » pour ceux sans date ou plus lointains. Date de sortie, compte à rebours, studio, genres ; classement par format ou par date, filtre « Seulement ma liste », bouton pour ajouter à sa liste.
- Clic droit ou bouton + sur une affiche : ajouter à sa liste avec un statut, sans ouvrir la fiche.

**Fiche d'un animé**
- Bannière, affiche, titres, résumé, genres, infos (format, épisodes, durée, diffusion, prochain épisode, dates, saison, studios, source, popularité).
- Ton statut, ta note et tes épisodes vus, modifiables directement.
- Onglets : aperçu (classements, animés liés, personnages et voix japonaises, équipe, bande-annonce, thèmes, recommandations, liens), personnages, équipe, stats de la communauté (statuts et notes).
- *Tes amis* : leurs statuts et notes pour cet animé (liste en ligne, voir plus bas).

**Ma liste**
- Statuts : En cours, Je revois, Terminé, En pause, Abandonné, À voir. Favoris ❤. Listes perso (« Coups de cœur 2026 »…).
- Vue tableau (regroupée par statut) ou affiches ; filtre et tri (modification, titre, note, progression, année, note moyenne).
- Éditeur complet : statut, note, épisodes vus, dates de début et de fin, nombre de revisionnages, listes, notes perso.
- Automatismes : premier épisode vu -> *En cours* ; dernier épisode -> *Terminé* (et un revisionnage de plus si tu revoyais) ; dates remplies toutes seules.
- Notation au choix dans les Réglages : sur 10 (demi-points), sur 100 ou 5 étoiles. Les notes sont gardées sur 100, changer d'échelle ne perd rien.

**Profil**
- Animés, jours regardés, note moyenne, épisodes vus, heures, terminés, avec une barre vers le prochain palier.
- Genres préférés (couleurs et barre de répartition), favoris, répartition de tes notes, statuts, formats, terminés par mois, années de sortie, détail par genre (nombre, note moyenne, temps), studios, activité récente.

**AniWatch**
- Au démarrage (réglable), AniRate lit la bibliothèque et la progression d'AniWatch (`%APPDATA%\Ednid Anime\data` ou `%APPDATA%\AniWatch\data`, sans jamais les modifier) : les épisodes vus font avancer ta progression, jamais en arrière ; un animé fini passe en *Terminé*. Les animés abandonnés ou en pause ne sont pas touchés.

**Liste en ligne (compte Ednid)**
- Lancé depuis le launcher avec ton compte, AniRate copie ta liste dans la table Supabase `anirate_entries` : elle te suit d'un PC à l'autre et tes amis voient tes notes. Tes notes perso (texte) restent sur ton PC.
- Il faut avoir exécuté une fois `supabase/anirate.sql` du dépôt `ednid-factory` (SQL Editor de Supabase). Sans lui, ou sans compte, tout marche en local.

**Données**
- Tout est dans `%APPDATA%\AniRate\data` (liste, réglages, activité). *Réglages → Exporter* fait une sauvegarde `.json`, *Importer* la fusionne (la version la plus récente de chaque animé gagne).

## Fiches d'animés

Les fiches, images et chiffres de la communauté viennent de l'[API GraphQL publique d'AniList](https://docs.anilist.co), gratuite pour un usage non commercial (90 requêtes par minute au plus). AniRate fait une requête à la fois, espacées, avec un petit cache. AniRate n'est pas lié à AniList et n'utilise pas son nom ni son logo comme marque.

## Relié au launcher Ednid Factory

`src/ednid-link.js` et `renderer/ednid-ui.js` (copies de `ednid-factory/sdk`) : compte affiché en haut à droite, thème et couleur d'accent du launcher, présence « Regarde une fiche … » chez tes amis, *Reprendre* rouvre la dernière fiche, compteur `anirate_completed`. `renderer/ednid-whatsnew.js` affiche les nouveautés au premier lancement d'une nouvelle version.

## Publier

`.github/workflows/release.yml` (modèle commun d'Ednid Factory) publie `AniRate-win.zip` à chaque tag `vX.Y.Z`. Ensuite, `publier-logiciel.bat` fait tout (le dossier `ednid-factory` doit être à côté de celui-ci). Pour la toute première version, l'entrée du catalogue doit d'abord exister (voir le README d'ednid-factory).

## Tests

`npm test` : règles de la liste, notes, paliers, stats du profil, lecture d'AniWatch, fusion de la liste en ligne.
