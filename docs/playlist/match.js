/* Playlist Converter: turning YouTube video titles into songs, and scoring Apple Music results.
   Plain functions with no network calls, so they run in the browser and in Node (tools/playlist/test-match.mjs). */
(function (root) {
  'use strict';

  // Words that mark a different recording. A mismatch here means "probably the wrong version".
  const VERSION_FLAGS = ['live', 'remix', 'acoustic', 'instrumental', 'karaoke', 'cover', 'slowed', 'sped up',
    'nightcore', '8d', 'demo', 'unplugged', 'reverb', 'a cappella', 'acapella', 'orchestral'];

  // Bracketed or trailing text that describes the video, not the song.
  const NOISE = /\b(official|video|audio|lyrics?|lyric video|visuali[sz]er|music video|m\/?v|hd|hq|4k|1080p|720p|full song|full album|explicit|clean|clip officiel|video oficial|videoclip|performance video|color coded|eng sub|sub español|prod\.?\s|out now|premiere|topic)\b/i;

  function stripDiacritics(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  // Lowercase, no accents or punctuation, single spaces. Keeps letters of every script.
  function norm(s) {
    return stripDiacritics(String(s || '').toLowerCase())
      .replace(/&/g, ' and ')
      .replace(/[’'`]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  // Remove "(Official Video)", "[Lyrics]", "| Official Audio" and the like, keeping "(Remix)", "(Live)" etc.
  function cleanTitle(raw) {
    let s = String(raw || '')
      .replace(/[“”«»]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/\s+/g, ' ');
    // Bracketed segments that are noise.
    s = s.replace(/[(\[【「{]([^)\]】」}]*)[)\]】」}]/g, (m, inner) => (NOISE.test(inner) ? ' ' : m));
    // Trailing "| Official Video" or "// Lyrics".
    s = s.replace(/\s*(\||\/\/|•)\s*[^|]*$/u, (m) => (NOISE.test(m) ? '' : m));
    // Unbracketed noise at the end: "Song Official Music Video".
    s = s.replace(/\s+(official\s+)?(music\s+video|lyric\s+video|video\s+oficial|official\s+(video|audio|visuali[sz]er))\s*$/i, '');
    s = s.replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').trim();
    return s.replace(/^[\s\-–—:|]+|[\s\-–—:|]+$/g, '').trim();
  }

  // Split off "feat. X" / "ft. X" / "(with X)".
  function splitFeat(s) {
    // "with" only counts inside brackets, so "Dancing with a Stranger" stays whole.
    const m = s.match(/[\s(\[]+(?:feat\.?|ft\.?|featuring)\s+([^)\]]+)[)\]]?/i) || s.match(/\s*[(\[]with\s+([^)\]]+)[)\]]/i);
    if (!m) return { main: s.trim(), feat: '' };
    return { main: (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(), feat: m[1].trim() };
  }

  // "TaylorSwiftVEVO" → "Taylor Swift", "Adele - Topic" → "Adele".
  function cleanChannel(ch) {
    let s = String(ch || '').trim();
    const topic = /\s+-\s+Topic$/i.test(s);
    s = s.replace(/\s+-\s+Topic$/i, '');
    if (/vevo$/i.test(s)) {
      s = s.replace(/vevo$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2');
    }
    s = s.replace(/\b(official|music|records|channel|tv)\b\s*$/i, '').trim();
    return { name: s, topic };
  }

  // Turn one YouTube entry (or a pasted line) into { artist, title, query }.
  function parseTrack(entry) {
    const raw = String(entry.title || '').trim();
    const ch = cleanChannel(entry.channel);
    let title = cleanTitle(raw);
    let artist = '';

    // Auto-generated "Artist - Topic" uploads already use the exact song name.
    if (ch.topic) {
      artist = ch.name;
    } else {
      const parts = title.split(/\s+[-–—~]\s+|\s*[–—]\s*/);
      if (parts.length >= 2 && parts[0] && parts[1]) {
        artist = parts.shift().trim();
        title = parts.join(' - ').trim();
      } else {
        // Artist "Song" format.
        const q = title.match(/^(.+?)\s+"([^"]+)"/);
        if (q) { artist = q[1].trim(); title = q[2].trim(); }
        else if (ch.name && !/^(various|unknown)/i.test(ch.name)) artist = ch.name;
      }
    }
    title = title.replace(/^"(.+)"$/, '$1').trim();

    const t = splitFeat(title);
    const a = splitFeat(artist);
    const feat = [t.feat, a.feat].filter(Boolean).join(', ');
    const cleanArtist = a.main.replace(/\s+[x×]\s+/gi, ' & ');
    const query = [cleanArtist, t.main].filter(Boolean).join(' ').replace(/[()\[\]"]/g, ' ').replace(/\s+/g, ' ').trim();
    return { raw, artist: cleanArtist, title: t.main, feat, query, durationSec: entry.durationSec || 0 };
  }

  function flagsOf(s) {
    const n = ' ' + norm(s) + ' ';
    return VERSION_FLAGS.filter((f) => n.includes(' ' + f + ' '));
  }

  function bigrams(s) {
    const t = s.replace(/\s+/g, '');
    const out = new Map();
    for (let i = 0; i < t.length - 1; i++) {
      const g = t.slice(i, i + 2);
      out.set(g, (out.get(g) || 0) + 1);
    }
    if (t.length === 1) out.set(t, 1);
    return out;
  }

  function dice(a, b) {
    if (!a.size && !b.size) return 1;
    let hit = 0, total = 0;
    for (const [g, n] of a) { total += n; if (b.has(g)) hit += Math.min(n, b.get(g)); }
    for (const n of b.values()) total += n;
    return total ? (2 * hit) / total : 0;
  }

  // 0..1 likeness of two strings, forgiving word order and small spelling differences.
  function similarity(x, y) {
    const a = norm(x), b = norm(y);
    if (!a || !b) return 0;
    if (a === b) return 1;
    const ta = new Set(a.split(' ')), tb = new Set(b.split(' '));
    let common = 0;
    for (const w of ta) if (tb.has(w)) common++;
    const tok = (2 * common) / (ta.size + tb.size);
    const chr = dice(bigrams(a), bigrams(b));
    let s = Math.max(tok, (tok + chr) / 2, chr * 0.95);
    // One fully inside the other: "Drake" vs "Drake & Future", "Hello" vs "Hello (Remastered)".
    const wa = ' ' + a + ' ', wb = ' ' + b + ' ';
    if (wa.includes(wb) || wb.includes(wa)) s = Math.max(s, 0.85);
    return Math.min(1, s);
  }

  // The part of a song name that identifies it: no brackets, no "feat.", no "- Remastered 2011".
  function coreTitle(s) {
    return splitFeat(String(s || '')).main
      .replace(/[(\[][^)\]]*[)\]]/g, ' ')
      .replace(/\s+-\s+.*(remaster|version|edit|mix|mono|stereo|single|radio).*$/i, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  // How well an Apple Music song fits a parsed YouTube track. 0..1.
  function scoreCandidate(track, song) {
    const at = song.attributes || song;
    const name = at.name || '';
    const artistName = at.artistName || '';
    const titleSim = Math.max(similarity(coreTitle(track.title), coreTitle(name)), similarity(track.title, name));

    let artistSim;
    if (track.artist) {
      artistSim = similarity(track.artist, artistName);
      // The Apple artist named anywhere in the video title counts too ("Song - Artist" order, typos in channel).
      const hay = ' ' + norm(track.raw + ' ' + track.feat) + ' ';
      const an = norm(artistName.split(/,|&| and | feat/i)[0]);
      if (an && hay.includes(' ' + an + ' ')) artistSim = Math.max(artistSim, 0.9);
    } else {
      const hay = ' ' + norm(track.raw) + ' ';
      const an = norm(artistName.split(/,|&| and | feat/i)[0]);
      artistSim = an && hay.includes(' ' + an + ' ') ? 0.9 : 0.5;
    }

    let score;
    const dur = at.durationInMillis ? at.durationInMillis / 1000 : 0;
    if (track.durationSec && dur) {
      const d = Math.abs(track.durationSec - dur);
      const durScore = d <= 3 ? 1 : d <= 10 ? 0.8 : d <= 30 ? 0.45 : d <= 90 ? 0.2 : 0;
      score = 0.55 * titleSim + 0.35 * artistSim + 0.10 * durScore;
    } else {
      score = 0.6 * titleSim + 0.4 * artistSim;
    }

    // A live / remix / acoustic version on one side only.
    const yf = flagsOf(track.raw), cf = flagsOf(name + ' ' + (at.albumName || ''));
    for (const f of cf) if (!yf.includes(f)) score -= 0.2;
    for (const f of yf) if (!cf.includes(f)) score -= 0.12;

    return Math.max(0, Math.min(1, score));
  }

  // Thresholds for the three states shown in the review list.
  const MATCH = 0.74, CHECK = 0.5;
  function statusFor(score) {
    return score >= MATCH ? 'matched' : score >= CHECK ? 'check' : 'missing';
  }

  // Rank candidate songs for a track; returns [{ song, score }] best first, without duplicates.
  function rank(track, songs) {
    const seen = new Set();
    return songs
      .filter((s) => s && s.id && !seen.has(s.id) && seen.add(s.id))
      .map((song) => ({ song, score: scoreCandidate(track, song) }))
      .sort((a, b) => b.score - a.score);
  }

  // Accepts a full YouTube / YouTube Music link or a bare playlist ID.
  function parsePlaylistId(input) {
    const s = String(input || '').trim();
    if (!s) return '';
    try {
      const u = new URL(s.includes('://') ? s : 'https://' + s);
      const list = u.searchParams.get('list');
      if (list) return list;
    } catch (e) { /* not a URL */ }
    const m = s.match(/(?:^|[?&])list=([A-Za-z0-9_-]+)/);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{10,}$/.test(s) ? s : '';
  }

  // "PT3M45S" → 225.
  function isoDuration(iso) {
    const m = String(iso || '').match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!m) return 0;
    return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
  }

  const api = { norm, cleanTitle, cleanChannel, splitFeat, parseTrack, similarity, coreTitle, scoreCandidate,
    rank, statusFor, parsePlaylistId, isoDuration, flagsOf, MATCH, CHECK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PlaylistMatch = api;
})(typeof self !== 'undefined' ? self : this);
