# Song request

Une page web où tes collègues cherchent un titre et l'ajoutent à une file d'attente commune. La musique sort **dans le navigateur de chacun**, au même moment pour tout le monde : pas de compte, pas d'enceinte à brancher.

<img src="docs/screenshot.png" alt="Aperçu : titre en cours avec le bouton pour l'écouter, le vote pour le passer et les réactions, recherche et playlists à gauche, file d'attente à droite, et les avatars des personnes en ligne en bas de l'écran" width="720">

Les titres viennent de YouTube, par [Lavalink](https://lavalink.dev) et son [plugin YouTube](https://github.com/lavalink-devs/youtube-source). La page tourne dans trois conteneurs :

| Conteneur | Dossier | Rôle |
| --- | --- | --- |
| La page | `.` | Sert la page, tient la file d'attente et relaie le son aux navigateurs |
| Lavalink | `lavalink/` | Cherche les titres et récupère leur son chez YouTube |
| Cipher | `cipher/` | Calcule pour Lavalink les adresses que YouTube brouille ([yt-cipher](https://github.com/kikkia/yt-cipher)) |

Seule la page est ouverte aux visiteurs. Lavalink et Cipher ne parlent qu'entre eux et avec elle.

## Lancer sur ton ordinateur

Il te faut [Docker](https://www.docker.com) et [Node.js](https://nodejs.org) 20.12 ou plus récent.

1. Récupère ce repo avec `git clone https://github.com/ArthurBlr/spotify-song-request.git`.
2. Copie `.env.example` en `.env` et choisis ton `ACCESS_CODE`, le code que tu donneras à tes collègues.
3. Dans le dossier, lance :

   ```sh
   npm start
   ```

La première fois, Docker construit les trois images : compte quelques minutes. Le terminal affiche ensuite le lien :

```
Song request est prêt.
  Sur cet ordinateur : http://localhost:3000/?code=4821
  Pour tes collègues : la même adresse, avec le nom ou l'adresse IP de cet ordinateur à la place de localhost.
Le lecteur de musique répond (Lavalink 4.3.0).
```

À savoir :

- `Ctrl+C` arrête les trois conteneurs. La file d'attente repart alors de zéro, sauf avec une base Redis (voir « Garder la salle d'un redémarrage à l'autre »).
- `npm start` récupère la dernière version du repo avant de démarrer, sauf si tu as modifié des fichiers du dossier. Ton `.env` est gardé.
- Tes collègues doivent être sur le même réseau que toi, et ton pare-feu doit laisser entrer les connexions vers Docker.

## Héberger la page

Il te faut un hébergeur d'images Docker où trois applications peuvent se parler. Les étapes ci-dessous sont celles d'[Arkya](https://arkya.gg), hébergeur français ; ailleurs, le principe est le même.

**1. Créer trois applications dans le même projet**, une par dossier :

| Application | Dossier à construire | Mémoire à prévoir |
| --- | --- | --- |
| `song-request` | `.` | 256 Mo |
| `lavalink` | `lavalink/` | 512 Mo |
| `cipher` | `cipher/` | 256 Mo |

**2. Construire et envoyer les images.** L'onglet **Versions** de chaque application donne les commandes `docker login` et `docker push` avec ses identifiants. Chez Arkya, les images se construisent pour `linux/amd64` :

```sh
docker build --platform linux/amd64 -t ADRESSE-DE-L-IMAGE:1 lavalink/
docker push ADRESSE-DE-L-IMAGE:1
```

Puis **Mettre en service** dans l'onglet **Versions**. Fais de même pour `cipher/` et pour `.`.

**3. Renseigner les variables** de chaque application. Choisis deux mots de passe longs, au hasard : ce sont eux qui ferment Lavalink et Cipher au reste du monde.

| Application | Variable | Valeur |
| --- | --- | --- |
| `cipher` | `API_TOKEN` | Le mot de passe de Cipher |
| `lavalink` | `LAVALINK_PASSWORD` | Le mot de passe de Lavalink |
| `lavalink` | `CIPHER_URL` | L'adresse de Cipher dans le projet : `http://${cipher.URL}` chez Arkya |
| `lavalink` | `CIPHER_PASSWORD` | Le mot de passe de Cipher |
| `song-request` | `LAVALINK_URL` | L'adresse de Lavalink dans le projet : `http://${lavalink.URL}` chez Arkya |
| `song-request` | `LAVALINK_PASSWORD` | Le mot de passe de Lavalink |
| `song-request` | `PUBLIC_URL` | L'adresse de ta page, sans `/` à la fin |
| `song-request` | `ACCESS_CODE` | Un code de ton choix, à donner aux personnes autorisées à demander des titres |
| `song-request` | `SECRET` | Une longue suite de caractères au hasard, pour que les visiteurs gardent leur place d'un redémarrage à l'autre |
| `song-request` | `REDIS_URL` | Facultatif : la base Redis où garder la salle d'un redémarrage à l'autre (voir plus bas) |

Le lien à partager est `https://TON-ADRESSE/?code=TON_CODE`.

À savoir :

- Garde un seul exemplaire de la page et pas de mise en veille : la file d'attente et le titre en cours sont dans la mémoire du serveur. Sans base Redis, ils repartent de zéro à chaque déploiement ou redémarrage.
- La page garde une connexion ouverte vers le serveur (`/api/events`), pour que les sons et les réactions arrivent chez les autres aussitôt. Le proxy de l'hébergeur doit la laisser passer telle quelle : la page lui demande de ne rien mettre en mémoire tampon (`X-Accel-Buffering: no`, `Cache-Control: no-transform`). S'il la retient quand même, rien ne casse : tout arrive comme avant, en 15 secondes au plus.
- Les trois images tournent sans rien écrire sur le disque, sous n'importe quel compte utilisateur : c'est ce que demandent la plupart des hébergeurs.
- YouTube refuse parfois les demandes qui viennent d'un centre de données. Si la recherche marche mais qu'aucun titre ne démarre, vois « Quand la musique ne démarre plus ».
- `/api/health` dit si la page va bien, sans code d'accès : `200` quand elle fait son travail, `503` quand un réglage manque, quand le son du titre suivant n'arrive plus depuis deux minutes environ (Lavalink ou YouTube), quand Redis ne prend plus d'écriture depuis deux minutes, ou quand aucune copie de secours n'a pu être faite depuis deux jours. La réponse le détaille (`music`, `saved`, `copy`, `settings`), et `since` donne l'heure de démarrage du serveur : elle change quand une nouvelle version est en service. Un hébergeur relance un serveur qui s'arrête, pas un serveur qui répond mal : `.github/workflows/watch.yml` pose la question toutes les demi-heures depuis GitHub, dès que l'adresse de la page est dans la variable `SITE_URL` du dépôt, et GitHub t'écrit quand la réponse n'est pas bonne.

## Garder la salle d'un redémarrage à l'autre

Sans réglage, tout vit dans la mémoire du serveur : un déploiement, un redémarrage ou une panne vident la salle. Avec une base Redis, la page y écrit ce qui compte, et le relit en démarrant, avant de répondre à qui que ce soit.

**Ce qui est gardé** : la file d'attente, avec qui a demandé chaque titre ; le titre en cours, qui reprend là où il en était dès que son son est revenu de Lavalink (quelques secondes), en pause s'il l'était ; les playlists, celle qui joue en fond et ce qu'il lui reste à jouer ; le compte des titres et les voyages, donc le lieu du décor ; le journal, le chat, la prison et les votes en cours ; l'arrière-salle du cuistot : qui y entre et jusqu'à quand, les mauvaises réponses et les attentes ; les liens personnels, le mode de la salle et l'activité notée pour l'admin (voir « Un lien par personne »). Les heures sont gardées telles quelles : une peine de prison ou un accès qui a pris fin pendant l'arrêt ne revient pas.

**Ce qui ne l'est pas** : qui est en ligne et les avatars (chaque navigateur renvoie le sien à son rafraîchissement suivant), ce que font les personnages et les sons de la boîte (ils ne vivent que 20 secondes), les attentes entre deux sons, les plafonds par adresse, le son des titres et les pochettes, qui se récupèrent comme d'habitude.

**Le réglage** : `REDIS_URL`, de la forme `redis://:MOT_DE_PASSE@hôte:6379`, ou `redis://utilisateur:mot-de-passe@hôte:port/base`, ou `rediss://…` pour une connexion chiffrée. Les morceaux peuvent aussi se donner un par un : `REDIS_HOST`, `REDIS_PORT`, `REDIS_USER`, `REDIS_PASSWORD`, `REDIS_DB`. Garde aussi un `SECRET` fixe : sans lui, chaque visiteur redevient un inconnu au redémarrage, et la prison comme l'arrière-salle ne le reconnaissent plus.

Chez Arkya, ajoute au projet une base de données **Redis** : la plus petite taille suffit. Note son mot de passe, affiché une seule fois. Dans les variables de `song-request`, ajoute, avec le nom de ta base à la place de `ma-base` :

```dotenv
REDIS_URL=redis://:MOT_DE_PASSE@${ma-base.URL}
```

Marque-la comme secrète. La base n'est joignable que depuis les applications du projet ; Redis n'y a pas d'utilisateur, seulement ce mot de passe.

À savoir :

- Chaque partie de la salle a sa clé dans Redis (`sr:lineup`, `sr:playlists`, `sr:room`, `sr:secret`, `sr:people` dès qu'un lien personnel a été créé ou le mode changé, `sr:wardrobe` dès qu'un objet d'avatar a été trouvé, `sr:purse` dès que quelqu'un a joué des jetons, et `sr:board` dès que l'admin a ajouté un son). L'activité notée pour l'admin est une liste à part, `sr:activity`. Elle est écrite un quart de seconde après un changement, au plus une fois par seconde, puis une dernière fois quand l'hébergeur arrête la page. La file l'est aussi toutes les 5 secondes pendant qu'un titre joue. Un arrêt brutal perd au plus la dernière seconde, et le titre en cours reprend quelques secondes avant où il en était.
- Une salle bien remplie pèse quelques dizaines de kilo-octets, plus environ 200 octets par titre de playlist : la plus petite base suffit largement. Mesuré dans une salle très active (huit personnes, un message toutes les 4 secondes, des pauses, des voyages) : une trentaine d'écritures par minute.
- La page n'attend jamais Redis. S'il ne répond pas dans les 3 secondes au démarrage, la salle démarre vide, le journal du serveur le dit, et la page réessaie en fond ; elle n'écrit rien avant d'avoir relu la sauvegarde, pour ne pas l'écraser. Quand il répond enfin, ce qui n'a pas bougé entre-temps revient ; ce qui a déjà changé garde son état du moment.
- S'il tombe en route, la salle continue en mémoire, et tout est réécrit dès qu'il revient, au cas où il aurait perdu ses données. Le journal du serveur en dit une ligne à chaque changement d'état, pas plus, sans jamais montrer le mot de passe. La fenêtre **Admin** l'affiche aussi : « Sauvegarde : active », « en attente » ou « désactivée ».
- Pendant une mise en service, l'ancienne version tourne encore quelques secondes à côté de la nouvelle : ce qui s'y passe alors est perdu.
- Sur ton ordinateur, `REDIS_URL` dans `.env` est passée à la page ; `compose.yaml` ne lance pas de Redis.

## Garder une copie de la salle ailleurs

Redis garde la salle d'un redémarrage à l'autre. Le jour où c'est Redis qui est perdu, vidé ou abîmé, il ne reste rien : les liens personnels, ce que chacun possède, les playlists, les sons de l'admin. Avec un bucket chez un stockage compatible S3, la page y dépose une copie de tout cela une fois par jour, et sait la remettre.

1. Crée un bucket et une clé d'accès chez ton hébergeur, ou ailleurs. Chez Arkya : `ark bucket create "Copies de la salle"`, puis `ark bucket keys <nom> create --label song-request`. Le secret n'est montré qu'une fois.
2. Donne à la page `BACKUP_ENDPOINT` (chez Arkya, `https://s3.arkya.gg`), `BACKUP_BUCKET`, `BACKUP_KEY_ID` et `BACKUP_SECRET`, puis relance-la.

Ce qui se passe ensuite :

- La première copie part une minute après le démarrage, puis une par jour, à peu près à la même heure, quels que soient les redémarrages entre-temps. Chacune est un fichier `salle/2026-12-14T03-00-00Z.json.gz` : la date et l'heure de la copie, en temps universel.
- Les 30 dernières sont gardées (`BACKUP_KEEP`), les plus anciennes supprimées. Une copie pèse quelques kilo-octets, plus les sons de l'admin : une dizaine de méga-octets au pire.
- Le journal du serveur dit chaque copie faite, et pourquoi une copie n'a pas pu l'être. La fenêtre **Admin**, onglet **Salle**, montre la date de la dernière à la ligne **Copie de secours**, « en échec » quand le stockage refuse ou ne répond pas, et « en retard » après deux jours sans copie.
- Rien n'est copié tant que Redis est réglé mais n'a pas rendu la salle : une salle vide ne passe pas pour la dernière copie.
- Une copie contient ce que la salle contient, liens personnels compris : garde le bucket privé.

**Remettre une copie.** Donne à la page `BACKUP_RESTORE` avec le nom de la copie, comme `salle/2026-12-14T03-00-00Z.json.gz`, et relance-la : elle la lit avant de répondre à qui que ce soit, à la place de ce que Redis contient, puis l'écrit dans Redis. Le journal dit ce qui est revenu. L'historique de l'admin ne revient que s'il n'y en a plus. Retire ensuite `BACKUP_RESTORE` : tant qu'il reste, Redis se souvient que cette copie-là a déjà été remise et la page ne la remet pas une seconde fois, mais sans Redis du tout elle reviendrait à chaque démarrage. Tant que Redis est réglé et ne répond pas, rien n'est remis.

## Un lien par personne

L'admin peut donner à chaque collègue un lien à lui, pour savoir qui fait quoi et, s'il le veut, réserver la salle à ceux qui en ont un.

**Mettre en place**

1. Dans la fenêtre **Admin** (**Options › Admin**), onglet **Accès**, ouvre **👥 Accès et activité**.
2. Tape le prénom d'un collègue, puis **Ajouter** : la page affiche son lien, une seule fois. **Copier**, et envoie-le-lui, à lui seul, en message privé. Qui ouvre ce lien entre à son nom : il peut l'ouvrir sur son ordinateur et sur son téléphone.
3. À sa première visite, la page lui propose ce prénom comme pseudo ; il peut en choisir un autre. Les autres ne voient que son pseudo. Toi seul vois son prénom à côté, dans ta fenêtre **Admin**, le journal et le chat : « JojoLeBG (Jordan) ».
4. Quand chacun a son lien, **🔒 Sur invitation**, dans l'onglet **Accès** de la fenêtre **Admin**. La page demande confirmation, et dit combien de personnes ont un lien et combien de personnes en ligne n'ont ni lien ni code VIP : celles-là passent en invité. **🔓 Rouvrir à tous** revient en arrière.

Tant que la salle est **ouverte à tous**, ce qui est le cas au départ, rien ne change pour personne : avec ou sans lien, chacun fait tout, et les liens servent seulement à savoir qui est qui. **Sur invitation**, seuls ceux entrés avec leur lien, ceux qui ont un code VIP, et l'admin, agissent. Les autres sont des **invités** : ils voient tout et entendent la musique, une ligne en haut de la page leur dit de demander leur lien à l'admin, et les boutons qu'ils ne peuvent pas utiliser sont rangés ou éteints. Ils n'ont pas de personnage, ne votent pas, et sont comptés à part : « 5 personnes en ligne + 2 invités ».

**Gérer** : dans la même fenêtre, chaque personne a ses boutons, et la carte dit combien de liens elle a. **Ajouter un lien** lui en donne un de plus, affiché une seule fois, quand il lui en faut un autre (un appareil de plus, un message perdu) : ses autres liens marchent toujours, et ses navigateurs déjà entrés restent entrés. Quel que soit le lien ouvert, ce qu'elle fait est noté à son nom. 10 liens au plus par personne : arrivé là, le bouton s'éteint, et la carte dit de remplacer ses liens pour lui en donner un autre. **Remplacer ses liens** les annule tous et lui en donne un nouveau : ses navigateurs déjà entrés doivent l'ouvrir (à faire si un lien a circulé). **Renommer**. **Retirer l'accès** : ses navigateurs le perdent à leur requête suivante, et la page le leur dit ; **Rétablir** le rend. **Supprimer** efface ses liens et ses comptes.

**À savoir**

- Garde un `SECRET` fixe : sans lui, chacun doit rouvrir son lien après chaque redémarrage. Sans base Redis, la liste, les liens et l'activité vivent en mémoire et s'effacent au redémarrage ; la fenêtre le dit.
- Au démarrage, tant que la sauvegarde n'est pas relue, la salle reste ouverte à tous : un lien ouvert à ce moment est vérifié dès qu'elle l'est, et rien ne peut être changé d'ici là.
- Un code VIP vaut une invitation : sur invitation, qui a un code VIP agit, avec ou sans lien, sans ligne d'invité ni place parmi les invités. Sans lien, ce qu'il fait est noté sous son pseudo, à personne. **Accès et activité** dit combien de personnes en ligne ont un code VIP sans lien.
- Une adresse IP qui ouvre 20 mauvais liens n'est plus écoutée pendant 10 minutes. C'est plus large que pour le code admin, parce qu'au bureau tout le monde partage souvent la même adresse : les navigateurs déjà entrés n'en souffrent pas, mais personne ne peut ouvrir son lien pendant ces 10 minutes.

**Ce qui est noté, et qui le voit**

Seul l'admin le voit, dans **Accès et activité**. Les autres, et les personnes elles-mêmes, n'y ont pas accès.

- Pour chaque personne : le prénom donné par l'admin, combien de liens elle a, quand elle est passée la dernière fois, combien de navigateurs sont entrés avec ses liens, et, jour par jour : titres demandés, votes pour passer, messages, réactions, sons, et temps passé la page ouverte à l'écran (approximatif). La fenêtre montre aujourd'hui et les 7 derniers jours ; ces comptes sont gardés 30 jours.
- L'activité de la salle : qui entre (une ligne par visite, pas à chaque rafraîchissement), demande, retire ou vote pour passer un titre, met en pause ou relance, emmène la salle ailleurs, ajoute, lance, arrête ou supprime une playlist, vote pour la prison ou y part, descend dans l'arrière-salle du cuistot ; et ce que fait l'admin. Chaque ligne dit l'heure, la personne et son pseudo du moment, et le titre, le lieu ou la playlist. Ce que font ceux qui n'ont pas de lien est noté aussi, avec leur pseudo. Rien n'est noté tant que l'admin n'a donné de lien à personne. 5 000 lignes au plus, et rien de plus vieux que 30 jours n'est montré. La fenêtre se filtre par personne.
- Le texte des messages, les réactions et les sons ne sont pas notés : ils sont seulement comptés. Le chat garde ses 50 derniers messages, comme avant.
- Le code d'un lien n'est écrit nulle part : le serveur n'en garde que l'empreinte.

## Utilisation

- Demande un titre : la musique démarre. Quand la file est vide, c'est le silence jusqu'à la prochaine demande, sauf si une playlist joue en fond (voir plus bas).
- Le bouton **▶ Écouter** fait sortir la musique dans ton navigateur, au même endroit du titre que chez les autres. Il faut appuyer une fois : les navigateurs ne laissent pas une page faire du bruit toute seule. Le choix est retenu pour la prochaine visite. **🔇 Couper** l'arrête chez toi seulement.
- Les boutons **−** et **+** règlent le volume de ton navigateur, pas celui des autres. Sur iPhone et iPad, la page ne les montre pas : le volume s'y règle avec les boutons de l'appareil.
- Partage le lien avec le code. Le navigateur de chacun le retient après la première visite. Tu peux aussi donner l'adresse et le code séparément.
- Dans la recherche, on peut taper un titre, un artiste, ou coller un lien YouTube. La recherche part à l'envoi du champ (Entrée), pas à chaque lettre. Les directs et les titres de plus de 12 minutes sont laissés de côté.
- Sous le titre en cours, une barre montre où en est la lecture. La page passe au titre suivant dès que celui-ci se termine.
- La file d'attente a son propre volet : à côté de la recherche sur un écran large, dans un onglet sur téléphone. Elle liste les titres demandés, dans l'ordre où ils passeront.
- Une croix ✕ retire un titre de la file. Tout le monde peut retirer n'importe quel titre. Celui qui passe, il faut voter pour le passer.
- Demander un titre déjà dans la file le fait remonter en tête.
- Les **playlists** partagent le champ de la recherche. Colle le lien d'une playlist ou d'un album YouTube, YouTube Music, Spotify, Deezer ou Apple Music dans le champ, puis valide : elle rejoint la liste, que tout le monde voit sous le champ tant qu'il n'y a pas de recherche en cours (le bouton **← Playlists** y revient depuis les résultats). Elle doit être publique. Coller le même lien une seconde fois la met à jour. Un lien de vidéo YouTube qui porte aussi `list=` reste un titre ; pour la playlist, colle son lien `/playlist?list=`.
- **Lancer** fait d'une playlist la musique de fond : ses titres passent au hasard dès que la file est vide, et tous une fois avant qu'un seul repasse. Un titre entendu ne revient pas avant qu'au moins la moitié de la playlist soit passée, même si c'est quelqu'un qui l'avait demandé, s'il est aussi dans une autre playlist, ou si la playlist a été arrêtée puis relancée. Un titre demandé passe toujours avant eux. Une seule playlist joue à la fois ; **Arrêter** la coupe à la fin du titre en cours. Tout le monde peut lancer et arrêter.
- La file montre les six prochains titres de la playlist, derrière les titres demandés : ils portent son nom à la place d'un avatar. La croix ✕ en retire un, et la playlist en ajoute un autre à la suite.
- Supprimer une playlist est réservé à qui détient un code VIP : une croix ✕ apparaît alors à côté de chacune.
- Le bouton **Passer** sert à voter pour passer le titre en cours. Il est passé dès que plus de la moitié des personnes en ligne ont voté : 2 votes pour 3 personnes, 3 pour 4. Quand on est seul sur la page, un vote suffit. Le prochain titre demandé passe alors tout de suite.
- Le bouton **Pause** met la musique en pause, **Reprendre** la relance. Tout le monde peut s'en servir, sans vote ni attente.
- Dans la file d'attente, chaque titre demandé depuis la page porte l'avatar et le pseudo de la personne qui l'a ajouté. Quand il passe, son pseudo s'affiche sous le titre, et son personnage grossit un peu et passe sous le projecteur, un disque au-dessus de la tête, le temps du morceau. La foule applaudit à la fin.
- Le décor derrière la page change à chaque nouveau titre. Ce sont seize lieux d'une même mégapole et de ses alentours, chacun à son heure : une voie rapide qui entre en ville, une laverie et son pressing, une jetée et sa grande roue face au port, un ring où boxent deux robots au fond d'un parking, un carrefour de nuit au pied des tours, une salle de jeux avec arcade, piste de danse et bowling, une piscine sur un toit, un comptoir de nouilles, un avant-poste minier sur une lune, un quai de métro, un cinéma en plein air dans le désert, une radio pirate, un atelier où des robots réparent des voitures, une piste de ski, une serre, puis un temple à l'aube et sa statue géante. Un tube de lumière traverse l'écran et dessine le nouveau lieu. Chaque lieu ou presque annonce le prochain titre demandé : des panneaux sur la route, l'écran du cinéma, le tableau du ring, l'ardoise du restaurant. Quand la musique est en pause, le décor se met au repos : la voiture freine, les enseignes s'éteignent.
- Le bouton **Carte**, en haut de la page, ouvre la carte de la mégapole : la baie et son port, la voie rapide, les tours derrière la muraille, le désert et la montagne au-dehors, la lune dans un coin du ciel. Chacun des seize lieux y est une épingle, et celui où l'on se trouve brille. Certains lieux n'y apparaissent qu'une fois trouvés. Choisir un lieu, puis **Y aller**, emmène toute la salle là-bas, sur l'écran de chacun ; le décor continue ensuite de là, d'un lieu au suivant à chaque titre. Après un voyage, personne ne peut en lancer un autre pendant 2 minutes : la carte affiche le temps qui reste. L'admin n'attend pas, et ses voyages font attendre les autres comme ceux de tout le monde. Depuis la prison, la carte se regarde sans servir. Chaque voyage s'inscrit au journal.
- Le bouton **Jeux**, à côté, ouvre les jeux de la salle : une partie à la fois, que tout le monde peut regarder en direct. Le premier est le **Duel**, à deux. **Lancer un duel** ouvre un défi, et un point s'allume sur le bouton **Jeux** des autres : le premier qui appuie sur **Relever le défi** joue contre toi. Sur une grille de 6 cases sur 6, chacun pose à son tour un jeton sur la case libre de son choix ; le premier qui en aligne 4, en ligne, en colonne ou en diagonale, gagne. Une grille pleine sans alignement fait match nul. Celui qui a lancé le défi commence, et chacun a 45 secondes par coup : passé ce délai, il perd la partie. Le point du bouton s'allume aussi quand c'est à toi de jouer, fenêtre fermée.
- La **Bataille navale** se joue aussi à deux, avec **Lancer une bataille**. Chacun a une grille de 8 cases sur 8 et une flotte de cinq navires, de 4, 3, 3, 2 et 2 cases, en ligne droite, qui peuvent se toucher mais pas se chevaucher. Chacun place d'abord sa flotte, celui qui a lancé la bataille en premier : la page en propose une au hasard, **Mélanger** en tire une autre, **Prêt** la met à l'eau. Puis chacun tire à son tour sur une case de la grille de l'autre : touché, on rejoue ; dans l'eau, la main passe. Un navire touché sur toutes ses cases est coulé, et le premier qui coule toute la flotte de l'autre gagne. Chacun voit sa propre flotte et, chez l'autre, ses tirs et les navires coulés ; le public voit les deux grilles, les tirs et les navires coulés, jamais un navire à flot. À la fin, toutes les flottes se dévoilent. Une minute par coup, pour placer sa flotte comme pour tirer. La grille de tir se joue au clavier comme celle du duel, et la page dit en toutes lettres ce que fait chaque tir.
- Pendant une partie, **Abandonner** donne la victoire à l'autre, et **Annuler** retire un défi que personne n'a encore relevé. À la fin, **Rejouer** relance un défi (les deux joueurs ont quelques secondes avant les autres pour leur revanche) et **Quitter** libère la table, qui se libère aussi toute seule quelques minutes après. La grille du duel se joue au clavier : les flèches pour choisir la case, Entrée pour poser son jeton. Un invité, ou quelqu'un en prison, regarde sans jouer ; l'admin peut vider la table.
- Le bouton **Décor**, en haut de la page, range la page et ne laisse que le décor, les personnages et le titre en cours, en grand : pratique pour un écran qui reste allumé. Échap ou un clic sur le décor pour revenir ; le choix est gardé dans le navigateur.
- La page s'installe comme une application, avec son icône sur l'écran d'accueil et sans la barre du navigateur. Sur ordinateur et sur Android, avec Chrome ou Edge, un bouton **Installer l'app** apparaît en haut de la page (ou l'icône d'installation dans la barre d'adresse). Sur iPhone, dans Safari : **Partager** puis **Sur l'écran d'accueil**. L'application suit la page en ligne : une nouvelle version s'y montre dès le lancement suivant. Sans réseau, elle s'ouvre quand même et dit qu'elle ne joint pas le serveur. Il faut une adresse en HTTPS, ce qui est le cas chez un hébergeur ; sur le réseau du bureau en `http://`, l'installation n'est pas proposée.
- Avec un lien personnel, l'application installée sur iPhone ne te reconnaît pas d'elle-même : elle ne partage rien avec Safari, et un lien ne s'ouvre pas dedans. Copie ton lien, ouvre l'application, puis **Options** > **Mon lien personnel** (ou **J'ai mon lien** sur la ligne d'invité) et colle-le. C'est à faire une fois : l'application s'en souvient ensuite.
- Le décor répond à ce que font les gens : un feu d'artifice quand plusieurs personnes envoient 🔥 en même temps, des gyrophares quand quelqu'un part en prison, une étoile filante quand un titre est ajouté. Rien de tout cela ne joue quand l'onglet est caché, ni pour les personnes qui demandent moins d'animations.
- Sur ton ordinateur (adresse en `localhost`), un bouton **Décor suivant** fait défiler les lieux, et `?place=sea` dans l'adresse (ou `grid`, `laundry`, `pit`, `street`, `gamehall`, `roof`, `noodles`, `space`, `metro`, `desert`, `radio`, `garage`, `ski`, `greenhouse`, `temple`) en garde un seul.
- Le cuistot du comptoir à nouilles a une question pour les curieux.
- Quelques détails des décors se cliquent : à toi de les trouver.
- Le nombre de personnes en ligne s'affiche en haut de la page. Il compte les navigateurs où la page est ouverte et visible.
- Chaque personne en ligne a un petit personnage qui se promène en bas de l'écran, et qui danse quand la musique tourne. Le bouton **Mon avatar** sert à choisir son style (contours néon ou pixels), sa couleur, sa forme, un accessoire et un pseudo. Au départ, chacun a le choix entre trois couleurs (rose, cyan, jaune), deux formes (rond, robot) et deux accessoires (rien, casque audio) ; les autres couleurs (orange, violet, vert, bleu, blanc), formes (fantôme, chat, ours) et accessoires (lunettes noires, chapeau, antennes, nœud papillon) se gagnent (voir plus bas). Un personnage qui n'a pas encore été choisi est tiré parmi les choix de départ. Le pseudo est visible par tous ceux qui ont la page ouverte.
- À la première visite, une fenêtre demande un pseudo avant tout le reste, et ne se ferme pas sans : de 1 à 16 caractères, pas seulement des espaces. Il rejoint l'avatar, comme s'il avait été tapé dans **Mon avatar**, où il se change ensuite. Un navigateur qui a déjà un pseudo ne voit rien.
- Le **Chat** est pour toute la salle : sur un écran large, le bouton **Chat**, en bas à gauche de l'écran, ouvre son volet par-dessus la page et le referme (ouvert d'office quand l'écran a la place à côté de la page) ; sur téléphone, il a son onglet. Chaque message porte le pseudo de son auteur, dans la couleur de son avatar, et l'heure ; les siens sont éclairés d'un trait vert, ceux de l'admin portent la mention **admin**. Un message tient sur une ligne de 200 caractères au plus, en texte brut. Les autres le lisent aussitôt, et le personnage de l'auteur le dit quelques secondes dans une bulle. La liste suit le dernier message, sauf quand on est remonté lire plus haut. Quand quelqu'un écrit pendant que le chat n'est pas à l'écran, le bouton compte les messages à lire, et sur téléphone un point vert s'allume sur l'onglet **Chat**. Pas de bruitage. Il faut un pseudo pour écrire.
- Un clic sur le personnage de quelqu'un d'autre permet de lui envoyer un 👏 ou un ❤️, qui vole du tien jusqu'au sien, ou de voter pour l'envoyer en prison. Quand il passe devant un bouton, le clic va au bouton.
- Le même clic propose un **Tope-là**. Une main se lève au-dessus de ton personnage, pour tout le monde, et la personne choisie le voit aussitôt, au-dessus des personnages : « Alice te propose un tope-là », avec un bouton **Tope !**. Elle a 20 secondes pour taper, sur ce bouton ou d'un clic sur ton personnage, entouré d'un anneau sur son écran. Les deux personnages se rejoignent alors, tapent dans la main l'un de l'autre et repartent, sur l'écran de chacun. Rien à refuser : sans réponse, la main redescend. Deux personnes qui se proposent un tope-là en même temps topent aussitôt. Un tope-là à la fois, et 45 secondes entre deux à la même personne ; un invité, ou quelqu'un en prison, regarde sans toper. Pour qui demande moins d'animations, personne ne bouge : les deux le disent dans une bulle.
- Le même clic propose aussi **Défier…**, qui déplie les jeux de la salle : **Défier en duel**, **Défier à la bataille navale**. La partie s'ouvre à la table pour cette personne seule, et ta fenêtre des jeux s'ouvre dessus, comme après **Lancer un duel**. Elle le voit aussitôt, comme un tope-là : « Alice te défie en duel », avec un bouton **Relever** et le temps qui reste, et le point du bouton **Jeux** s'allume chez elle seule. **Relever**, ou un clic sur ton personnage, l'assoit à la table et ouvre la partie. Les autres lisent dans la fenêtre des jeux « Alice défie Bob en duel », et ne peuvent pas prendre la place. Elle a une minute : passé ce délai, la table se libère, et chacun des deux en est prévenu d'un mot ; de même si l'un des deux quitte la page ou part en prison, et **Annuler** retire le défi. Tant que la table est prise, le choix le dit (**Table prise**) et ne fait rien. 90 secondes entre deux défis à la même personne, sauf quand le dernier a été relevé ; un invité, ou quelqu'un en prison, ne défie personne et n'est défié par personne.
- La prison : quand plus de la moitié des personnes en ligne ont voté contre quelqu'un, et au moins deux, son personnage passe 10 minutes derrière les barreaux, à gauche de l'écran. Pendant ce temps il voit et entend tout, et ne touche à rien : ni demande, ni vote, ni pause, ni réaction, ni son. Un vote compte 5 minutes, et le compteur s'affiche au-dessus de la tête de la personne visée.
- La page fait des bruitages : une sirène de police quand quelqu'un part en prison, un trombone triste pour un vote pour passer, un souffle quand un titre remonte en tête, une corne de brume quand plusieurs personnes envoient un 🔥 en même temps. Ils sortent des ordinateurs et téléphones où la page est ouverte et visible, que la musique y soit écoutée ou non, et seulement une fois qu'on a touché la page : c'est une règle des navigateurs. Le bouton 🔊 en haut de la page les coupe pour ce navigateur, ceux de la boîte à sons compris.
- La **boîte à sons** a son propre volet : à côté du titre en cours sur un grand écran, sous la recherche quand l'écran est moins haut, dans l'onglet **Sons** sur téléphone. Elle ne contient que les sons ajoutés par l'admin, et le dit tant qu'il n'y en a aucun. Un appui, et toute la salle l'entend : chez chacun, le bouton s'allume aux couleurs de qui l'a joué, avec son personnage dans un coin, et ce personnage annonce le son dans une bulle. Les autres l'entendent aussitôt, comme ils voient les réactions. Tous les sons sortent aussi forts les uns que les autres, juste au-dessus de la musique, et suivent le volume réglé dans chaque navigateur avec **−** et **+**, même quand la musique n'y est pas écoutée ; à 0 %, ils se taisent.
- L'admin **ajoute les sons** de la boîte dans l'onglet **Sons** de sa fenêtre **Admin** : un fichier MP3, M4A, OGG, WAV, WEBM ou FLAC de 8 secondes et 300 Ko au plus, avec un nom et un emoji. La page l'écoute avant de l'envoyer, et le serveur vérifie lui-même que c'est bien un son. Il apparaît aussitôt dans la boîte de tout le monde. L'admin peut l'écouter, le renommer, changer son emoji, le déplacer ou le retirer. 24 sons au plus. Ils sont gardés avec la salle, dans Redis (`sr:board`).
- Qui détient un code VIP (voir « Comment c'est fait ») joue les sons de la boîte sans attendre entre deux.
- Le **propriétaire** de la page, l'admin du premier code admin, est le seul à porter une couronne dorée au-dessus de son personnage, que tout le monde voit ; l'accessoire **Couronne** est aussi à lui seul.
- Les **liens personnels** : l'admin peut donner à chacun un lien à lui, et réserver la salle à ceux qui en ont un. Sans lien ni code VIP, on regarde et on écoute. Voir « Un lien par personne ».
- L'**admin** est qui détient un code admin (voir « Comment c'est fait ») : il a tous les pouvoirs du code VIP, et ne passe par aucun vote ni aucune attente. **Options › Admin** lui ouvre une fenêtre à quatre onglets. **Salle** dit ce qui passe, la file, la playlist en fond et si la salle est sauvegardée. **Passer maintenant** passe le titre en cours, **Vider la file** retire tous les titres demandés (après confirmation ; la playlist en fond continue), **Arrêter la playlist** coupe celle qui joue, et la liste des personnes en ligne a un bouton **Prison** ou **Libérer** pour chacune, sans vote. **Sons** ajoute les siens à la boîte (voir plus haut). **Accès** dit si la salle est ouverte à tous ou sur invitation, et ouvre **👥 Accès et activité** (voir « Un lien par personne »). **Journal** dit qui a fait quoi. Dans la file, il peut faire remonter en tête n'importe quel titre avec **⤒**, et dans le chat, effacer n'importe quel message avec **✕** : il disparaît chez tout le monde, et le journal dit de qui il était. Il n'attend pas entre deux demandes ni entre deux sons de la boîte, et personne ne peut l'envoyer en prison. Son personnage est un petit robot que lui seul peut porter, à l'antenne clignotante ; il le reçoit la première fois qu'il devient admin, et peut en changer. Ce qu'il fait s'inscrit au journal avec la mention **admin** à côté de son pseudo. Le bouton **Vue de tous**, en haut de sa fenêtre, lui montre la page comme tout le monde la voit, sans ses boutons ; un second appui les lui rend. La fenêtre **Admin** reste à sa portée dans les deux vues. Ce choix reste dans son navigateur, et ne change rien pour les autres.
- Le **Journal** dit qui a fait quoi : titres ajoutés, remontés ou retirés, votes pour passer, pause, votes pour la prison. La page ne le montre qu'à l'admin, dans l'onglet **Journal** de sa fenêtre **Admin**. Le terminal du serveur l'affiche aussi.
- Chaque personnage montre ce que son propriétaire vient de faire : une note quand il ajoute un titre, un 👎 quand il vote pour passer. Quand plusieurs personnes envoient un 🔥 en même temps, toute la foule saute.
- Les émojis sous le titre en cours sont des réactions : un appui, et l'émoji s'envole au-dessus de ton personnage, sur l'écran de tout le monde. Les autres le voient aussitôt ; c'est pareil pour tout ce que font les personnages. Le bouton au visage souriant, à côté de la pause, range les réactions ou les ressort ; le choix reste dans le navigateur.

Quelques règles évitent les abus :

- Un titre en cours de lecture est refusé.
- Chaque navigateur attend 3 secondes entre deux demandes.
- Chaque personne attend 20 secondes entre deux sons de la boîte, et toute la salle en entend 4 au plus en 30 secondes. Tant qu'il faut attendre, les boutons sont éteints et la boîte dit combien de secondes il reste.
- Dans le chat, chaque navigateur écrit 5 messages au plus en 10 secondes, sauf l'admin. Un message sans pseudo est refusé.
- La file compte 50 titres demandés au plus.
- La page garde 30 playlists au plus, 10 000 titres par playlist et 50 000 pour toutes ensemble. Ce que chaque service donne compte avant : Deezer donne tout, page par page ; YouTube 5 000 titres, le plus long qu'il permette (`youtubePlaylistLoadLimit` dans `lavalink/application.yml` : 100 titres par page, 600 en tout sans ce réglage) ; Spotify n'en donne que 100 et Apple Music 300, les seuls que leurs pages publiques montrent sans compte développeur.

## Les paroles

Quand elles existent, les paroles du titre en cours s'affichent en entier, et la ligne chantée s'allume et reste en vue au rythme de la musique. Sur un grand écran, elles ont leur carte dans la colonne de droite, à la place du chat (onglet **Paroles**) ; ailleurs, le bouton micro de la carte du titre en cours les ouvre dans une fenêtre (sur un grand écran aussi, quand la colonne de droite est repliée). Qui fait défiler la liste lit à son rythme : elle reprend le fil de la chanson quelques secondes après. En mode **Décor**, la ligne chantée s'écrit sous la barre de progression, et rien ne s'affiche pendant une intro ou un passage sans chant.

- Elles viennent de [LRCLIB](https://lrclib.net), un service gratuit et collaboratif, sans compte. Le serveur de la page lui envoie le titre, l'artiste et la durée du morceau, rien d'autre, une fois par titre, et garde la réponse en mémoire (les 100 derniers titres). Les « (Official Video) », « (Remastered 2011) », « feat. … » des titres YouTube sont retirés avant de chercher.
- Seules les paroles synchronisées d'un enregistrement de même durée, à 2 secondes près, sont retenues : pour une autre version, la page préfère ne rien afficher.
- Toutes les chansons n'en ont pas : beaucoup manquent chez LRCLIB, ou n'y ont pas de version synchronisée, et un clip plus long que le morceau n'en aura pas. Quand la version YouTube diffère un peu de celle de LRCLIB, les lignes peuvent arriver avec un léger décalage.
- LRCLIB est un service tiers, sans garantie : lent ou en panne, il ne retarde ni la file ni la musique, la page n'affiche simplement pas de paroles, et le serveur ne redemande pas ce titre avant 10 minutes.
- `LYRICS=off` coupe la fonction (voir « Réglages »).

## Quand la musique ne démarre plus

YouTube change régulièrement sa façon de servir le son, et la lecture casse alors pour tous les outils de ce genre : compte une panne toutes les quatre à huit semaines. La page affiche « Le prochain titre attend : YouTube ne laisse pas lire ce titre pour l'instant », et retire de la file un titre refusé deux fois.

La réparation tient en général à une mise à jour :

1. Regarde la dernière version du [plugin YouTube](https://github.com/lavalink-devs/youtube-source/releases).
2. Dans `lavalink/Dockerfile`, change `YOUTUBE_PLUGIN` et `YOUTUBE_PLUGIN_SHA256`. L'empreinte se calcule avec :

   ```sh
   curl -sL https://maven.lavalink.dev/releases/dev/lavalink/youtube/youtube-plugin/VERSION/youtube-plugin-VERSION.jar | shasum -a 256
   ```

3. Reconstruis les images de `lavalink/` et de `cipher/` : celle de Cipher reprend au passage la dernière version de ses auteurs. Sur ton ordinateur, `docker compose build --pull` puis `npm start` ; chez un hébergeur, refais l'étape 2 de « Héberger la page ».

Si rien n'est encore publié, il faut attendre quelques jours : la recherche et la page continuent de marcher, seul le son manque.

## Réglages

Sur ton ordinateur, ils se trouvent dans le fichier `.env` ; relance `npm start` après un changement. Chez un hébergeur, dans les variables de chaque application.

| Variable | Rôle | Par défaut |
| --- | --- | --- |
| `ACCESS_CODE` | Code demandé aux visiteurs. Vide : la page est ouverte à tous | vide |
| `COOLDOWN_SECONDS` | Délai entre deux demandes d'un même navigateur. `0` : aucun délai | `3` |
| `VIP_CODE_HASHES` | Empreintes SHA-256 de codes qui débloquent des choix d'avatar réservés (voir plus bas) | vide |
| `ADMIN_CODE_HASHES` | Empreintes SHA-256 des codes admin (voir plus bas). La première est celle du propriétaire de la page. Vide : pas d'admin | vide |
| `PORT` | Port de la page. Chez un hébergeur, c'est lui qui le fixe | `3000` |
| `AUTO_UPDATE` | Sur ton ordinateur seulement : `0` empêche `npm start` de récupérer la dernière version | `1` |
| `LAVALINK_URL` | Chez un hébergeur : l'adresse de Lavalink. Sur ton ordinateur, `npm start` la règle | obligatoire |
| `LAVALINK_PASSWORD` | Chez un hébergeur : le mot de passe de Lavalink, le même des deux côtés | obligatoire |
| `CIPHER_URL`, `CIPHER_PASSWORD` | Chez un hébergeur, pour Lavalink : l'adresse et le mot de passe de Cipher | obligatoire |
| `API_TOKEN` | Chez un hébergeur, pour Cipher : son mot de passe | vide |
| `PUBLIC_URL` | Chez un hébergeur seulement, et obligatoire : l'adresse de la page, comme `https://song-request-a1b2c3d.arkya.app` | vide |
| `SECRET` | Signe les cookies et les adresses du son. Vide : il change à chaque redémarrage, et chaque visiteur redevient alors un inconnu | au hasard |
| `REDIS_URL` | La base Redis où garder la salle d'un redémarrage à l'autre, comme `redis://:MOT_DE_PASSE@hôte:6379` (voir « Garder la salle d'un redémarrage à l'autre »). Vide : tout reste en mémoire | vide |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_USER`, `REDIS_PASSWORD`, `REDIS_DB` | Les mêmes, un par un : à la place de `REDIS_URL`, ou pour en remplacer un morceau | vide, `6379`, vide, vide, `0` |
| `BACKUP_ENDPOINT`, `BACKUP_BUCKET`, `BACKUP_KEY_ID`, `BACKUP_SECRET` | Le stockage compatible S3 où déposer une copie de la salle chaque jour : son adresse, le bucket et ses clés (voir « Garder une copie de la salle ailleurs »). Sans `BACKUP_BUCKET` : pas de copie | vide |
| `BACKUP_REGION`, `BACKUP_KEEP` | La région du stockage, et le nombre de copies gardées | `auto`, `30` |
| `BACKUP_RESTORE` | Le nom d'une copie à remettre au démarrage, une fois | vide |
| `LYRICS` | `off` coupe les paroles (voir « Les paroles ») : la page n'en montre plus, et le serveur ne demande plus rien à LRCLIB | activées |
| `LRCLIB_URL` | L'adresse du service de paroles, pour en prendre un autre qui répond comme LRCLIB | `https://lrclib.net` |

## Dépannage

| Symptôme | Cause et solution |
| --- | --- |
| « Installation à terminer » | `LAVALINK_URL` ou `LAVALINK_PASSWORD` manque : la page dit laquelle. |
| « Le lecteur de musique ne répond pas » | Lavalink est arrêté, encore en train de démarrer (30 secondes environ), ou `LAVALINK_URL` est fausse. Les titres demandés gardent leur place et partent dès qu'il répond. |
| « Le lecteur de musique refuse la page » | `LAVALINK_PASSWORD` n'a pas la même valeur chez la page et chez Lavalink. |
| « YouTube ne laisse pas lire ce titre » sur tous les titres | Voir « Quand la musique ne démarre plus ». Sur un seul titre : il est bloqué dans le pays du serveur ou réservé aux adultes ; demandes-en une autre version. |
| J'ai appuyé sur **Écouter** et je n'entends rien | Vérifie le volume de la page (**+**), celui de l'onglet et celui de l'appareil. Si le bouton clignote, le navigateur attend un appui de plus. |
| Le son a un léger décalage d'un poste à l'autre | Normal jusqu'à une demi-seconde : chaque navigateur se cale sur le serveur. Au-delà d'une seconde et demie, il se recale tout seul. |
| Tes collègues n'arrivent pas à ouvrir le lien (sur ton ordinateur) | Ils doivent être sur le même réseau que toi, et ton pare-feu doit autoriser Docker. Certains Wi-Fi invités empêchent les appareils de se voir : dans ce cas, héberge la page. |
| « Le port 3000 est déjà pris » | Un autre programme l'utilise. Ferme-le, ou change `PORT` dans `.env`. |

## Tester la page dans un navigateur

`npm test` vérifie le serveur sans rien installer. `npm run test:e2e` ouvre en plus la vraie page dans Chromium, piloté par [Playwright](https://playwright.dev), et y joue les parcours principaux : demander un titre, la file et le vote pour passer, le chat, la boîte à sons, l'avatar, la carte, les playlists, les paroles, les jeux, les écrans et les bandeaux de la page, et la fenêtre de l'admin, à chaque fois vus aussi par une deuxième personne. À lancer avant et après avoir retouché la page : ce qui marchait doit encore marcher.

1. Une fois : `npm install`, puis `npx playwright-core install --only-shell chromium`.
2. Ensuite : `npm run test:e2e`. Compte deux minutes : une centaine de parcours, trois fichiers à la fois (plus, et les navigateurs se gênent au point de faire échouer des tests).

À savoir :

- Ni Docker, ni réseau, ni Redis : chaque test démarre son propre serveur (`local-server.js`) avec un faux Lavalink et un faux LRCLIB, sur des ports libres, et l'arrête à la fin. Un test qui échoue avant d'y arriver ne laisse rien tourner : ce qui reste est arrêté à la fin de son fichier. Ton `.env` n'est pas lu. Une requête vers un autre site fait échouer le test, comme une erreur dans la console de la page.
- Chromium tourne sans fenêtre et sans son.
- Un fichier se lance aussi seul : `node --test e2e/queue.e2e.js`.
- `npm run test:e2e` construit d'abord les parties de la page écrites en Svelte (`npm run build`, voir « Comment c'est fait »).
- Playwright n'est qu'une dépendance de développement : l'image Docker ne le contient pas, et le serveur reste sans dépendance.
- Sur GitHub, le job `e2e` de `.github/workflows/test.yml` fait la même chose à chaque push.

### Vérifier les types

`npm run typecheck`, après `npm install`, vérifie les types du serveur puis ceux de la page : le JavaScript reste tel quel, et ses commentaires JSDoc disent les types. Un fichier est vérifié quand il commence par `// @ts-check`, un composant Svelte quand son `<script>` commence ainsi.

- Le serveur, avec TypeScript (`tsconfig.json`) : `local-server.js`, `update.js`, `e2e/`, et les fichiers de `api/` et `lib/` qui portent cette ligne ; pas encore `test/`.
- La page, avec [svelte-check](https://svelte.dev/docs/cli/sv-check), qui est TypeScript sachant lire les `.svelte` (`tsconfig.page.json`) : ce qui est écrit à la main dans `public/`, et `ui/`. `app.js` importe les fichiers construits de `public/ui/` : la vérification construit donc d'abord (`npm run build`), et la construction écrit à côté de chaque entrée une déclaration qui renvoie à sa source (`page.d.ts` à côté de `page.js`).
- TypeScript est en version 6 : svelte-check ne lit pas encore la 7.0, et suivra à la 7.1.

Sur GitHub, c'est le job `typecheck`.

### Relire le code

`npm run lint`, après `npm install`, relit le code du serveur, de la page (`public/` et `ui/`, composants Svelte compris) et des tests avec [Biome](https://biomejs.dev), autre dépendance de développement (réglages dans `biome.jsonc`). Une promesse laissée sans `await` exprès s'y écrit `void`. Sur GitHub, c'est le job `lint`.

## Comment c'est fait

| Élément | Contenu |
| --- | --- |
| `public/` | La page : son HTML, son CSS, et le JavaScript écrit à la main (le reste est dans `ui/`). `app.js` mène la page, `player.js` joue le son et le garde calé sur le serveur |
| `api/` | Une fonction par route : `search`, `queue`, `stream`, `cover`, `lyrics`, `events`, `game`, `secret`, `people`, `board`, `health`. `queue` prend aussi les demandes, les retraits, les votes, la pause, les playlists, les sons de la boîte, les messages du chat et les tope-là ; `stream` sert le son, `cover` les pochettes, `lyrics` les paroles du titre en cours, `events` prévient les pages que quelque chose s'est passé, `game` tient la table des jeux, `people` sert à l'admin les liens personnels et l'activité, `board` les sons qu'il ajoute à la boîte, et leurs fichiers à tout le monde, et `health` dit à qui surveille la page si elle va bien |
| `lib/` | Appels à Lavalink, file d'attente et titre en cours, paroles (`lyrics.js`), playlists et lecture de leurs liens, contrôle du code d'accès, des liens et des limites, personnes et activité (`people.js`), jeux de la salle (`games.js`, et les règles de chaque jeu dans `games/`), sons ajoutés par l'admin (`board.js`), sauvegarde dans Redis (`store.js`, `redis.js`, `snapshots.js`), copies de la salle dans un bucket (`copies.js`, `s3.js`) |
| `local-server.js` | Le serveur de la page |
| `update.js` | Lancé par `npm start` juste avant : récupère la dernière version |
| `Dockerfile`, `lavalink/`, `cipher/` | Les trois images |
| `compose.yaml` | Les trois conteneurs sur ton ordinateur, lancés par `npm start` |
| `test/` | Tests, lancés par `npm test`. Ils simulent Lavalink et LRCLIB, et ne demandent ni Docker ni réseau |
| `e2e/` | Tests dans Chromium, lancés par `npm run test:e2e` (voir « Tester la page dans un navigateur ») |
| `ui/` | Les parties de la page écrites en Svelte : ce que tout le monde voit (`ui/page/`), la carte de la mégapole (`ui/map/`), l'éditeur « Mon avatar » (`ui/avatar/`), les jeux (`ui/games/`), la fenêtre de l'admin (`ui/admin/`), celle des liens personnels, « Accès et activité » (`ui/people/`), et ce qu'elles partagent (`ui/shared/`) |
| `vite.config.js` | Ce que `npm run build` fait de `ui/` : les fichiers de `public/ui/` |
| `tsconfig.json`, `tsconfig.page.json`, `globals.d.ts` | La vérification des types du serveur et de la page, lancée par `npm run typecheck` (voir « Vérifier les types ») |

- Le serveur n'a aucune dépendance à installer, et la page presque aucune : `public/` est écrit à la main, et `public/ui/` est ce que Svelte donne une fois construit, sans rien d'autre à télécharger. Les bruitages sont fabriqués par le navigateur (Web Audio) : aucun fichier son.
- Presque tout ce qu'on lit et touche sur la page est écrit en [Svelte 5](https://svelte.dev), dans `ui/` : le cadre de la page (les écrans de l'installation et du code d'accès, les bandeaux de la prison et des invités, le compte des présents), la carte de ce qui joue et ce que le mode décor en écrit sur le ciel, la recherche et les playlists, la file, les paroles, le chat, la boîte à sons, les deux menus qui s'ouvrent sous leur bouton, les petites fenêtres (le prénom, le lien personnel, la question avant une action) et le mot dit en bas de l'écran (`ui/page/`) ; la carte de la mégapole (`ui/map/`), l'éditeur « Mon avatar » (`ui/avatar/`), les jeux (`ui/games/`), et les fenêtres de l'admin (`ui/admin/`, `ui/people/`). Restent écrits à la main, dans `public/` : `app.js`, qui mène le tout (le sondage, le flux d'évènements, qui est là) et passe à chaque partie ce qui la regarde, le décor (`scenery.js`), le dessin des personnages (`avatars.js`), la musique dans le navigateur (`player.js`), les bruitages (`sounds.js`) et la mesure qui met les sons de la boîte au même niveau (`loudness.js`, selon la norme ITU-R BS.1770, celle de la radio et des services de musique). Quelques nœuds restent dans `index.html`, que Svelte mène sans les redessiner parce que d'autres fichiers les tiennent par leur id : les onglets d'un téléphone, les deux côtés des trois colonnes et leurs replis, le dock du chat et ses pastilles de messages non lus, les boutons de la barre du haut. Les styles restent ceux des fichiers `.css` de `public/`.
- [Vite](https://vite.dev) en fait les fichiers de `public/ui/`, que le serveur sert comme les autres. Deux arrivent avec la page : `page.js` (49 Ko, 16 Ko en Brotli), que `app.js` importe en démarrant, et Svelte lui-même avec ce que les parties partagent (`svelte-….js`, 54 Ko, 19 Ko en Brotli). Les autres n'arrivent qu'à leur première ouverture : la carte (`map-….js`, 16 Ko, 6,5 Ko en Brotli), l'éditeur d'avatar (`avatar-….js`, 3,5 Ko), les jeux (`games.js`, 10 Ko, 4 Ko en Brotli, puis un petit fichier par jeu), et, dans le seul navigateur de l'admin, `admin.js` (18 Ko, 7 Ko en Brotli), que `app.js` demande quand le serveur reconnaît l'admin, puis « Accès et activité » (`people-….js`, 17,5 Ko, 6,5 Ko en Brotli). `app.js`, lui, est passé de 90 Ko à 40 Ko.
- `public/ui/` n'est pas dans le dépôt : `npm run build` le fabrique (après `npm install`, une fois), et l'image Docker le fabrique elle-même, dans une étape à part qui ne laisse ni Svelte ni Vite dans l'image. `npm start` et un hébergeur n'ont donc rien de plus à faire. Avec `node local-server.js` seul, sans `npm run build`, la page ne démarre pas : il lui manque `public/ui/page.js`.
- Les jeux : une table pour toute la salle, une partie à la fois (`lib/games.js`). Elle attend ses joueurs, joue, puis montre le résultat ; elle compte le temps de chaque coup, se libère quand celui qui attend un adversaire quitte la page, et quelques minutes après la fin. Chaque changement réveille les pages par le flux d'évènements : `/api/queue` ne porte que quelques nombres sur la table (`game`), et la fenêtre des jeux demande la partie elle-même à `/api/game` quand ils changent. La table vit en mémoire, comme qui est là, et n'est pas sauvegardée dans Redis : une partie dure quelques minutes, à une minute au plus par coup, et son horloge ne survivrait pas à un redémarrage.
- Ajouter un jeu, c'est deux fichiers et deux lignes. Ses règles dans `lib/games/<nom>.js` : des fonctions pures, sans horloge ni réseau, que `lib/games/base.js` décrit (le nombre de joueurs, le temps par coup, la partie qui commence, le coup joué, ce que chacun voit, le résultat, et les mots d'un défi lancé depuis un personnage), et une ligne dans `GAMES` de `lib/games.js`. Son dessin dans `ui/games/<nom>/`, un composant Svelte, et une ligne dans `ui/games/boards.js`. La table, les joueurs, le temps, le résultat et le public sont déjà là ; un jeu à un seul joueur commence dès qu'il est lancé.
- Un jeu peut cacher des choses : ce que chacun voit (`view`) dépend de sa place, et la table donne au public la vue de personne. La **Bataille navale** (`lib/games/naval.js`) ne renvoie à chacun que sa propre flotte, et de l'autre les tirs et les navires coulés : aucune position d'un navire à flot ne quitte le serveur vers qui ne doit pas la voir. Une fois la partie finie, à la régulière ou à la table (temps écoulé, abandon), la table le dit à `view`, qui peut alors tout montrer. Le hasard reste dans la page (`ui/games/naval/layout.js` tire les flottes proposées) : les règles restent des fonctions pures, et vérifient toute flotte reçue.
- Le serveur est le lecteur que tout le monde suit : il sait quel titre passe et où en est la musique, et chaque navigateur joue ce titre à cet endroit. Un titre démarre deux secondes après avoir été lancé, pour que chacun en entende la première note. Rien ne sort du serveur lui-même.
- Le son d'un titre est récupéré en entier chez YouTube avant qu'il passe, celui du titre suivant pendant que le premier joue : le serveur ne garde que ces deux-là, en mémoire. C'est un fichier MP4 d'un à douze mégaoctets, dont le serveur lit la vraie durée.
- L'adresse du son est signée et ne vaut que quelques heures : le serveur ne sert que le titre en cours et le suivant, et ne va rien chercher sur demande d'un visiteur.
- Un titre que YouTube refuse deux fois de suite est retiré de la file, avec une ligne dans le journal. Si c'est Lavalink qui ne répond pas, la file attend.
- Les pochettes passent par le serveur, qui les récupère une fois et les garde en mémoire : le serveur d'images de YouTube refuse un navigateur qui lui en demande trop. Les résultats de la recherche n'en affichent pas.
- Le son d'un titre et les pochettes partent de la mémoire où le serveur les garde, sans copie par requête (`heldBytes`, dans `lib/http.js`) : quinze personnes qui écoutent le même titre ne coûtent presque rien de plus qu'une.
- Les fichiers de la page partent compressés, et ne repartent pas quand ils n'ont pas changé. Avec `NODE_ENV=production`, que règle l'image Docker, le serveur lit `public/` une fois au démarrage et le garde en mémoire, avec pour chaque fichier texte une copie en Brotli et une en gzip. Il les prépare en fond, sans retarder le démarrage : environ deux secondes pour toutes, sur un ordinateur récent ; d'ici là, un fichier part tel quel. Une première visite pèse ainsi environ 220 Ko en Brotli (250 Ko en gzip), décor compris. Chaque fichier porte une empreinte (`ETag`, une par encodage) et `Cache-Control: no-cache` : à chaque visite, le navigateur demande si le fichier a changé, et le serveur répond 304, sans le fichier, quand rien n'a changé. Une nouvelle version se voit donc aussitôt, sans renommer de fichier. Sans `NODE_ENV=production` (`node local-server.js`), chaque requête relit le disque et rien n'est compressé.
- Le décor se charge lieu par lieu. `public/scenery.css` garde ce que tous les lieux partagent : le ciel, la ville, le soleil, le passage d'un lieu à l'autre. Chaque lieu a sa feuille, `public/scenery/<lieu>.css`. La page ne charge d'abord que la feuille commune et celle du lieu où elle s'ouvre, de 25 à 35 Ko en Brotli au lieu de 274 Ko pour tout le décor ; celle du premier lieu est demandée dès la fin de `index.html`, en même temps que les scripts. Ensuite `scenery.js` charge le lieu suivant de la tournée dix secondes après chaque arrivée, et celui d'un voyage dès qu'on le demande sur la carte (les autres pages le chargent en apprenant le voyage). Un changement de lieu attend sa feuille, 4 secondes au plus : passé ce délai, il se montre quand même, sur le ciel commun, et le lieu se dessine à l'arrivée de sa feuille. Une feuille chargée le reste.
- Les feuilles des lieux se rangent toujours dans le même ordre après `scenery.css`, celui de `SHEETS` dans `scenery.js` : quand deux lieux règlent la même chose, c'est toujours le même qui l'emporte, comme quand ils étaient les sections d'un seul fichier. Une règle qui sert à plusieurs lieux va dans `scenery.css`. `test/scenery-sheets.test.js` vérifie qu'une feuille de lieu ne nomme aucun autre lieu, que ses animations y sont définies et qu'aucune n'est définie deux fois.
- Les réponses JSON de plus de 1 Ko partent compressées quand le navigateur l'accepte : en Brotli ou en gzip, réglés pour aller vite (niveau 3). `/api/queue`, que chaque page demande toutes les 15 secondes et à chaque évènement, passe ainsi d'environ 9 Ko à 1,3 Ko, pour quelques dizaines de microsecondes de calcul. Le flux d'évènements, le son et les pochettes partent tels quels.
- Une playlist est lue une seule fois, à partir de son lien, sans compte chez personne. Celles de YouTube passent par Lavalink. Pour Deezer c'est son API publique, pour Spotify la page qu'il fournit pour intégrer une playlist ailleurs, pour Apple Music la page publique de la playlist. Ces deux pages ne sont pas faites pour être lues par un programme : si elles changent, l'ajout échoue avec un message qui le dit, et il faut corriger `lib/sources.js`.
- Hors YouTube, une playlist ne donne que le nom, l'artiste et la durée de chaque titre. Le titre est cherché avec l'artiste et le nom, sur YouTube Music puis sur tout YouTube quand il n'y est pas, au moment d'entrer dans la file : même titre d'abord, puis même artiste, puis même durée. Sur des playlists réelles, environ neuf titres sur dix sortent dans la même version ; les autres dans une autre version du même morceau.
- Une playlist dont cinq titres de suite sont introuvables s'arrête toute seule, avec une ligne dans le journal. Si c'est leur son qui n'arrive pas, le lecteur est sans doute en cause : elle reste lancée, essaie un titre toutes les deux minutes, et repart d'elle-même dès qu'un son arrive. Pendant ce temps, la page le dit et `/api/health` répond `503`.
- `PUBLIC_URL` dit au serveur qu'il est derrière le proxy de l'hébergeur : l'adresse IP d'un visiteur est alors celle que le proxy ajoute, et les cookies sont réservés à HTTPS.
- Les limites sont volontairement simples : le délai entre deux demandes tient dans un cookie signé, et un plafond par adresse IP s'applique par 10 minutes : 30 demandes, 30 retraits, 30 pauses, 20 playlists ajoutées, 20 lancées ou arrêtées. Les réactions, les sons et le chat se comptent par navigateur : 8 réactions, 10 essais de son et 5 messages par 10 secondes. Le chat a aussi son plafond par adresse : 120 messages par 10 minutes. Chaque navigateur garde 3 connexions `/api/events` ouvertes au plus, et en ouvre 30 au plus par 10 minutes ; une même adresse IP, 60 à la fois. Un autre cookie signé distingue les navigateurs, pour compter les personnes en ligne, donner un vote à chacune et savoir qui est en prison. Effacer ses cookies suffit à sortir de prison : ces limites découragent les abus entre collègues, pas une attaque déterminée. Garde un `ACCESS_CODE`.
- Quelques choix d'avatar sont réservés à qui détient un code : deux couleurs animées, une forme et deux accessoires. Ce code dispense aussi de l'attente entre deux sons de la boîte, pas du plafond de la salle. Le serveur ne connaît que l'empreinte SHA-256 du code, jamais le code. Son détenteur ouvre une fois la page avec `&vip=LE_CODE` au bout du lien ; le serveur lui répond par un cookie signé, et refuse ces choix à tous les autres. Une empreinte est fournie dans `lib/config.js`, celle de l'auteur ; pour ajouter la tienne, calcule-la avec `node -e "console.log(require('crypto').createHash('sha256').update('MON_CODE').digest('hex'))"` et mets-la dans `VIP_CODE_HASHES`.
- Le code admin marche de la même façon, avec `ADMIN_CODE_HASHES` : aucune empreinte n'est fournie, mets la tienne, calculée avec la même commande, puis ouvre une fois la page avec `&admin=LE_CODE` au bout du lien. Le serveur répond par un cookie signé pour ce navigateur et ce code, et vérifie ce cookie à chaque action de l'admin : la page seule ne décide de rien. Retirer l'empreinte de la liste retire le pouvoir. Il peut y avoir plusieurs admins, un code chacun, tous avec les mêmes pouvoirs ; le premier code de `ADMIN_CODE_HASHES` est celui du propriétaire de la page, qui seul porte la couronne au-dessus de la tête et l'accessoire **Couronne** (le serveur le reconnaît au cookie, déjà signé pour ce code : personne n'a à retaper le sien). Une adresse IP qui essaie 5 mauvais codes admin n'est plus écoutée pendant 10 minutes. Les plafonds par adresse s'appliquent aussi à l'admin, comptés à part et dix fois plus hauts.
- D'autres choix d'avatar ne se choisissent pas : ils se gagnent, en trouvant ce que la page cache. Chacun est déclaré une seule fois, avec ses dessins, dans `public/won.js`, et porte un numéro dans sa liste (forme, accessoire ou couleur) : à partir de 300 pour un objet fait pour être gagné, ou le numéro qu'il avait quand il était ouvert à tous, pour les couleurs, formes et accessoires qui l'étaient avant de se gagner. `public/won.js` dit aussi, dans `OPEN`, quels choix restent ouverts à tous : le serveur et la page lisent la même liste. C'est le serveur qui décide qui les possède (`lib/wardrobe.js`) : la personne quand le navigateur est entré avec son lien personnel, sinon le navigateur lui-même ; ce qu'un navigateur a trouvé avant d'ouvrir son lien passe à la personne, et la suit sur tous ses navigateurs. Le serveur ne transmet le numéro d'un objet qu'à qui le possède, et dessine tous les autres avec le premier choix de la liste, comme pour les choix réservés. Aucune route ne donne un objet à la demande de la page : seul le code du serveur le remet, l'inscrit au journal et prévient les pages. Qui possède quoi est gardé dans Redis, `sr:wardrobe`, pour 2 000 propriétaires au plus (le moins vu récemment part le premier) ; rien n'y est écrit tant que personne n'a rien trouvé ni montré son personnage. L'éditeur d'avatar montre les choix ouverts à tous et les objets possédés, marqués d'une étoile, et compte les autres sans les nommer.
- Personne ne perd ce qu'il portait quand ces choix étaient ouverts à tous : la première fois que le serveur reçoit le personnage d'un propriétaire, il lui donne, sans rien en dire au journal, les couleur, forme et accessoire qu'il porte parmi ceux qui se gagnent désormais. Une fois par propriétaire, jamais plus, et seulement jusqu'au 9 janvier 2027 (`KEEP_WORN_UNTIL` dans `lib/wardrobe.js`) ; ce code pourra partir ensuite. Les propriétaires déjà vus sont gardés avec le reste dans `sr:wardrobe`.
- Le serveur peut aussi mettre un avatar dans un petit pétrin passager (`lib/mishaps.js`, ses sortes déclarées une seule fois dans `public/mishaps.js`, pour le serveur et la page) : chaque page le dessine sur ce personnage, et certaines sortes le gardent sur place, sans pas de danse, jusqu'à la fin. Ce n'est gardé qu'en mémoire : un redémarrage du serveur y met fin.
- Le serveur compte les titres qui démarrent, et ce compte choisit le décor : tout le monde est au même endroit. Un voyage par la carte décale ce compte jusqu'au lieu choisi ; le décalage est gardé en mémoire, et dans Redis quand il y en a un. Sans Redis, un redémarrage du serveur rend le décor aux seuls titres. L'attente entre deux voyages se règle dans `lib/places.js` (`TRIP_WAIT_MS`).
- La question du cuistot est dans `lib/secret.js`, avec l'empreinte SHA-256 de la réponse attendue et jamais la réponse elle-même : seul le serveur la vérifie (`api/secret.js`), sans tenir compte des majuscules, des accents ni de la ponctuation. Trois mauvaises réponses, et il tourne le dos à ce navigateur pendant 5 minutes. Une adresse IP a droit à 30 réponses par 10 minutes, et qui est en prison n'a pas de question.
- Une bonne réponse ouvre la suite à ce seul navigateur, pendant 12 heures : c'est gardé dans la mémoire du serveur, par visiteur, et dans Redis quand il y en a un, sans rien au journal ni dans ce que reçoivent les autres. Le dessin et le code de la suite ne sont chargés qu'à ce moment-là (`secret.css`, `secret-room.js`). Les jetons qu'on y joue sont tenus par le serveur (`lib/secret-table.js`, `api/secret-table.js`) : c'est lui qui donne les cartes et compte les jetons, la page ne fait que montrer ce qu'il répond et ne choisit que sa mise. Ils appartiennent à la personne quand le navigateur est entré avec son lien, sinon au navigateur, comme les objets d'avatar gagnés ; quand un navigateur ouvre son lien, la personne garde le plus gros des deux tas, jamais leur somme. Ceux qu'un navigateur gardait chez lui, avant, sont repris une seule fois, 5 000 au plus. La maison prête 500 jetons à qui n'en a plus, une fois par 10 minutes au plus. Au comptoir, à côté de la table, ils s'échangent contre des objets d'avatar : le serveur prend les jetons et donne l'objet d'un seul coup, jamais deux fois (`lib/secret-shop.js`, `api/secret-shop.js`). Ils sont gardés dans Redis, `sr:purse`, pour 2 000 propriétaires au plus ; une main en cours au moment d'un redémarrage est annulée, sa mise rendue. Les règles du jeu sont dans `lib/secret/blackjack.js`, testées sans page.
- Chaque avatar est gardé dans le navigateur de son propriétaire, qui le renvoie à chaque rafraîchissement : le serveur ne fait que le transmettre aux autres, et rien n'est perdu quand le serveur redémarre.
- Ce que font les personnages, et les sons de la boîte, passent par le rafraîchissement de la page. Chaque page visible garde ouvert un flux d'évènements du serveur (server-sent events, `/api/events`) : dès que quelqu'un fait quelque chose (un son, une réaction, des mots, une danse, un titre ajouté ou retiré, une pause, un vote, un message dans le chat), le serveur y écrit une ligne qui dit seulement « ça a changé », et la page se rafraîchit aussitôt par `/api/queue`, avec les mêmes contrôles que d'habitude. Mesuré entre deux navigateurs sur la même machine, dans une salle calme : un son allume le bouton chez l'autre en moins d'un dixième de seconde, contre 12 à 14 secondes avant ce flux.
- Plusieurs choses faites ensemble ne font qu'une ligne, et le serveur en écrit une toutes les 200 ms au plus ; la page ne demande qu'un rafraîchissement à la fois. Une ligne de commentaire toutes les 25 secondes garde le flux ouvert à travers les proxys. Une page cachée ferme son flux et le rouvre en revenant ; un flux perdu est rouvert au bout de 5 secondes, puis 10, 20, et jusqu'à une minute. Le serveur oublie un flux dès que le navigateur s'en va.
- Sans flux (proxy qui le retient, navigateur ancien, flux perdu), la page se rafraîchit comme avant : toutes les 15 secondes, et toutes les 3 secondes pendant 30 secondes dès que quelqu'un fait quelque chose. Le premier son arrive alors en 15 secondes au plus.
- Le serveur garde chaque son 20 secondes avec ce qu'a fait le personnage de son auteur, et chaque page le joue en se rafraîchissant. Plusieurs sons arrivés ensemble passent dans l'ordre et à peu près au rythme où ils ont été joués, une seconde et demie d'écart au plus.
- Le tope-là est tenu par le serveur (`offerFive` et `takeFive`, dans `lib/room.js`) : c'est lui qui garde une proposition 20 secondes, la montre sur la personne qui la fait (`five`, dans `people`), et l'associe à sa réponse, si bien que les pages n'ont rien à déduire. Proposer un tope-là à quelqu'un qui t'en propose déjà un vaut réponse. Une fois tapé, il passe comme tout ce que font les personnages : un seul geste de celui qui a proposé, vers l'autre (`five`, `clap`), que chaque page joue de la même façon, en sortant les deux personnages de leur marche le temps de se rejoindre, puis en les y rendant. Une proposition tombe quand l'un des deux s'en va, change de salle ou part en prison. Elle vit en mémoire seulement : elle ne dure que 20 secondes.
- Un défi lancé depuis un personnage est une partie comme une autre, que la table garde pour une seule personne (`dare`, dans `lib/games.js`) : le serveur refuse la place à tout autre (409 `dared_other`), libère la table au bout d'une minute (`DARE_MS`) ou dès que l'un des deux n'est plus là, et garde pour chacun des deux, quelques secondes, le mot qui dit pourquoi. `/api/queue` le porte dans `game` : `dare` (qui défie qui, et le temps qui reste) tant que la partie attend, `lapsed` ensuite, et `free` quand une partie finie laisse ouvrir la suivante, pour que le choix du personnage sache si la table est prise. Les jeux qu'on peut proposer sont dans `can.dare`, avec les mots de chaque jeu (`dare` dans son module, « en duel ») : un nouveau jeu à deux s'y ajoute tout seul. La page montre le défi et le tope-là dans le même cadre (`ui/page/Offers.svelte`), l'un au-dessus de l'autre quand les deux attendent.
- Les attentes de la boîte à sons sont gardées par le serveur, par personne et pour la salle, et la page les affiche. 20 secondes par personne, c'est le temps pendant lequel le serveur garde un son : chacun n'en a qu'un en route à la fois. 4 sons par 30 secondes pour la salle laissent passer un fou rire, puis rendent la place à la musique. S'y ajoutent la limite par navigateur et la prison, comme partout ailleurs.
- Le chat garde les 50 derniers messages. Chaque message est nettoyé par le serveur comme un pseudo : une seule ligne, sans caractère de contrôle ni inversion du sens de lecture, et la page l'affiche en texte brut, jamais comme du HTML. À chaque rafraîchissement, la page donne l'identifiant du dernier message qu'elle a (`/api/queue?since=…`) et ne reçoit que les suivants, avec la liste des messages gardés : ceux que l'admin a effacés disparaissent ainsi chez tout le monde. Le pseudo et l'avatar d'un message sont ceux qu'avait son auteur en l'écrivant.
- La file d'attente, le titre en cours, les playlists, les votes, la prison, le journal, le chat, ce que font les personnages, les attentes de la boîte à sons et le nombre de personnes en ligne sont gardés dans la mémoire du serveur : ils repartent de zéro quand il redémarre, sauf ce qu'une base Redis garde (voir « Garder la salle d'un redémarrage à l'autre »).
- Les liens personnels (`lib/people.js`, `api/people.js`) : le code est fait de 20 caractères tirés au hasard parmi 31 (ni 0, ni o, ni 1, ni i, ni l), en 5 groupes de 4, soit environ 99 bits ; peu importent les majuscules et les tirets. Le serveur n'en garde que l'empreinte SHA-256, comparée en temps constant ; une personne a jusqu'à 10 liens, chacun son code (`LINKS_MAX`). Le lien est `ADRESSE/?k=CODE`, avec `code=` devant quand un `ACCESS_CODE` est réglé. La page montre le code une fois au serveur (en-tête `x-key`), l'efface aussitôt de la barre d'adresse, et le serveur répond par un cookie signé `sr_person`, pour ce navigateur et cette personne, quel que soit le lien ouvert : il est vérifié à chaque requête. Il est signé avec le sceau de la personne, que seul **Remplacer ses liens** change : un lien de plus le laisse valable, des liens remplacés ou un accès retiré l'annulent aussitôt. Une adresse IP a droit à 20 mauvais codes par 10 minutes.
- Le mode de la salle, `open` (le départ, et ce que trouve un serveur qui n'a jamais servi cette fonction) ou `invite`, est gardé avec les personnes. Ouvert, une page sans lien reçoit de `/api/queue` exactement les mêmes champs qu'avant, et rien n'est refusé. Sur invitation, est invitée une page qui n'a ni lien, ni code VIP, ni le cookie de l'admin, et toute action d'un invité est refusée par le serveur, d'un 403 `guest` : `POST /api/queue`, `/api/secret`, `/api/secret-table`, `/api/secret-shop`, `/api/search`. `/api/queue` n'ajoute ses champs que quand ils s'appliquent : `guest` pour un invité, `guests` pour leur nombre, `me` (le prénom) pour qui est entré avec un lien, `linkRefused` et `linkLost` quand un lien ne compte pas ou plus ; et, pour l'admin seul, `mode` et le prénom `real` à côté des pseudos. Un invité est retiré des personnes en ligne : il n'a pas de personnage et son vote ne compte pas.
- `/api/people` est réservé à l'admin, d'après son cookie : à tout autre, le serveur répond comme pour une route qui n'existe pas. Ses actions comptent dans les mêmes plafonds que les autres actions de l'admin.
- L'activité est une liste dans Redis, `sr:activity`, tenue par `pushCapped` à 5 000 lignes et relue au démarrage ; ce qui n'a pas pu y être écrit pendant une panne l'est dès que Redis revient. Les comptes par personne et par jour (jours de Paris) sont dans `sr:people`, avec les personnes, le mode et les navigateurs entrés avec un lien ; rien n'y est écrit tant que la fonction n'a pas servi. Sans Redis, tout vit en mémoire. Une sauvegarde de la version 1, d'avant les liens multiples (un code par personne), se relit telle quelle : chacun garde son lien, et ses navigateurs déjà entrés restent entrés.
- La sauvegarde n'ajoute aucune dépendance : le client Redis (`lib/redis.js`) parle directement le protocole de Redis (RESP2). Chaque partie de la salle se décrit elle-même (`dump…`, `restore…`, avec un numéro de version) ; une sauvegarde d'une version inconnue, ou abîmée, est laissée de côté avec une ligne dans le journal du serveur, puis remplacée au changement suivant. `lib/store.js` offre aussi à la suite quelques fonctions documentées pour garder d'autres données : `getJson`, `setJson`, `pushCapped`, `range`, `ready`, `status`.
