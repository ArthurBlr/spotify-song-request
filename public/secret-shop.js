// The counter of the back room, beside the table: there the chips buy avatar
// items. secret-room.js opens it from its chips over the floor; this module
// builds it, and secret.css draws it. The server sells (api/secret-shop.js):
// this page shows what it answers, each piece on this browser's own
// character, and asks for the one pressed. A piece bought is in the avatar
// editor at the next poll, which the server asks of every page at once.

import { myPortraitWith } from './avatars.js';

// What the man behind the counter says: the dealer's voice, a notch lower.
const LINES = {
  welcome: 'Le comptoir. Ici, les jetons deviennent quelque chose.',
  poor: 'Rien à ta portée pour l’instant. La table est juste à côté.',
  all: 'Tu as tout pris. Je n’ai plus rien pour toi.',
  offline: 'La ligne est coupée là-haut. Réessaie dans un instant.',
  lost: 'Je n’ai pas compris. Réessaie.',
};
const boughtLine = (piece) =>
  piece.rare ? 'Le gros lot. Il brille, hein ? Pas un mot là-haut.' : `${piece.name}, emballé. Ça te va bien. Pas un mot là-haut.`;

const KINDS = { color: 'Couleur', extra: 'Accessoire', body: 'Corps' };

let api = null; // the page's way to the server (app.js)
let panel = null;
let shop = null; // the counter as the server last told it
let busy = false; // a purchase is on its way: the buttons wait
let told = null; // what secret-room.js does with the chips the server gives: the table and its chip show them too

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** "1 000": a count of chips as the page writes its numbers. */
const count = (chips) => chips.toLocaleString('fr-FR');

const part = (name) => panel.querySelector(`.shop-${name}`);

function say(line) {
  part('line').textContent = LINES[line] ?? line;
}

/** Asks the counter, or buys `id` at it: the counter as the server has it after, and what was bought. */
async function ask(id) {
  try {
    const answer = await api('/api/secret-shop', id && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ buy: id }) });
    return answer;
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    const line = err.code === 'network' ? LINES.offline : (err.data?.message ?? LINES.lost);
    return { line, shop: err.data?.shop ?? null };
  }
}

/** The line for a counter just opened: what can be had with the chips there are. */
function openingLine() {
  const left = shop.pieces.filter((piece) => !piece.owned);
  if (!left.length) return 'all';
  return left.some((piece) => piece.price <= shop.chips) ? 'welcome' : 'poor';
}

/** One piece of the counter: its picture on this browser's character, its name and price, and its button. */
function row(piece) {
  const item = el('li', 'shop-piece');
  item.classList.toggle('owned', piece.owned);
  item.classList.toggle('rare', piece.rare);
  const picture = item.appendChild(el('span', 'shop-picture'));
  picture.setAttribute('aria-hidden', 'true');
  picture.append(myPortraitWith(piece.list, piece.n));
  const words = item.appendChild(el('span', 'shop-words'));
  words.append(el('b', 'shop-name', piece.name), el('small', 'shop-kind', piece.rare ? `${KINDS[piece.list]} · rare` : KINDS[piece.list]));
  const price = item.appendChild(el('span', 'shop-price', count(piece.price)));
  price.setAttribute('aria-label', `${count(piece.price)} jetons`);
  const missing = piece.price - shop.chips;
  const button = item.appendChild(el('button', 'shop-buy'));
  button.type = 'button';
  if (piece.owned) {
    button.textContent = '✓ À toi';
    button.disabled = true;
    button.setAttribute('aria-label', `${piece.name} : déjà à toi`);
  } else if (missing > 0) {
    button.append(el('small', '', 'il manque'), count(missing));
    button.disabled = true;
    button.title = `Il manque ${count(missing)} jetons`;
    button.setAttribute('aria-label', `${piece.name} : il manque ${count(missing)} jetons`);
  } else {
    button.textContent = 'Prendre';
    button.setAttribute('aria-label', `Prendre ${piece.name} pour ${count(piece.price)} jetons`);
    button.addEventListener('click', () => buy(piece));
  }
  button.disabled ||= busy;
  return item;
}

/** Lays the counter as the server has it: the chips, and each piece with what it costs this browser. */
function lay() {
  if (!panel || !shop) return;
  part('chips').lastChild.textContent = count(shop.chips);
  const keep = part('list').scrollTop;
  part('list').replaceChildren(...shop.pieces.map(row));
  part('list').scrollTop = keep;
  told?.(shop.chips);
}

async function buy(piece) {
  if (busy || !panel) return;
  busy = true;
  for (const button of panel.querySelectorAll('.shop-buy')) button.disabled = true;
  const answer = await ask(piece.id);
  busy = false;
  if (!panel) return;
  if (answer.shop) shop = answer.shop;
  say(answer.bought ? boughtLine(answer.bought) : answer.line);
  lay();
  // The keyboard stays at the counter: its button was redrawn.
  (panel.querySelector('.shop-buy:not(:disabled)') ?? panel.querySelector('.bj-fold')).focus();
}

function build(before, fold) {
  panel = el('dialog', 'den-shop');
  panel.setAttribute('aria-label', 'Le comptoir');
  const head = panel.appendChild(el('div', 'shop-head'));
  head.append(el('h2', 'eyebrow', 'Le comptoir'));
  const chips = head.appendChild(el('p', 'shop-chips', 'Jetons '));
  chips.append(el('b', '', '…'));
  const close = head.appendChild(el('button', 'bj-fold', '▾'));
  close.type = 'button';
  close.setAttribute('aria-label', 'Quitter le comptoir');
  close.addEventListener('click', fold);
  const stage = panel.appendChild(el('div', 'shop-stage'));
  stage.appendChild(el('span', 'bj-dealer shop-clerk')).setAttribute('aria-hidden', 'true');
  stage.appendChild(el('p', 'shop-line')).setAttribute('role', 'status');
  const list = panel.appendChild(el('ul', 'shop-list'));
  list.setAttribute('aria-label', 'Ce qu’il y a au comptoir');
  before.before(panel);
}

/**
 * Opens the counter over the chips `before`, and asks the server what it has.
 * `server` is the page's way to the server; `chips(n)` is called with the
 * chips the server gives; `fold()` when its ▾ is pressed.
 */
export async function openShop({ api: server, before, chips, fold }) {
  api = server;
  told = chips;
  if (!panel) build(before, fold);
  panel.show();
  if (shop) lay();
  const answer = await ask();
  if (!panel?.open) return;
  if (answer.shop) {
    shop = answer.shop;
    lay();
  }
  say(answer.line ?? openingLine());
}

/** Closes the counter: it is as it was when it opens again. */
export function closeShop() {
  panel?.close();
}

/** Whether the counter is open. */
export const shopOpen = () => Boolean(panel?.open);

/** Takes the counter out of the page, on the way back up. */
export function dropShop() {
  panel?.close();
  panel?.remove();
  panel = null;
  busy = false;
}
