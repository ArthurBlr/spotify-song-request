// Which links are taken for a playlist or an album, and which are not: `npm test`.
// Reading the playlists themselves is tried in api.test.js, against fake services.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isPlaylistLink, personalCode } from '../public/links.js';
import { parseLink } from '../lib/sources.js';

test('the links of playlists and albums are known, as each service writes them', () => {
  const known = {
    'https://www.youtube.com/playlist?list=PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i': 'youtube playlist PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i',
    'https://music.youtube.com/playlist?list=OLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs&si=abc': 'youtube playlist OLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs',
    // A track opened from a playlist: the playlist is what the link is about here.
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i': 'youtube playlist PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i',
    'https://www.deezer.com/fr/playlist/908622995': 'deezer playlist 908622995',
    'deezer.com/album/302127': 'deezer album 302127',
    'https://open.spotify.com/playlist/37i9dQZF1DX4UtSsGT1Sbe?si=0123': 'spotify playlist 37i9dQZF1DX4UtSsGT1Sbe',
    'https://open.spotify.com/intl-fr/album/4aawyAB9vmqN3uQ7FjRGTy': 'spotify album 4aawyAB9vmqN3uQ7FjRGTy',
    'https://music.apple.com/fr/playlist/tubes-du-moment/pl.f4d106fed2bd41149aaacabb233eb5eb': 'apple playlist pl.f4d106fed2bd41149aaacabb233eb5eb',
    'https://music.apple.com/us/album/random-access-memories/617154241?i=617154366': 'apple album 617154241',
  };
  for (const [link, expected] of Object.entries(known)) {
    const { source, kind, id } = parseLink(link) ?? {};
    assert.equal(`${source} ${kind} ${id}`, expected, link);
  }
  assert.equal(parseLink('https://music.apple.com/us/album/x/617154241').country, 'us');
});

test('anything else is not a playlist', () => {
  const unknown = [
    '',
    'Daft Punk',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ',
    'https://www.youtube.com/playlist?list=../../etc',
    'https://www.deezer.com/fr/track/3135556',
    'https://open.spotify.com/track/37i9dQZF1DX4UtSsGT1Sbe',
    'https://open.spotify.com/playlist/short',
    'https://music.apple.com/fr/artist/daft-punk/5468295',
    // A host that only looks like one of the four.
    'https://open.spotify.com.example.org/playlist/37i9dQZF1DX4UtSsGT1Sbe',
    'https://example.org/?u=https://www.deezer.com/playlist/908622995',
    'http://127.0.0.1:2333/playlist/1',
  ];
  for (const link of unknown) assert.equal(parseLink(link), null, link);
});

test('the search field takes a playlist link for a playlist, and a video link for a title', () => {
  assert.equal(isPlaylistLink('https://www.youtube.com/playlist?list=PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i'), true);
  assert.equal(isPlaylistLink('  https://open.spotify.com/playlist/37i9dQZF1DX4UtSsGT1Sbe?si=0123 '), true);
  assert.equal(isPlaylistLink('deezer.com/album/302127'), true);
  // A track opened from a playlist is the track that was asked for.
  assert.equal(isPlaylistLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i'), false);
  for (const text of ['', 'Daft Punk', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.deezer.com/fr/track/3135556']) {
    assert.equal(isPlaylistLink(text), false, text);
  }
});

test('a pasted personal link gives its code, whole, in a sentence or alone', () => {
  const code = 'k7pm-3xqa-9fhd-2wtc-mnb4';
  assert.equal(personalCode(`https://radio.example/?k=${code}`), code);
  assert.equal(personalCode(`  Voici ton lien : https://radio.example/?place=roof&k=${code}#top \n`), code);
  assert.equal(personalCode(`radio.example/?k=${code}`), code);
  assert.equal(personalCode(code), code);
  assert.equal(personalCode('K7PM 3XQA 9FHD 2WTC MNB4'), 'k7pm 3xqa 9fhd 2wtc mnb4');
  assert.equal(personalCode('k7pm3xqa9fhd2wtcmnb4'), 'k7pm3xqa9fhd2wtcmnb4');
  for (const text of ['', 'bonjour', 'https://radio.example/', 'https://radio.example/?code=abcd', 'k7pm-3xqa', 'https://radio.example/?k=%E0%A4%A']) {
    assert.equal(personalCode(text), '', text);
  }
});
