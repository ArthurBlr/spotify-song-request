<!-- Who may act: everyone, or only those with a personal link (lib/people.js). The links
     and the activity are in a dialog of their own (ui/people/); the switch between the two
     modes is here, behind a question that says who it would leave watching. -->
<script>
  // @ts-check
  import { getContext } from 'svelte';

  let { view } = $props();
  const page = getContext('page');

  const data = $derived(view.data);
  const invite = $derived(data.mode === 'invite');
  let busy = $state(false);

  /** The question asked before switching the room to `next`, from what /api/people says: [title, text, yes]. */
  function switchQuestion(next, people) {
    if (next === 'open') {
      const guests = people.present.guests;
      return [
        'Rouvrir à tous',
        'Tout le monde pourra de nouveau demander, voter, écrire et jouer des sons, avec ou sans lien. Les liens continuent de marcher, et l’activité d’être notée.' +
          (guests ? `\n\n${guests} ${guests > 1 ? 'invités retrouveront' : 'invité retrouvera'} la main tout de suite.` : ''),
        'Rouvrir',
      ];
    }
    const linked = people.people.filter((one) => !one.revoked);
    const opened = linked.filter((one) => one.lastSeen).length;
    // A VIP code counts as an invitation: those who hold one keep their hand.
    const vips = people.present.vips ?? 0;
    const without = people.present.unlinked - vips;
    const holders = linked.length
      ? `${linked.length} ${linked.length > 1 ? 'personnes ont' : 'personne a'} un lien, dont ${opened} ${opened > 1 ? 'l’ont' : 'l’a'} déjà ouvert.`
      : 'Personne n’a encore de lien : tout le monde, sauf toi et les codes VIP, passera en invité.';
    const here = without
      ? `En ce moment, ${without} ${without > 1 ? 'personnes en ligne n’ont ni lien ni code VIP : elles passeront' : 'personne en ligne n’a ni lien ni code VIP : elle passera'} en invité.`
      : 'En ce moment, personne en ligne n’est sans lien ni code VIP.';
    const kept = vips ? `\n${vips} ${vips > 1 ? 'personnes ont un code VIP sans lien : elles gardent' : 'personne a un code VIP sans lien : elle garde'} la main.` : '';
    return [
      'Passer sur invitation',
      `Seuls les navigateurs entrés avec un lien personnel ou un code VIP, et toi, pourront demander, voter, écrire ou jouer des sons. Les autres verront et entendront tout, sans rien toucher.\n\n${holders}\n${here}${kept}`,
      'Passer sur invitation',
    ];
  }

  /** The links and the activity, in a dialog of their own, fetched the first time it opens. */
  async function openPeople() {
    try {
      const people = await import('../people/people.js');
      people.openPeople(page);
    } catch (err) {
      console.error(err);
      page.toast('Impossible d’ouvrir la liste pour l’instant. Réessaie dans un instant.', 'error');
    }
  }

  async function switchMode() {
    const next = invite ? 'open' : 'invite';
    busy = true;
    try {
      // Counted now, for the question to say who it would leave watching.
      const people = await page.api('/api/people');
      busy = false;
      if (!(await page.confirm(...switchQuestion(next, people)))) return;
      busy = true;
      await page.api('/api/people', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: next }),
      });
    } catch (err) {
      if (!page.handleGate(err)) page.toast(err.message, 'error');
    } finally {
      busy = false;
    }
    page.refreshQueue();
  }
</script>

<dl class="admin-state">
  <div>
    <dt>Salle</dt>
    <dd id="admin-access" class={{ invite }}>
      {invite ? `sur invitation${data.guests ? ` · ${data.guests} ${data.guests > 1 ? 'invités' : 'invité'}` : ''}` : 'ouverte à tous'}
    </dd>
  </div>
</dl>
<p id="admin-access-text" class="admin-lead">
  {invite
    ? 'Seuls ceux entrés avec leur lien personnel ou un code VIP agissent. Les autres regardent et écoutent.'
    : 'Tout le monde demande, vote, écrit et joue des sons. Les liens personnels servent à savoir qui est qui.'}
</p>
<div class="admin-actions">
  <button id="admin-people-open" class="admin-button" type="button" aria-haspopup="dialog" onclick={openPeople}>👥 Accès et activité</button>
  <button
    id="admin-mode"
    class="admin-button"
    type="button"
    aria-label={invite ? 'Rouvrir la salle à tous, avec ou sans lien' : 'Passer la salle sur invitation : seuls les liens personnels et les codes VIP agissent'}
    disabled={busy}
    onclick={switchMode}
  >
    {invite ? '🔓 Rouvrir à tous' : '🔒 Sur invitation'}
  </button>
</div>
