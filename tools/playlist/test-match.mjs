// Checks the title parsing and matching used by docs/playlist. Run: node tools/playlist/test-match.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const M = createRequire(import.meta.url)('../../docs/playlist/match.js');

let failed = 0;
function t(name, fn) { try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n     ', e.message); } }

const p = (title, channel = '', durationSec = 0) => M.parseTrack({ title, channel, durationSec });
const song = (name, artistName, sec = 0, albumName = '') => ({ id: name + artistName + albumName, attributes: { name, artistName, albumName, durationInMillis: sec * 1000 } });

t('artist - title with official video', () => {
  const r = p('Rick Astley - Never Gonna Give You Up (Official Music Video)', 'Rick Astley');
  assert.equal(r.artist, 'Rick Astley'); assert.equal(r.title, 'Never Gonna Give You Up');
});
t('VEVO channel, no dash', () => {
  const r = p('Shake It Off (Official Video)', 'TaylorSwiftVEVO');
  assert.equal(r.artist, 'Taylor Swift'); assert.equal(r.title, 'Shake It Off');
});
t('Topic channel keeps dashes in the song name', () => {
  const r = p('Hey Jude - Remastered 2015', 'The Beatles - Topic');
  assert.equal(r.artist, 'The Beatles'); assert.equal(r.title, 'Hey Jude - Remastered 2015');
});
t('feat. split off', () => {
  const r = p('Calvin Harris - This Is What You Came For (Official Video) ft. Rihanna', 'CalvinHarrisVEVO');
  assert.equal(r.artist, 'Calvin Harris'); assert.equal(r.title, 'This Is What You Came For'); assert.equal(r.feat, 'Rihanna');
});
t('"with" inside a title is kept', () => {
  assert.equal(p('Sam Smith - Dancing With A Stranger', '').title, 'Dancing With A Stranger');
});
t('pipe suffix and lyrics', () => {
  const r = p('Burna Boy - Last Last [Official Music Video] | Lyrics', 'Burna Boy');
  assert.equal(r.title, 'Last Last');
});
t('remix kept in title', () => {
  assert.match(p('Dua Lipa - Levitating (DaBaby Remix)', '').title, /Remix/);
});
t('artist "song" format', () => {
  const r = p('Wizkid "Essence" ft. Tems', 'StarBoy TV');
  assert.equal(r.artist, 'Wizkid'); assert.equal(r.title, 'Essence');
});
t('pasted line', () => {
  const r = p('Adele - Hello');
  assert.equal(r.query, 'Adele Hello');
});

t('right song scores as matched', () => {
  const r = p('Adele - Hello (Official Music Video)', 'AdeleVEVO', 367);
  const s = M.scoreCandidate(r, song('Hello', 'Adele', 295));
  assert.equal(M.statusFor(s), 'matched', 'score ' + s.toFixed(2));
});
t('live version loses to studio', () => {
  const r = p('Adele - Hello', '', 295);
  const ranked = M.rank(r, [song('Hello (Live at the NYC)', 'Adele', 300), song('Hello', 'Adele', 295)]);
  assert.equal(ranked[0].song.attributes.name, 'Hello');
});
t('wrong artist with same title is not matched', () => {
  const r = p('Adele - Hello', '', 295);
  const s = M.scoreCandidate(r, song('Hello', 'Lionel Richie', 250));
  assert.notEqual(M.statusFor(s), 'matched', 'score ' + s.toFixed(2));
});
t('remastered album title still matches', () => {
  const r = p('Hey Jude - Remastered 2015', 'The Beatles - Topic', 431);
  assert.equal(M.statusFor(M.scoreCandidate(r, song('Hey Jude (Remastered 2015)', 'The Beatles', 431))), 'matched');
});
t('featured artist in Apple artist field', () => {
  const r = p('Calvin Harris - This Is What You Came For ft. Rihanna', '', 222);
  assert.equal(M.statusFor(M.scoreCandidate(r, song('This Is What You Came For (feat. Rihanna)', 'Calvin Harris', 222))), 'matched');
});
t('accents and case', () => {
  const r = p('Beyoncé - HALO', '');
  assert.equal(M.statusFor(M.scoreCandidate(r, song('Halo', 'Beyonce'))), 'matched');
});
t('non-Latin titles', () => {
  const r = p('BTS (방탄소년단) - 봄날 (Spring Day)', 'HYBE LABELS');
  assert.ok(M.scoreCandidate(r, song('봄날 Spring Day', 'BTS')) >= M.CHECK);
});

t('playlist id from links', () => {
  assert.equal(M.parsePlaylistId('https://www.youtube.com/playlist?list=PLabc123DEF456'), 'PLabc123DEF456');
  assert.equal(M.parsePlaylistId('https://music.youtube.com/playlist?list=OLAK5uy_abcdefghijk&si=x'), 'OLAK5uy_abcdefghijk');
  assert.equal(M.parsePlaylistId('youtube.com/watch?v=dQw4w9WgXcQ&list=PLxyz0987654'), 'PLxyz0987654');
  assert.equal(M.parsePlaylistId('PLxyz0987654'), 'PLxyz0987654');
  assert.equal(M.parsePlaylistId('hello'), '');
});
t('ISO durations', () => {
  assert.equal(M.isoDuration('PT3M45S'), 225);
  assert.equal(M.isoDuration('PT1H2M'), 3720);
  assert.equal(M.isoDuration('PT59S'), 59);
});

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
