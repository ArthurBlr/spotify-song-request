// @ts-check
// Times, counts and deeds, as « Accès et activité » says them.

export const time = (at) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
export const dayStart = (at) => new Date(at).setHours(0, 0, 0, 0);

/** How many days before `now` a moment was: 0 today, 1 yesterday. */
export const daysAgo = (at, now) => Math.round((dayStart(now) - dayStart(at)) / 86_400_000);

/** When something happened: 14:05 today, hier 14:05, lun. 14:05 within the week, 3 déc. 14:05 before. */
export function when(at, now) {
  const days = daysAgo(at, now);
  if (days <= 0) return time(at);
  if (days === 1) return `hier ${time(at)}`;
  const date = new Date(at);
  if (days < 7) return `${date.toLocaleDateString('fr-FR', { weekday: 'short' })} ${time(at)}`;
  return `${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} ${time(at)}`;
}

/** The day a line of the history is under: Aujourd’hui, Hier, or the date in full. */
export function dayOf(at, now) {
  const days = daysAgo(at, now);
  if (days <= 0) return 'Aujourd’hui';
  if (days === 1) return 'Hier';
  return new Date(at).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Where a person stands: [state, words]. */
export function standing(person, now) {
  if (person.revoked) return ['revoked', `Accès retiré ${when(person.revoked, now).replace(/^(\d)/, 'à $1')}`];
  if (person.online) return ['online', person.browsers > 1 ? `En ligne · ${person.browsers} navigateurs` : 'En ligne'];
  if (!person.lastSeen) return ['never', 'Lien pas encore ouvert'];
  const minutes = Math.floor((now - person.lastSeen) / 60_000);
  const seen = minutes < 1 ? 'à l’instant' : minutes < 60 ? `il y a ${minutes} min` : when(person.lastSeen, now).replace(/^(\d)/, 'à $1');
  return ['away', `Vu ${seen}${person.browsers > 1 ? ` · ${person.browsers} navigateurs` : ''}`];
}

/** A time online, in minutes: 1 h 20, 12 min, or a dash. */
export function online(minutes) {
  if (!minutes) return '—';
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${String(rest).padStart(2, '0')}` : ''}`;
}

export const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

const quoted = (detail) => `« ${detail?.title ?? '?'} »`;
const versus = (detail) => (detail?.against ? ` contre ${detail.against}` : '');

/** What an entry of the history says, after the one who did it. */
export function deed({ kind, detail, admin, guest }) {
  switch (kind) {
    case 'in':
      return guest ? 'regarde en invité' : 'entre dans la salle';
    case 'add':
      return detail?.moved ? `redemande ${quoted(detail)}, qui remonte en tête` : `demande ${quoted(detail)}${detail?.artist ? ` · ${detail.artist}` : ''}`;
    case 'remove':
      return `retire ${quoted(detail)} de la file`;
    case 'skip':
      return `vote pour passer ${quoted(detail)}`;
    case 'pause':
      return 'met la musique en pause';
    case 'play':
      return 'relance la musique';
    case 'travel':
      return `emmène la salle ${detail?.where ?? 'ailleurs'}`;
    case 'playlist':
      return detail?.updated ? `met à jour la playlist « ${detail?.name} »` : `ajoute la playlist « ${detail?.name} » (${detail?.count ?? '?'} titres)`;
    case 'launch':
      return `lance la playlist « ${detail?.name} »`;
    case 'stop':
      return detail?.count > 1 ? `arrête les ${detail.count} playlists en fond` : `arrête la playlist « ${detail?.name} »`;
    case 'mix':
      return `mélange la playlist « ${detail?.name} » à celles en fond`;
    case 'unmix':
      return `retire la playlist « ${detail?.name} » du mélange`;
    case 'drop':
      return `supprime la playlist « ${detail?.name} »`;
    case 'jail':
      return admin ? `envoie ${detail?.target} en prison` : `vote pour envoyer ${detail?.target} en prison`;
    case 'jailed':
      return detail?.by === 'admin' ? 'part en prison, sur décision de l’admin' : 'part en prison, sur un vote de la salle';
    case 'release':
      return `libère ${detail?.target}`;
    case 'backroom':
      return 'descend dans l’arrière-salle du cuistot';
    case 'pass':
      return `passe ${quoted(detail)}`;
    case 'bump':
      return `remonte ${quoted(detail)} en tête`;
    case 'clear':
      return `vide la file (${plural(detail?.count ?? 0, 'titre', 'titres')})`;
    case 'erase':
      return `efface un message de ${detail?.target}`;
    // The games of the room (lib/games.js): `title` is the game's, `against` who else played,
    // `to` whom a game was offered from their character.
    case 'game-open':
      return `ouvre une partie de « ${detail?.title} »${detail?.to ? ` et y défie ${detail.to}` : ''}`;
    case 'game-won':
      return `gagne une partie de « ${detail?.title} »${versus(detail)}${detail?.how === 'time' ? ', au temps' : detail?.how === 'gave-up' ? ', par abandon' : ''}`;
    case 'game-draw':
      return `fait match nul à « ${detail?.title} »${detail?.against ? ` avec ${detail.against}` : ''}`;
    case 'game-forfeit':
      return `${detail?.how === 'time' ? 'perd au temps' : 'abandonne'} une partie de « ${detail?.title} »${versus(detail)}`;
    default:
      return kind;
  }
}
