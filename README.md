# Song request

Une page web où tes collègues cherchent un titre et l'ajoutent à **ta** file d'attente Spotify. Eux n'ont besoin d'aucun compte.

<img src="docs/screenshot.png" alt="Aperçu : titre en cours avec le réglage du volume, le vote pour le passer et les réactions, recherche à gauche, file d'attente à droite, et les avatars des personnes en ligne en bas de l'écran" width="720">

Il te faut un compte Spotify **Premium** : Spotify l'exige pour créer une app et pour ajouter des titres à la file d'attente.

## 1. Créer ton app Spotify

1. Ouvre le [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) et clique sur **Create app**.
2. Nom et description : ce que tu veux, ils apparaîtront sur l'écran d'autorisation.
3. **Redirect URI** : mets exactement `http://127.0.0.1:3000/api/callback`.
4. Si le formulaire demande quelle API tu comptes utiliser, coche **Web API**. Accepte les conditions et enregistre.
5. Dans **Settings**, relève le **Client ID** et le **Client secret**.

## 2. Lancer la page

Trois façons de faire, à toi de choisir :

| | A. Sur ton ordinateur | B. Sur Vercel | C. Dans un conteneur |
| --- | --- | --- | --- |
| Mise en route | Une commande | Dix minutes de réglages | Dix minutes de réglages |
| Qui peut ouvrir la page | Les appareils sur le même réseau que toi | Tout le monde, d'où qu'il soit | Tout le monde, d'où qu'il soit |
| Disponible | Tant que le script tourne | En permanence | En permanence |
| File d'attente, votes et nombre de personnes en ligne | Exacts | Approximatifs, et la file peut se perdre | Exacts |
| Il te faut | [Node.js](https://nodejs.org) 20.12 ou plus récent | Un compte GitHub et un compte [Vercel](https://vercel.com) gratuit | [Docker](https://www.docker.com) et un compte chez un hébergeur d'images Docker, payant |

### A. Sur ton ordinateur

1. Récupère ce repo avec `git clone https://github.com/ArthurBlr/spotify-song-request.git`. Le bouton **Code → Download ZIP** marche aussi, mais sans les mises à jour automatiques.
2. Dans le dossier, lance :

   ```sh
   npm start
   ```

3. Réponds aux trois questions : Client ID, Client secret, et le code d'accès que tu donneras à tes collègues.
4. Ton navigateur s'ouvre sur Spotify : accepte l'autorisation.

Le terminal affiche alors le lien à partager :

```
Song request est prêt.
  Sur cet ordinateur : http://127.0.0.1:3000/?code=4821
  Pour tes collègues : http://192.168.1.23:3000/?code=4821   (même réseau que toi)
```

Les fois suivantes, `npm start` suffit : tes réponses sont enregistrées dans le fichier `.env`.

Pour passer à la dernière version, arrête la page (`Ctrl+C`) et relance `npm start` : il la récupère tout seul avant de démarrer. Ton `.env` est gardé, tu n'as rien à refaire. Il ne touche à rien si tu as modifié des fichiers du dossier.

À savoir :

- Laisse la fenêtre du terminal ouverte. `Ctrl+C` arrête la page.
- Au premier lancement, macOS ou Windows peut demander d'autoriser les connexions entrantes. Accepte, sinon tes collègues ne pourront pas ouvrir la page.
- Si ton ordinateur change de réseau, l'adresse à partager change. Elle est réaffichée à chaque lancement.

### B. Sur Vercel

**B1. Déployer**

[![Déployer sur Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FArthurBlr%2Fspotify-song-request&env=SPOTIFY_CLIENT_ID,SPOTIFY_CLIENT_SECRET,ACCESS_CODE&envDescription=Identifiants%20de%20ton%20app%20Spotify%20et%20code%20d%27acc%C3%A8s%20%C3%A0%20donner%20%C3%A0%20tes%20coll%C3%A8gues&envLink=https%3A%2F%2Fgithub.com%2FArthurBlr%2Fspotify-song-request%23b-sur-vercel&project-name=song-request&repository-name=song-request)

Le bouton copie ce repo sur ton GitHub, puis te demande trois valeurs :

| Variable | Valeur |
| --- | --- |
| `SPOTIFY_CLIENT_ID` | Le Client ID de l'étape 1 |
| `SPOTIFY_CLIENT_SECRET` | Le Client secret de l'étape 1 |
| `ACCESS_CODE` | Un code de ton choix, à donner aux personnes autorisées à demander des titres |

Une fois le déploiement terminé, relève l'adresse de ton site, par exemple `https://song-request-abc.vercel.app`. Prends l'adresse principale du projet (rubrique **Domains**), pas celle d'un déploiement particulier.

> Tu préfères sans le bouton ? Clique sur **Use this template** en haut de ce repo, puis importe ta copie dans Vercel avec **Add New → Project** et renseigne les mêmes variables.

**B2. Déclarer ton adresse chez Spotify**

Dans ton app Spotify, **Settings → Redirect URIs**, ajoute :

```
https://TON-SITE.vercel.app/api/callback
```

L'adresse doit être exactement celle-ci, sans `/` à la fin. En cas de doute, ouvre ton site : la page d'accueil affiche l'adresse à copier.

**B3. Relier ton compte Spotify**

1. Ouvre `https://TON-SITE.vercel.app/api/login` et accepte l'autorisation.
2. La page affiche un *refresh token*. Copie-le.
3. Dans Vercel, **Settings → Environment Variables**, ajoute `SPOTIFY_REFRESH_TOKEN` avec cette valeur.
4. Dans **Deployments**, ouvre le menu du dernier déploiement et choisis **Redeploy**. Sans ça, la nouvelle variable n'est pas prise en compte.

Le lien à partager est `https://TON-SITE.vercel.app/?code=TON_CODE`.

### C. Dans un conteneur

Le `Dockerfile` du repo fait tourner la page chez un hébergeur d'images Docker. Les étapes ci-dessous sont celles d'[Arkya](https://arkya.gg), hébergeur français ; ailleurs, seules les commandes changent.

**C1. Déployer**

Crée un jeton sur [app.arkya.gg/cles](https://app.arkya.gg/cles), puis, dans le dossier du repo :

```sh
npm install -g @arkyanet/cli
ark login
ark init
ark deploy
```

`ark init` crée l'application, ce qui est payant, et écrit `arkya.json`. `ark deploy` construit l'image, l'envoie et affiche l'adresse de ta page, par exemple `https://song-request-a1b2c3d.arkya.app`.

**C2. Renseigner les variables**

Dans l'espace client d'Arkya, onglet **Variables** de l'application :

| Variable | Valeur |
| --- | --- |
| `PUBLIC_URL` | L'adresse de ta page, sans `/` à la fin |
| `SPOTIFY_CLIENT_ID` | Le Client ID de l'étape 1 |
| `SPOTIFY_CLIENT_SECRET` | Le Client secret de l'étape 1 |
| `ACCESS_CODE` | Un code de ton choix, à donner aux personnes autorisées à demander des titres |

Laisse `"env": {}` dans `arkya.json` : sinon `ark deploy` remplace ces variables par celles du fichier.

**C3. Relier ton compte Spotify**

1. Dans ton app Spotify, **Settings → Redirect URIs**, ajoute `https://TON-ADRESSE/api/callback`.
2. Ouvre `https://TON-ADRESSE/api/login` et accepte l'autorisation.
3. Copie le *refresh token* affiché dans une variable `SPOTIFY_REFRESH_TOKEN`. Enregistrer les variables relance l'application.

Le lien à partager est `https://TON-ADRESSE/?code=TON_CODE`.

À savoir :

- Garde un seul exemplaire et pas de mise en veille : la file d'attente est dans la mémoire du serveur, et c'est lui qui donne les titres à Spotify.
- La file repart de zéro à chaque déploiement ou redémarrage.

## Utilisation

- Lance de la musique sur Spotify, sur n'importe quel appareil. Les titres demandés attendent que la musique tourne.
- Partage le lien avec le code. Le navigateur de chacun le retient après la première visite. Tu peux aussi donner l'adresse et le code séparément.
- Dans la recherche, on peut taper un titre, un artiste, ou coller un lien Spotify.
- Sous le titre en cours, une barre montre où en est la lecture. La page passe au titre suivant dès que celui-ci se termine.
- La file d'attente a son propre volet : à côté de la recherche sur un écran large, dans un onglet sur téléphone. Elle liste les titres demandés depuis la page, dans l'ordre où ils passeront, puis ce que Spotify joue ensuite de lui-même (ta playlist, tes propres ajouts).
- La page garde elle-même les titres demandés, et n'en donne qu'un à Spotify, dans les 30 dernières secondes du titre en cours : Spotify ne permet ni de retirer un titre de sa file, ni de changer l'ordre. Dans l'appli Spotify, tu ne vois donc que le prochain titre demandé.
- Une croix ✕ retire un titre de la file. Tout le monde peut retirer n'importe quel titre, sauf celui qui est déjà parti chez Spotify (marqué d'un 🔒) : celui-là, il faut voter pour le passer quand il arrive.
- Demander un titre déjà dans la file le fait remonter en tête.
- Le bouton **Passer** sert à voter pour passer le titre en cours. Il est passé dès que plus de la moitié des personnes en ligne ont voté : 2 votes pour 3 personnes, 3 pour 4. Quand on est seul sur la page, un vote suffit. Le prochain titre demandé passe alors tout de suite.
- Le bouton **Pause** met la musique en pause, **Reprendre** la relance. Tout le monde peut s'en servir, sans vote ni attente.
- Dans la file d'attente, chaque titre demandé depuis la page porte l'avatar et le pseudo de la personne qui l'a ajouté. Quand il passe, son pseudo s'affiche sous le titre, et son personnage grossit un peu et passe sous le projecteur, un disque au-dessus de la tête, le temps du morceau. La foule applaudit à la fin.
- Les boutons **−** et **+** règlent le volume de Spotify par pas de 10 %. Depuis la page, il ne monte jamais au-dessus de 50 % et ne descend jamais sous 10 %. Toi, tu restes libre de le régler comme tu veux dans Spotify : si tu dépasses 50 %, la page permet seulement de le baisser.
- Le décor derrière la page change à chaque nouveau titre. Ce sont quinze lieux d'une même mégapole et de ses alentours, chacun à son heure : une voie rapide qui entre en ville, une laverie et son pressing, une jetée et sa grande roue face au port, un ring où boxent deux robots au fond d'un parking, un carrefour de nuit au pied des tours, une salle de jeux avec arcade, piste de danse et bowling, une piscine sur un toit, un comptoir de nouilles, un avant-poste minier sur une lune, un quai de métro, un cinéma en plein air dans le désert, une radio pirate, un atelier où des robots réparent des voitures, une piste de ski, puis une serre. Un tube de lumière traverse l'écran et dessine le nouveau lieu. Chaque lieu ou presque annonce le prochain titre demandé : des panneaux sur la route, l'écran du cinéma, le tableau du ring, l'ardoise du restaurant. Quand la musique est en pause, le décor se met au repos : la voiture freine, les enseignes s'éteignent.
- Le bouton **Décor**, en haut de la page, range la page et ne laisse que le décor, les personnages et le titre en cours, en grand : pratique pour un écran qui reste allumé. Échap ou un clic sur le décor pour revenir ; le choix est gardé dans le navigateur.
- Le décor répond à ce que font les gens : un feu d'artifice quand plusieurs personnes envoient 🔥 en même temps, des gyrophares quand quelqu'un part en prison, une étoile filante quand un titre est ajouté. Rien de tout cela ne joue quand l'onglet est caché, ni pour les personnes qui demandent moins d'animations.
- Sur ton ordinateur (adresse en `localhost`), un bouton **Décor suivant** fait défiler les lieux, et `?place=sea` dans l'adresse (ou `grid`, `laundry`, `pit`, `street`, `gamehall`, `roof`, `noodles`, `space`, `metro`, `desert`, `radio`, `garage`, `ski`, `greenhouse`) en garde un seul.
- Le nombre de personnes en ligne s'affiche en haut de la page. Il compte les navigateurs où la page est ouverte et visible.
- Chaque personne en ligne a un petit personnage qui se promène en bas de l'écran, et qui danse quand la musique tourne. Le bouton **Mon avatar** sert à choisir son style (contours néon ou pixels), sa couleur, sa forme, un accessoire et un pseudo. Le pseudo est visible par tous ceux qui ont la page ouverte.
- Sous les réactions, une rangée de boutons fait danser ton personnage (tourner, sauter, saluer) ou lui fait dire quelques mots (« Encore ! », « Bof… », « Monte le son ! »).
- Un clic sur le personnage de quelqu'un d'autre permet de lui envoyer un 👏 ou un ❤️, qui vole du tien jusqu'au sien, ou de voter pour l'envoyer en prison.
- La prison : quand plus de la moitié des personnes en ligne ont voté contre quelqu'un, et au moins deux, son personnage passe 10 minutes derrière les barreaux, à gauche de l'écran. Pendant ce temps il voit tout et ne touche à rien : ni demande, ni vote, ni volume, ni pause, ni réaction. Un vote compte 5 minutes, et le compteur s'affiche au-dessus de la tête de la personne visée.
- La page fait des bruitages : des applaudissements quand quelqu'un ajoute un titre et à la fin d'un titre demandé, une sirène de police quand quelqu'un part en prison, un trombone triste pour un vote pour passer, un souffle quand un titre remonte en tête, une corne de brume quand plusieurs personnes envoient un 🔥 en même temps. Ils sortent des ordinateurs et téléphones où la page est ouverte et visible, pas de l'enceinte qui joue la musique, et seulement une fois qu'on a touché la page : c'est une règle des navigateurs. Le bouton 🔊 en haut de la page les coupe pour ce navigateur.
- Qui détient un code VIP (voir « Comment c'est fait ») porte une couronne dorée au-dessus de son personnage, et a une table de mixage sous les réactions : corne, sirène, applaudissements, trombone, ba dum tss, tada, pew pew, scratch. Un appui, et tout le monde l'entend.
- Le **Journal**, sous la file d'attente, dit qui a fait quoi : titres ajoutés, remontés ou retirés, votes pour passer, volume, pause, votes pour la prison. Sur ton ordinateur, le terminal l'affiche aussi.
- Chaque personnage montre ce que son propriétaire vient de faire : une note quand il ajoute un titre, un 👎 quand il vote pour passer, un 🤫 ou un 🔊 quand il règle le volume. Quand plusieurs personnes envoient un 🔥 en même temps, toute la foule saute.
- Les émojis sous le titre en cours sont des réactions : un appui, et l'émoji s'envole au-dessus de ton personnage, sur l'écran de tout le monde. Les autres le voient en quelques secondes, 15 au plus pour la première réaction ; c'est pareil pour tout ce que font les personnages.

Quelques règles évitent les abus :

- Un titre en cours de lecture est refusé.
- Chaque navigateur attend 3 secondes entre deux demandes.
- Chaque navigateur attend 10 secondes entre deux réglages du volume.
- La file compte 50 titres au plus.

## À refaire tous les six mois

Spotify désactive l'autorisation six mois après que tu l'as donnée. La page affiche alors « La connexion au compte Spotify a expiré ».

- **Sur ton ordinateur** : ouvre `http://127.0.0.1:3000/api/login` et accepte de nouveau. C'est tout.
- **Sur Vercel** : refais l'étape B3 en remplaçant la valeur de `SPOTIFY_REFRESH_TOKEN`.
- **Dans un conteneur** : refais les points 2 et 3 de l'étape C3.

La page affichée après l'autorisation t'indique la date d'expiration : mets-toi un rappel.

## Réglages

Sur ton ordinateur, ils se trouvent dans le fichier `.env` ; relance `npm start` après un changement. Sur Vercel, dans **Settings → Environment Variables** ; redéploie après un changement. Dans un conteneur, dans les variables de ton hébergeur.

| Variable | Rôle | Par défaut |
| --- | --- | --- |
| `SPOTIFY_CLIENT_ID` | Identifiant de ton app Spotify | obligatoire |
| `SPOTIFY_CLIENT_SECRET` | Secret de ton app Spotify | obligatoire |
| `SPOTIFY_REFRESH_TOKEN` | Autorisation de ton compte, obtenue à la connexion | obligatoire |
| `ACCESS_CODE` | Code demandé aux visiteurs. Vide : la page est ouverte à tous | vide |
| `COOLDOWN_SECONDS` | Délai entre deux demandes d'un même navigateur. `0` : aucun délai | `3` |
| `VOLUME_MAX` | Volume le plus fort que les visiteurs peuvent régler, en %. `0` : pas de réglage du volume depuis la page | `50` |
| `VOLUME_MIN` | Volume le plus faible que les visiteurs peuvent régler, en % | `10` |
| `VIP_CODE_HASHES` | Empreintes SHA-256 de codes qui débloquent des choix d'avatar réservés (voir plus bas) | vide |
| `PUBLIC_URL` | Dans un conteneur seulement, et obligatoire : l'adresse de la page, comme `https://song-request-a1b2c3d.arkya.app` | vide |
| `PORT` | Sur ton ordinateur seulement : port de la page. Si tu le changes, change aussi la Redirect URI de l'étape 1 | `3000` |
| `HOST` | Sur ton ordinateur seulement : `127.0.0.1` rend la page invisible pour les autres appareils | `0.0.0.0` |
| `AUTO_UPDATE` | Sur ton ordinateur seulement : `0` empêche `npm start` de récupérer la dernière version | `1` |

## Dépannage

| Symptôme | Cause et solution |
| --- | --- |
| Spotify affiche « INVALID_CLIENT: Invalid redirect URI » | La Redirect URI déclarée dans ton app Spotify ne correspond pas exactement à l'adresse utilisée. Vérifie `http` ou `https`, le domaine, le port et l'absence de `/` final. |
| « Rien n'est en lecture sur Spotify » | Lance un titre : le volume et la pause ne se règlent que pendant une lecture. |
| « Spotify refuse le prochain titre » dans la file d'attente | Spotify n'accepte pas le titre que la page lui donne. La raison suit le message ; la page réessaie toute seule. |
| Sur Vercel, des titres demandés ne passent pas | Sur Vercel, la page ne donne un titre à Spotify que lorsque quelqu'un l'a ouverte, même dans un onglet en arrière-plan, au moment où le titre en cours se termine. Garde-la ouverte quelque part. |
| « Spotify refuse la demande » | Dans ton app Spotify, **Settings → User Management**, ajoute ton propre compte (nom et e-mail Spotify). |
| « Le compte Spotify relié doit être Premium » | L'abonnement Premium est obligatoire. |
| Les boutons de volume n'apparaissent pas | L'appareil qui joue la musique ne permet pas de régler son volume à distance : c'est souvent le cas des téléphones. Lance la lecture sur un ordinateur ou une enceinte connectée. Ils sont aussi absents quand rien n'est en lecture, ou si `VOLUME_MAX` vaut `0`. |
| Le volume baisse sur la page mais le son reste fort | La page règle le volume de Spotify, pas celui de l'ordinateur ou de l'enceinte. Baisse aussi celui-ci. |
| « La connexion au compte Spotify a expiré » | Voir « À refaire tous les six mois ». |
| Tes collègues n'arrivent pas à ouvrir le lien (script sur ton ordinateur) | Ils doivent être sur le même réseau que toi, et ton pare-feu doit autoriser Node.js. Certains Wi-Fi invités empêchent les appareils de se voir : dans ce cas, passe par Vercel. |
| « Le port 3000 est déjà pris » | Un autre programme l'utilise. Ferme-le, ou change `PORT`. |
| Sur Vercel, la page affiche toujours « Installation à terminer » | Une variable manque, ou tu n'as pas redéployé après l'avoir ajoutée. Les erreurs détaillées sont dans l'onglet **Logs**. |

## Comment c'est fait

| Élément | Contenu |
| --- | --- |
| `public/` | La page : HTML, CSS et JavaScript sans framework |
| `api/` | Une fonction par route : `login`, `callback`, `search`, `queue`. `queue` prend aussi les demandes, les retraits, les votes, la pause et le volume |
| `lib/` | Appels à Spotify, contrôle du code d'accès et des limites |
| `local-server.js` | Le script lancé par `npm start` |
| `update.js` | Lancé par `npm start` juste avant : récupère la dernière version |
| `Dockerfile` | L'image qui fait tourner `local-server.js` chez un hébergeur |
| `test/` | Tests, lancés par `npm test`. Ils simulent Spotify et ne demandent ni compte ni réseau |

- Aucune dépendance à installer. Les bruitages sont fabriqués par le navigateur (Web Audio) : aucun fichier son.
- Le Client secret et le refresh token restent côté serveur. Le navigateur des visiteurs ne les voit jamais.
- L'autorisation demandée à Spotify se limite à lire la lecture en cours et sa position, ajouter des titres à la file, passer au titre suivant, mettre en pause et régler le volume.
- Sur ton ordinateur, seul cet ordinateur peut relier ou changer le compte Spotify : `/api/login` est refusé aux autres appareils.
- Dans un conteneur, `PUBLIC_URL` dit au serveur qu'il est derrière le proxy de l'hébergeur : il n'écrit alors rien sur le disque, `/api/login` affiche le token comme sur Vercel, et l'adresse IP d'un visiteur est celle que le proxy ajoute.
- Les limites sont volontairement simples : chaque délai tient dans un cookie signé, et un plafond par adresse IP s'applique par 10 minutes : 30 demandes, 30 retraits, 30 pauses, 60 réglages du volume. Un autre cookie signé distingue les navigateurs, pour compter les personnes en ligne, donner un vote à chacune et savoir qui est en prison. Effacer ses cookies suffit à sortir de prison : ces limites découragent les abus entre collègues, pas une attaque déterminée. Garde un `ACCESS_CODE`.
- La file d'attente est gardée dans la mémoire du serveur. Le serveur donne le prochain titre à Spotify quand le titre en cours a moins de 30 secondes devant lui. Sur ton ordinateur, le script vérifie toutes les 10 secondes tant qu'un titre attend. Sur Vercel, rien ne tourne entre deux visites : ce sont les pages ouvertes qui le font, celles qui sont en arrière-plan passant une fois par minute et juste avant la fin du titre.
- Quelques choix d'avatar sont réservés à qui détient un code : deux couleurs animées, une forme et deux accessoires. Ce code donne aussi la couronne et la table de mixage. Le serveur ne connaît que l'empreinte SHA-256 du code, jamais le code. Son détenteur ouvre une fois la page avec `&vip=LE_CODE` au bout du lien ; le serveur lui répond par un cookie signé, et refuse ces choix à tous les autres. Une empreinte est fournie dans `lib/config.js`, celle de l'auteur ; pour ajouter la tienne, calcule-la avec `node -e "console.log(require('crypto').createHash('sha256').update('MON_CODE').digest('hex'))"` et mets-la dans `VIP_CODE_HASHES`.
- Le serveur compte les titres qui démarrent, et ce compte choisit le décor : tout le monde est au même endroit. Sur Vercel, chaque instance a son propre compte, et deux visiteurs peuvent voir deux lieux différents.
- Chaque avatar est gardé dans le navigateur de son propriétaire, qui le renvoie à chaque rafraîchissement : le serveur ne fait que le transmettre aux autres, et rien n'est perdu quand tu relances le script.
- Ce que font les personnages passe par le rafraîchissement de la page, toutes les 15 secondes. Dès que l'un d'eux fait quelque chose, la page se rafraîchit toutes les 3 secondes pendant 30 secondes, pour que la suite s'affiche vite.
- La file d'attente, les votes, la prison, le journal, ce que font les personnages et le nombre de personnes en ligne sont gardés dans la mémoire du serveur : ils repartent de zéro quand tu relances le script. Sur Vercel, les visiteurs peuvent être répartis sur plusieurs instances qui ne partagent pas leur mémoire, et une instance inutilisée un moment s'arrête : le compteur peut alors être sous-estimé, un titre passé avec moins de votes, et des titres demandés perdus.
