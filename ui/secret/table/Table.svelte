<!-- The table of the back room, close up: the felt, the dealer's hand and this player's,
     the others at their places round it, and the buttons of the bet and of the hand.
     table.svelte.js says what lies on it, and plays; this only draws it. -->
<script>
  import { getContext } from 'svelte';

  import Picture from '../../shared/Picture.svelte';
  import { attach, CHIPS, dealHand, detach, draw, stake, standHand, unstake, view } from './table.svelte.js';

  // `page`: { fold() }: the room closes the table from its ▾, and its chip with it.
  let { page } = $props();

  const pictureOf = getContext('pictureOf');

  let panel;

  $effect(() => {
    const node = panel;
    attach(node);
    return () => detach(node);
  });
</script>

{#snippet card(one)}
  <span class={['bj-card', one.red && 'red', one.turned && 'turned']} data-card={one.key} role="img" aria-label={one.label} style:animation-delay={one.delay === null ? null : `${one.delay}ms`}
    ><b aria-hidden="true">{one.rank}</b><svg aria-hidden="true"><use href="#bj-suit-{one.suit}" /></svg><svg aria-hidden="true"><use href="#bj-suit-{one.suit}" /></svg></span
  >
{/snippet}

{#snippet row(name, who, label)}
  {@const hand = view.hands[name]}
  {@const total = view.totals[name]}
  <div class="bj-row {name}">
    <span class="bj-who" aria-hidden="true">{who}</span>
    <div class="bj-hand bj-{name}" role="group" aria-label={label}>
      {#each hand.cards as one (one.id)}{@render card(one)}{/each}{#if hand.back}{#key hand.back.id}<span
            class="bj-card back"
            role="img"
            aria-label="Carte cachée"
            style:animation-delay="{hand.back.delay}ms"
          ></span>{/key}{/if}
    </div>
    <span class={['bj-total', `bj-${name}-total`, total.over && 'over', total.best && 'best']}>{total.text}</span>
  </div>
{/snippet}

<dialog class="den-table" aria-label="Table de blackjack" bind:this={panel}>
  <!-- The four suits, drawn once and used by every card. -->
  <svg class="bj-defs" aria-hidden="true">
    <symbol id="bj-suit-0" viewBox="0 0 24 24"><path d="M12 2C8 7 3 10 3 14.2 3 16.9 5 18.8 7.5 18.8c1.5 0 2.7-.6 3.5-1.7-.2 1.9-1 3.7-2.5 4.9h7c-1.5-1.2-2.3-3-2.5-4.9.8 1.1 2 1.7 3.5 1.7 2.5 0 4.5-1.9 4.5-4.6C21 10 16 7 12 2z" /></symbol>
    <symbol id="bj-suit-1" viewBox="0 0 24 24"><path d="M12 21.5C5 15.5 2 12 2 8.3 2 5.4 4.2 3.2 6.9 3.2c2 0 3.9 1.1 5.1 3 1.2-1.9 3.1-3 5.1-3 2.7 0 4.9 2.2 4.9 5.1 0 3.7-3 7.2-10 13.2z" /></symbol>
    <symbol id="bj-suit-2" viewBox="0 0 24 24"><path d="M12 1.5 20.5 12 12 22.5 3.5 12z" /></symbol>
    <symbol id="bj-suit-3" viewBox="0 0 24 24"><circle cx="12" cy="7" r="4.6" /><circle cx="6.4" cy="13.8" r="4.6" /><circle cx="17.6" cy="13.8" r="4.6" /><path d="M11 10h2c0 5 .8 9 2.5 12h-7c1.7-3 2.5-7 2.5-12z" /></symbol>
  </svg>
  <div class="bj-head">
    <h2 class="eyebrow">Blackjack</h2>
    <p class="bj-chips">Jetons <b>{view.chips}</b></p>
    <button class="bj-fold" type="button" aria-label="Quitter la table" onclick={() => page.fold()}>▾</button>
  </div>
  <div class={['bj-felt', view.looking && 'looking']}>
    <span class="bj-dealer" aria-hidden="true"></span>
    <div class="bj-cloth" aria-hidden="true"></div>
    <p class="bj-pot">{view.pot.label}<b>{view.pot.down}</b><i class={[view.pot.lost && 'lost']}>{view.pot.brought}</i></p>
    <p class="bj-line" role="status">{view.line}</p>
    {@render row('bank', 'Banque', 'La main de la banque')}
    {@render row('mine', 'Toi', 'Ta main')}
    <p class="bj-result" role="status" data-outcome={view.result.outcome}>{view.result.text}</p>
    <!-- The places of the others around the table: free until someone sits there. -->
    <div class="bj-spots" role="group" aria-label="Les autres joueurs à la table">
      {#each view.spots as spot (spot.at)}
        {@const seat = spot.seat}
        <div
          class={['bj-spot', !seat && 'free']}
          data-at={spot.at}
          data-outcome={spot.told ? (seat?.outcome ?? '') : undefined}
          data-key={spot.told ? (seat?.key ?? '') : undefined}
          aria-label={seat?.name}
          hidden={spot.hidden}
        >
          {#if seat}
            {#key seat.key}
              <span class="bj-spot-hand"
                ><span class="bj-spot-cards" role="group" aria-label="La main de {seat.name}">{#each seat.cards as one (one.id)}{@render card(one)}{/each}</span
                ><span class={['bj-spot-total', seat.total.over && 'over', seat.total.best && 'best']} hidden={!seat.cards.length}>{seat.total.text}</span></span
              ><span class="bj-spot-who"><Picture picture={pictureOf(`spot-${spot.at}`, seat.who)} /><span class="bj-spot-name">{seat.name}</span></span
              ><span class="bj-spot-state" aria-label={seat.said}>{seat.state}</span><b class="bj-spot-chips" aria-label="{seat.chips} jetons">{seat.chips}</b>
            {/key}
          {/if}
        </div>
      {/each}
    </div>
  </div>
  <div class="bj-controls" hidden={!view.controls.betsShown}>
    {#each CHIPS as value (value)}
      <button class="bj-chip" type="button" data-chip={value} aria-label="Miser {value} de plus" disabled={view.controls.chips[value]} onclick={() => stake(value)}>{value}</button>
    {/each}
    <button class="bj-clear" type="button" aria-label="Reprendre la mise" disabled={view.controls.clear} onclick={unstake}>×</button>
    <button class="button bj-deal" type="button" disabled={view.controls.deal} onclick={dealHand}>Miser</button>
  </div>
  <div class="bj-controls" hidden={!view.controls.movesShown}>
    <button class="button bj-hit" type="button" disabled={view.controls.hit} onclick={() => draw('hit')}>Carte</button>
    <button class="ghost bj-stand" type="button" disabled={view.controls.stand} onclick={standHand}>Rester</button>
    <button class="ghost bj-double" type="button" disabled={view.controls.double} onclick={() => draw('double', 'doubled')}>Doubler</button>
  </div>
  <!-- What the table waits for, when there is nothing to press. -->
  <p class="bj-controls bj-wait" role="status" hidden={!view.controls.waitShown}>{view.controls.wait}</p>
</dialog>
