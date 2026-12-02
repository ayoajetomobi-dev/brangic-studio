/* Playlist Converter: reads a YouTube playlist, finds each song on Apple Music, saves an Apple Music playlist. */
(function () {
  'use strict';
  const M = window.PlaylistMatch;
  const $ = (id) => document.getElementById(id);
  const cfg = window.PLAYLIST_CONFIG || {};
  const AM = 'https://api.music.apple.com';
  const YT = 'https://www.googleapis.com/youtube/v3/';

  const state = {
    source: null,      // { name, thumb }
    tracks: [],        // { i, raw, channel, parsed, candidates: [{song, score}], pick, include, status, manual }
    filter: 'all',
    music: null,
    userToken: '',
    storefront: '',
    matching: false,
    progress: null,    // { done, total } while matching
    dest: 'new',
    existingLoaded: false,
    openRow: -1,       // the row whose versions are showing
  };

  // ---------- Settings (this browser only; config.js values are the fallback) ----------
  const store = {
    get(k) { try { return localStorage.getItem('playlist.' + k) || ''; } catch (e) { return ''; } },
    set(k, v) { try { v ? localStorage.setItem('playlist.' + k, v) : localStorage.removeItem('playlist.' + k); } catch (e) { /* private mode */ } },
  };
  const ytKey = () => store.get('yt') || cfg.youtubeApiKey || '';
  const devToken = () => cleanToken(store.get('apple') || cfg.appleDeveloperToken || '');

  // Phones add line breaks, spaces, quotes or invisible characters when copying long lines. A token only has these.
  function cleanToken(v) { return String(v || '').replace(/[^A-Za-z0-9_.\-]/g, ''); }

  // Catch a broken, expired or wrong-site token here, with a clear reason, before Apple sees it.
  function tokenProblem(t) {
    if (!t) return '';
    const parts = t.split('.');
    let head, body;
    try {
      const dec = (x) => JSON.parse(atob(x.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((x.length + 3) % 4)));
      head = dec(parts[0]); body = dec(parts[1]);
    } catch (e) { /* handled below */ }
    if (parts.length !== 3 || !head || !body || parts[2].length < 80) {
      return 'That token isn’t complete. It’s one long line in three parts separated by dots, about 250 characters. Copy it again in full.';
    }
    if (body.exp && body.exp * 1000 < Date.now()) return `That token expired on ${new Date(body.exp * 1000).toDateString()}. Make a new one.`;
    if (Array.isArray(body.origin) && body.origin.length && !body.origin.includes(location.origin)) {
      return `That token only works on ${body.origin.join(', ')}, and this page is at ${location.origin}.`;
    }
    return '';
  }

  function openSettings(note) {
    $('set-yt').value = store.get('yt');
    $('set-apple').value = store.get('apple');
    $('set-yt').placeholder = cfg.youtubeApiKey ? 'Using the site key' : 'Paste your key';
    $('set-apple').placeholder = cfg.appleDeveloperToken ? 'Using the site token' : 'Paste your token';
    $('set-note').textContent = note || '';
    $('settings').showModal();
  }
  $('open-settings').onclick = () => openSettings();
  // Check the token before the dialog closes, so a bad paste is caught on the spot.
  $('set-save').addEventListener('click', (e) => {
    const problem = tokenProblem(cleanToken($('set-apple').value));
    if (problem) { e.preventDefault(); $('set-note').textContent = problem; $('set-note').classList.add('err'); }
  });
  $('settings').addEventListener('close', () => {
    $('set-note').classList.remove('err');
    if ($('settings').returnValue !== 'save') return;
    const oldToken = devToken();
    store.set('yt', $('set-yt').value.trim());
    store.set('apple', cleanToken($('set-apple').value));
    if (devToken() === oldToken) return;
    // MusicKit can only be set up once per page, so start fresh with the new token.
    if (window.MusicKit) location.reload();
    else { state.music = null; preloadMusicKit(); }
  });

  // ---------- Small UI helpers ----------
  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const k in props || {}) {
      if (k === 'class') n.className = props[k];
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), props[k]);
      else if (k in n && k !== 'list') n[k] = props[k];
      else n.setAttribute(k, props[k]);
    }
    for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : String(c));
    return n;
  }
  function say(id, text, isErr) { const n = $(id); n.textContent = text || ''; n.classList.toggle('err', !!isErr); }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function icon(d, box = 16) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', `0 0 ${box} ${box}`); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.append(p); return s;
  }
  const PLAY = 'M4 2.5v11l9.5-5.5z', PAUSE = 'M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z';
  const NOTE = 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z';

  function artImg(url, cls = 'art') {
    const fallback = () => el('span', { class: cls });
    return url ? el('img', { class: cls, src: url, alt: '', loading: 'lazy', onerror: (e) => e.target.replaceWith(fallback()) }) : fallback();
  }
  function artwork(song, size) {
    const a = song && song.attributes && song.attributes.artwork;
    return a && a.url ? a.url.replace('{w}', size).replace('{h}', size) : '';
  }

  const hour = new Date().getHours();
  $('hello').textContent = hour < 5 ? 'Up late!' : hour < 12 ? 'Good morning!' : hour < 18 ? 'Good afternoon!' : 'Good evening!';

  // ---------- Step 1: source ----------
  $('paste-toggle').onclick = () => {
    const on = $('mode-paste').hidden;
    $('mode-paste').hidden = !on;
    $('paste-toggle').setAttribute('aria-pressed', String(on));
    $('link-hint').hidden = on;
    if (on) $('paste').focus();
  };

  async function ytGet(path, params) {
    const res = await fetch(YT + path + '?' + new URLSearchParams({ ...params, key: ytKey() }));
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = (json.error && json.error.errors && json.error.errors[0] && json.error.errors[0].reason) || '';
      const msg = (json.error && json.error.message) || res.statusText;
      if (reason === 'playlistNotFound' || res.status === 404) throw new Error('YouTube can’t find that playlist. If it’s Private, set it to Public or Unlisted and try again.');
      if (reason === 'quotaExceeded') throw new Error('The YouTube key has used up today’s free requests. Try again tomorrow, or paste a list instead.');
      if (reason === 'accessNotConfigured' || /has not been used|is disabled/i.test(msg)) throw new Error('Turn on “YouTube Data API v3” for this key in Google Cloud, then try again.');
      if (/referer|referrer/i.test(reason + msg)) throw new Error('This YouTube key is limited to other websites. Add this site to the key in Google Cloud.');
      if (/key/i.test(reason + msg)) throw new Error('YouTube didn’t accept the API key. Check it in Settings.');
      throw new Error('YouTube: ' + msg);
    }
    return json;
  }

  async function loadYouTube(link) {
    const id = M.parsePlaylistId(link);
    if (!id) throw new Error('That doesn’t look like a playlist link. It should contain “list=”.');
    if (/^(LL|LM|WL)$/.test(id)) throw new Error('YouTube doesn’t share Liked or Watch later lists. Save the songs to a normal playlist first, or paste a list instead.');
    if (/^RD/.test(id)) throw new Error('Mixes made by YouTube can’t be read. Save the songs to a normal playlist first, or paste a list instead.');
    if (!ytKey()) { openSettings('Add a YouTube key to load links, or paste a list instead.'); throw new Error('A YouTube API key is needed for links. Add one in Settings.'); }

    say('source-status', 'Reading the playlist…');
    const meta = await ytGet('playlists', { part: 'snippet', id });
    if (!meta.items || !meta.items.length) throw new Error('YouTube can’t find that playlist. If it’s Private, set it to Public or Unlisted and try again.');
    const sn = meta.items[0].snippet || {};
    const th = sn.thumbnails || {};
    const thumb = ((th.high || th.medium || th.standard || th.default) || {}).url || '';

    const items = [];
    let pageToken = '', skipped = 0;
    do {
      const page = await ytGet('playlistItems', { part: 'snippet,contentDetails,status', playlistId: id, maxResults: 50, ...(pageToken ? { pageToken } : {}) });
      for (const it of page.items || []) {
        const s = it.snippet || {};
        const priv = it.status && it.status.privacyStatus;
        if (priv === 'private' || priv === 'privacyStatusUnspecified' || /^(Deleted|Private) video$/.test(s.title)) { skipped++; continue; }
        items.push({ title: s.title, channel: s.videoOwnerChannelTitle || '', videoId: (it.contentDetails || {}).videoId });
      }
      pageToken = page.nextPageToken || '';
      say('source-status', `Reading the playlist… ${items.length} so far`);
    } while (pageToken && items.length < 5000);

    // Lengths help pick the right recording.
    for (let i = 0; i < items.length; i += 50) {
      const batch = items.slice(i, i + 50);
      const v = await ytGet('videos', { part: 'contentDetails', id: batch.map((b) => b.videoId).join(','), maxResults: 50 });
      const d = new Map((v.items || []).map((x) => [x.id, M.isoDuration(x.contentDetails.duration)]));
      batch.forEach((b) => { b.durationSec = d.get(b.videoId) || 0; });
    }
    return { name: sn.title || '', thumb, items, skipped };
  }

  function useSource(name, items, note, thumb) {
    stopPreview(true);
    state.source = { name, thumb: thumb || '' };
    state.tracks = items.map((it, i) => ({
      i, raw: it.title, channel: it.channel || '', parsed: M.parseTrack(it),
      candidates: [], pick: -1, include: false, status: 'wait', manual: false,
    }));
    state.filter = 'all';
    $('pl-name').value = name || 'From YouTube';
    $('pl-desc').value = 'Copied from YouTube';
    $('save-status').textContent = '';
    say('source-status', note ? note.trim() : '');

    $('disc-card').hidden = false;
    const noteIcon = () => {
      const s = icon(NOTE, 24);
      s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8');
      return s;
    };
    $('disc').replaceChildren(thumb ? el('img', { src: thumb, alt: '', onerror: (e) => e.target.replaceWith(noteIcon()) }) : noteIcon());
    $('disc-name').textContent = name || 'Your list';
    renderAll();
    maybeMatch();
  }

  $('link-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('load-btn');
    btn.disabled = true;
    try {
      const r = await loadYouTube($('yt-link').value);
      if (!r.items.length) throw new Error('That playlist has no videos that can be played.');
      useSource(r.name, r.items, r.skipped ? `${plural(r.skipped, 'private or deleted video')} left out.` : '', r.thumb);
    } catch (err) {
      say('source-status', err.message, true);
    } finally { btn.disabled = false; }
  };

  $('paste-btn').onclick = () => {
    const lines = $('paste').value.split(/\r?\n/)
      .map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s+/, '').trim())
      .filter(Boolean);
    if (!lines.length) return say('source-status', 'Paste at least one song first.', true);
    useSource('', lines.map((title) => ({ title, channel: '' })));
  };

  // ---------- Step 2: Apple Music ----------
  let musicKitLoading = null;
  function loadMusicKitScript() {
    if (window.MusicKit) return Promise.resolve();
    if (musicKitLoading) return musicKitLoading;
    musicKitLoading = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Apple Music didn’t load. Check your connection and try again.')), 20000);
      document.addEventListener('musickitloaded', () => { clearTimeout(timer); resolve(); }, { once: true });
      const s = document.createElement('script');
      s.src = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
      s.async = true;
      s.onerror = () => { clearTimeout(timer); musicKitLoading = null; reject(new Error('Apple Music didn’t load. Check your connection and try again.')); };
      document.head.append(s);
    });
    return musicKitLoading;
  }

  async function setupMusicKit() {
    if (state.music) return state.music;
    if (!devToken()) throw new Error('needs-token');
    const problem = tokenProblem(devToken());
    if (problem) throw new Error(problem + ' Update it in Settings.');
    await loadMusicKitScript();
    try {
      await window.MusicKit.configure({ developerToken: devToken(), app: { name: 'Playlist Converter', build: '1.0.0' } });
    } catch (e) {
      const why = e && (e.message || e.errorCode || e.name) ? ` (Apple says: ${e.message || e.errorCode || e.name})` : '';
      throw new Error('Apple Music wouldn’t start with this developer token' + why + '. Check it in Settings, or reload the page and try again.');
    }
    state.music = window.MusicKit.getInstance();
    // Apple announces a finished sign-in (or sign-out) with these events, even when authorize() never returns.
    for (const ev of ['userTokenDidChange', 'authorizationStatusDidChange']) {
      try { state.music.addEventListener(ev, checkSignedIn); } catch (e) { /* older MusicKit */ }
    }
    return state.music;
  }

  // Picks up a sign-in that finished in Apple's window. On phones, the page often isn't told directly.
  function checkSignedIn() {
    const m = state.music;
    if (!m) return;
    const token = m.isAuthorized && m.musicUserToken;
    if (token && token !== state.userToken) onSignedIn(token);
    else if (!token && state.userToken) showSignedOut('Apple Music signed you out. Sign in again to carry on.');
  }
  addEventListener('focus', checkSignedIn);
  addEventListener('pageshow', checkSignedIn);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkSignedIn(); });

  // Get MusicKit ready early, so the sign-in popup opens straight from the click (browsers block late popups).
  function preloadMusicKit() {
    if (!devToken()) return;
    setupMusicKit().then(checkSignedIn).catch((e) => { if (e.message !== 'needs-token') say('apple-status', e.message, true); });
  }

  $('signin-btn').onclick = async () => {
    if (!devToken()) { openSettings('Add an Apple Music developer token to sign in.'); return; }
    const btn = $('signin-btn');
    btn.disabled = true;
    // Keep checking while Apple's window is open, and never leave the button stuck.
    const poll = setInterval(() => { checkSignedIn(); if (state.userToken) clearInterval(poll); }, 1000);
    setTimeout(() => { clearInterval(poll); btn.disabled = false; }, 180000);
    try {
      const music = state.music || await setupMusicKit();
      say('apple-status', 'Finish signing in to Apple Music in the window that opened, then come back here.');
      const token = await music.authorize();
      if (token && token !== state.userToken) await onSignedIn(token);
      else if (!state.userToken) say('apple-status', 'Sign-in was cancelled.', true);
    } catch (e) {
      if (!state.userToken) say('apple-status', /popup|blocked/i.test(e.message) ? 'Your browser blocked the Apple sign-in window. Allow pop-ups for this site and try again.' : e.message, true);
    } finally { clearInterval(poll); btn.disabled = false; }
  };

  $('signout-btn').onclick = async () => {
    const m = state.music;
    showSignedOut('Signed out.');
    try { if (m) await m.unauthorize(); } catch (e) { /* already out */ }
  };

  function showSignedOut(message) {
    state.userToken = ''; state.storefront = ''; state.existingLoaded = false;
    $('signin-btn').hidden = false; $('signout-btn').hidden = true;
    $('apple-title').textContent = 'Sign in with your Apple ID';
    say('apple-status', message);
    updateSteps();
  }

  async function onSignedIn(token) {
    state.userToken = token;
    let sf = null;
    try { sf = await amGet('/v1/me/storefront'); } catch (e) { /* fall back to MusicKit's own value */ }
    state.storefront = (sf && sf.data && sf.data[0] && sf.data[0].id) || (state.music && state.music.storefrontId) || 'us';
    $('signin-btn').hidden = true; $('signout-btn').hidden = false;
    $('apple-title').textContent = 'Apple Music';
    const s = $('apple-status');
    s.classList.remove('err');
    s.replaceChildren(el('span', { class: 'dot' }), `Signed in · ${state.storefront.toUpperCase()} store`);
    amGet('/v1/me/library/playlists?limit=1').then((j) => {
      const n = j && j.meta && typeof j.meta.total === 'number' ? j.meta.total : null;
      if (n !== null && state.userToken === token) s.append(` · ${n} playlist${n === 1 ? '' : 's'} in your library`);
    }).catch(() => { /* the status line is enough */ });
    maybeMatch();
  }

  async function amFetch(path, opts = {}) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(AM + path, {
        ...opts,
        headers: { Authorization: 'Bearer ' + devToken(), 'Music-User-Token': state.userToken, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
      });
      if (res.status === 429 || res.status >= 500) {
        if (attempt >= 5) throw new Error('Apple Music is busy. Wait a minute and try again.');
        await sleep(800 * 2 ** attempt + Math.random() * 400);
        continue;
      }
      if (res.status === 401) throw new Error('Apple Music signed you out or the developer token expired. Sign in again, or update the token in Settings.');
      if (res.status === 403) throw new Error('Apple Music won’t let this account change the library. It needs an active Apple Music subscription with Sync Library turned on.');
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error('Apple Music: ' + ((j.errors && j.errors[0] && (j.errors[0].detail || j.errors[0].title)) || res.statusText));
      }
      return res.status === 204 ? null : res.json().catch(() => null);
    }
  }
  const amGet = (path) => amFetch(path);

  async function searchSongs(term) {
    if (!term) return [];
    const q = new URLSearchParams({ term: term.slice(0, 200), types: 'songs', limit: '10' });
    const j = await amGet(`/v1/catalog/${state.storefront}/search?${q}`);
    return (j && j.results && j.results.songs && j.results.songs.data) || [];
  }

  // ---------- Step 3: matching ----------
  async function matchTrack(t) {
    const p = t.parsed;
    const queries = [...new Set([p.query, p.title && p.feat ? p.title + ' ' + p.feat : '', p.title, M.cleanTitle(t.raw)]
      .map((q) => (q || '').trim()).filter(Boolean))];
    let pool = [];
    for (const q of queries) {
      pool = pool.concat(await searchSongs(q));
      t.candidates = M.rank(p, pool);
      if (t.candidates[0] && t.candidates[0].score >= M.MATCH) break;
    }
    t.candidates = t.candidates.slice(0, 8);
    setStatusFromBest(t);
  }

  function setStatusFromBest(t) {
    const best = t.candidates[0];
    t.status = best ? M.statusFor(best.score) : 'missing';
    // A weak guess stays in the list of choices but isn't picked for you.
    t.pick = best && t.status !== 'missing' ? 0 : -1;
    t.include = t.pick >= 0;
  }

  async function maybeMatch() {
    updateSteps();
    if (!state.userToken || !state.tracks.length || state.matching) return;
    const todo = state.tracks.filter((t) => t.status === 'wait');
    if (!todo.length) return;
    state.matching = true;
    $('retry-btn').hidden = true;
    const bar = $('match-bar');
    bar.hidden = false;
    let failed = null;
    state.progress = { done: 0, total: todo.length };
    const tick = () => {
      const p = state.progress;
      bar.firstElementChild.style.width = (100 * p.done / p.total) + '%';
      $('match-hint').textContent = `Finding songs on Apple Music… ${p.done} of ${p.total}`;
      renderPlayer();
    };
    tick();
    const queue = todo.slice();
    async function worker() {
      while (queue.length && !failed) {
        const t = queue.shift();
        try { await matchTrack(t); } catch (e) { failed = e; t.status = 'wait'; break; }
        state.progress.done++; tick(); renderRow(t); renderStats();
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    state.matching = false;
    state.progress = null;
    bar.hidden = true;
    if (failed) {
      $('match-hint').textContent = failed.message + ' The songs found so far are kept.';
      $('retry-btn').hidden = false;
    } else {
      const c = counts();
      $('match-hint').textContent = c.check || c.missing
        ? 'Look over the songs marked Check. ··· on a row shows other versions and a search. Untick anything you don’t want.'
        : 'Every song was found. Untick anything you don’t want.';
    }
    renderAll();
  }
  $('retry-btn').onclick = () => maybeMatch();

  function counts() {
    const c = { all: state.tracks.length, matched: 0, check: 0, missing: 0, wait: 0 };
    for (const t of state.tracks) c[t.status]++;
    return c;
  }

  function renderFilters() {
    const c = counts();
    const f = $('filters');
    f.hidden = !state.tracks.length;
    f.replaceChildren(...[['all', 'All'], ['matched', 'Found'], ['check', 'Check'], ['missing', 'Not found']].map(([k, label]) =>
      el('button', { type: 'button', 'aria-pressed': String(state.filter === k), onclick: () => { state.filter = k; renderAll(); } },
        label, el('b', {}, c[k]))));
  }

  // One bar per song (grouped when there are many), coloured as songs are found.
  const RANK = { wait: 3, missing: 2, check: 1, matched: 0 };
  function renderWave() {
    const w = $('wave');
    const n = state.tracks.length;
    if (!n) { w.replaceChildren(); return; }
    // Always a full-width wave: short lists give each song several bars, long ones share a bar.
    const bars = Math.max(24, Math.round((w.clientWidth || 340) / 9)), per = n / bars;
    const kids = [];
    for (let b = 0; b < bars; b++) {
      const from = Math.floor(b * per);
      const group = state.tracks.slice(from, Math.max(Math.floor((b + 1) * per), from + 1));
      const status = group.reduce((s, t) => (RANK[t.status] > RANK[s] ? t.status : s), 'matched');
      const h = 18 + ((Math.sin(b * 12.9898) * 43758.5453) % 1 + 1) % 1 * 82;   // steady pseudo-random heights
      kids.push(el('i', { class: status, style: `height:${h.toFixed(0)}%` }));
    }
    w.replaceChildren(...kids);

    const c = counts();
    const parts = [plural(n, 'song') + (state.source && state.source.thumb ? ' · from YouTube' : ' · pasted')];
    if (c.wait < n) parts.push([c.matched && c.matched + ' found', c.check && c.check + ' to check', c.missing && c.missing + ' not found'].filter(Boolean).join(' · '));
    $('disc-sub').textContent = parts.filter(Boolean).join('\n');
  }

  function renderStats() { renderFilters(); renderWave(); renderPlayer(); }

  const LABEL = { matched: 'Found', check: 'Check', missing: 'Not found', wait: 'Waiting' };
  const pickedSong = (t) => (t && t.pick >= 0 && t.candidates[t.pick] ? t.candidates[t.pick].song : null);
  const previewOf = (song) => song && song.attributes.previews && song.attributes.previews[0] && song.attributes.previews[0].url;

  const MORE = 'M3 8a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0zM6.5 8a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0zM10 8a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0z';
  const songLine = (song) => [song.attributes.artistName, song.attributes.albumName].filter(Boolean).join(' · ');

  // Every row has the same five cells in the same place, so the columns line up down the list.
  function rowFor(t) {
    const song = pickedSong(t);
    const current = player.t === t;
    const open = state.openRow === t.i;
    const li = el('li', { class: 'row' + (t.include ? '' : ' excluded') + (current ? ' playing' : '') + (open ? ' open' : ''), 'data-i': t.i });

    li.append(el('div', { class: 'idx' },
      el('input', {
        type: 'checkbox', class: 'tick', checked: t.include, disabled: !song, 'aria-label': 'Include ' + t.raw,
        onchange: (e) => { t.include = e.target.checked; li.classList.toggle('excluded', !t.include); renderPlayer(); },
      }),
      el('span', {}, String(t.i + 1))));

    const from = t.channel ? t.channel.replace(/\s+-\s+Topic$/, '') : 'Pasted';
    li.append(el('div', { class: 'yt' },
      el('div', { class: 't', title: t.raw }, t.raw),
      el('div', { class: 'm', title: from }, from)));

    const am = el('div', { class: 'am' });
    if (song) {
      am.append(artImg(artwork(song, 80)));
      am.append(el('div', { class: 'txt' },
        el('div', { class: 't', title: song.attributes.name }, song.attributes.name),
        el('div', { class: 'm', title: songLine(song) }, songLine(song))));
    } else {
      am.append(el('span', { class: 'art' }));
      am.append(el('div', { class: 'txt' }, el('div', { class: 'none' }, t.status === 'wait' ? 'Searching…' : 'Nothing close on Apple Music')));
    }
    li.append(am);

    li.append(el('div', { class: 'status' }, el('span', { class: 'pill ' + t.status }, LABEL[t.status])));

    const on = current && player.playing;
    const canPlay = !!previewOf(song);
    li.append(el('div', { class: 'act' },
      el('button', {
        type: 'button', class: 'round', disabled: !canPlay,
        title: on ? 'Pause preview' : 'Play a preview', 'aria-label': on ? 'Pause preview' : 'Play a preview',
        onclick: () => (on ? pausePreview() : playPreview(t)),
      }, icon(on ? PAUSE : PLAY)),
      el('button', {
        type: 'button', class: 'round more', disabled: t.status === 'wait', 'aria-expanded': String(open),
        title: 'Change the match', 'aria-label': 'Change the match',
        onclick: () => { const was = state.openRow; state.openRow = open ? -1 : t.i; renderRow(state.tracks[was]); renderRow(t); },
      }, icon(MORE))));

    if (open) li.append(changer(t));
    return li;
  }

  function choose(t, k) {
    if (player.t === t) stopPreview();
    t.pick = k; t.include = true; t.status = 'matched'; t.manual = true;
    renderRow(t); renderStats();
  }

  // Under an open row: the other versions found, and a search box.
  function changer(t) {
    const box = el('div', { class: 'alts' });
    if (t.candidates.length) {
      box.append(el('div', { class: 'alts-h' }, 'Versions on Apple Music'));
      box.append(el('ul', {}, t.candidates.map((c, k) => el('li', {},
        el('button', { type: 'button', class: 'alt' + (k === t.pick ? ' on' : ''), onclick: () => choose(t, k) },
          artImg(artwork(c.song, 64)),
          el('span', { class: 'txt' },
            el('span', { class: 't' }, c.song.attributes.name),
            el('span', { class: 'm' }, songLine(c.song))),
          el('span', { class: 'use' }, k === t.pick ? 'Using' : 'Use'))))));
    }
    const input = el('input', { type: 'text', value: t.parsed.query || t.raw, 'aria-label': 'Search Apple Music' });
    const go = el('button', { type: 'submit', class: 'btn small' }, 'Search');
    box.append(el('form', {
      class: 'find',
      onsubmit: async (e) => {
        e.preventDefault();
        go.disabled = true;
        try {
          const songs = await searchSongs(input.value.trim());
          if (!songs.length) { go.disabled = false; go.textContent = 'No results'; setTimeout(() => { go.textContent = 'Search'; }, 1500); return; }
          t.candidates = M.rank(t.parsed, songs).slice(0, 8);
          choose(t, 0);
        } catch (err) { go.disabled = false; go.textContent = 'Try again'; say('save-status', err.message, true); }
      },
    }, input, go));
    return box;
  }

  function visible(t) { return state.filter === 'all' || t.status === state.filter; }

  function renderRow(t) {
    if (!t) return;
    const old = $('rows').querySelector(`[data-i="${t.i}"]`);
    if (!visible(t)) { if (old) old.remove(); return; }
    if (old) old.replaceWith(rowFor(t));
  }

  function renderAll() {
    renderStats();
    $('rows').replaceChildren(...state.tracks.filter(visible).map(rowFor));
    $('thead').hidden = !state.tracks.length;
    updateSteps();
  }

  function updateSteps() {
    const ready = state.tracks.length && state.userToken;
    $('step-match').classList.toggle('off', !state.tracks.length);
    $('step-save').classList.toggle('off', !(ready && !state.matching && state.tracks.some((t) => t.status !== 'wait')));
    if (!state.tracks.length) $('match-hint').textContent = 'Load a playlist and sign in, and the songs are found on Apple Music for you.';
    else if (!state.userToken && !state.matching) $('match-hint').textContent = 'Sign in to Apple Music to find these songs.';
    renderPlayer();
  }

  // ---------- Mini player: listen through the matches ----------
  const player = { t: null, audio: null, playing: false };

  function playable() { return state.tracks.filter((t) => t.include && previewOf(pickedSong(t))); }

  function playPreview(t) {
    const url = previewOf(pickedSong(t));
    if (!url) return;
    if (player.t === t && player.audio) { player.audio.play().catch(() => {}); player.playing = true; renderRow(t); renderPlayer(); return; }
    const prev = player.t;
    if (player.audio) player.audio.pause();
    player.t = t;
    player.audio = new Audio(url);
    player.audio.ontimeupdate = () => {
      const a = player.audio;
      $('player-ring').style.width = a && a.duration ? (100 * a.currentTime / a.duration) + '%' : '0';
    };
    player.audio.onended = () => step(1);
    player.audio.play().catch(() => { player.playing = false; renderRow(t); renderPlayer(); });
    player.playing = true;
    renderRow(prev); renderRow(t); renderPlayer();
  }
  function pausePreview() {
    if (player.audio) player.audio.pause();
    player.playing = false;
    renderRow(player.t); renderPlayer();
  }
  function stopPreview(silent) {
    if (player.audio) player.audio.pause();
    const prev = player.t;
    player.t = null; player.audio = null; player.playing = false;
    $('player-ring').style.width = '0';
    if (!silent) { renderRow(prev); renderPlayer(); }
  }
  function step(dir) {
    const list = playable();
    if (!list.length) return stopPreview();
    const at = list.indexOf(player.t);
    const next = at < 0 ? list[0] : list[at + dir];
    if (next) playPreview(next); else stopPreview();
  }

  $('play-btn').onclick = () => {
    if (player.playing) return pausePreview();
    if (player.t) return playPreview(player.t);
    step(1);
  };
  $('next-btn').onclick = () => step(1);
  $('prev-btn').onclick = () => step(-1);
  $('go-save').onclick = () => $('step-save').scrollIntoView({ behavior: 'smooth', block: 'start' });

  function renderPlayer() {
    const bar = $('player');
    bar.hidden = !state.tracks.length;
    if (bar.hidden) return;
    const song = pickedSong(player.t);
    const ready = state.tracks.filter((t) => t.include && pickedSong(t)).length;
    if (song) {
      $('player-art').replaceChildren(artImg(artwork(song, 84)));
      $('player-title').textContent = song.attributes.name;
      $('player-sub').textContent = 'by ' + song.attributes.artistName + ' · preview';
    } else {
      $('player-art').replaceChildren(artImg(state.source && state.source.thumb));
      $('player-title').textContent = (state.source && state.source.name) || 'Your list';
      $('player-sub').textContent = state.progress
        ? `Finding songs… ${state.progress.done} of ${state.progress.total}`
        : state.userToken ? `${ready} of ${plural(state.tracks.length, 'song')} ready to save` : 'Sign in to Apple Music to match';
    }
    $('play-btn').replaceChildren(icon(player.playing ? PAUSE : PLAY));
    $('play-btn').setAttribute('aria-label', player.playing ? 'Pause preview' : 'Play previews');
    const canPlay = playable().length > 0;
    $('play-btn').disabled = !canPlay && !player.t;
    $('prev-btn').disabled = $('next-btn').disabled = !canPlay;
    $('go-save').disabled = $('step-save').classList.contains('off');
  }

  // ---------- Step 4: save ----------
  document.querySelectorAll('[data-dest]').forEach((b) => {
    b.onclick = () => {
      state.dest = b.dataset.dest;
      document.querySelectorAll('[data-dest]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      $('dest-new').hidden = state.dest !== 'new';
      $('dest-existing').hidden = state.dest !== 'existing';
      if (state.dest === 'existing' && !state.existingLoaded) loadExisting();
    };
  });

  async function loadExisting() {
    const sel = $('pl-existing');
    sel.replaceChildren(el('option', { value: '' }, 'Loading…'));
    try {
      const out = [];
      let next = '/v1/me/library/playlists?limit=100';
      while (next && out.length < 1000) {
        const j = await amGet(next);
        out.push(...((j && j.data) || []));
        next = j && j.next ? j.next + (j.next.includes('limit=') ? '' : (j.next.includes('?') ? '&' : '?') + 'limit=100') : '';
      }
      const editable = out.filter((p) => p.attributes && p.attributes.canEdit !== false)
        .sort((a, b) => a.attributes.name.localeCompare(b.attributes.name));
      sel.replaceChildren(...(editable.length
        ? editable.map((p) => el('option', { value: p.id }, p.attributes.name))
        : [el('option', { value: '' }, 'No playlists you can add to')]));
      state.existingLoaded = true;
    } catch (e) {
      sel.replaceChildren(el('option', { value: '' }, 'Couldn’t load your playlists'));
      say('save-status', e.message, true);
    }
  }

  function chosenSongs() {
    const ids = [];
    const seen = new Set();
    for (const t of state.tracks) {
      const song = t.include && pickedSong(t);
      if (!song) continue;
      if ($('skip-dupes').checked && seen.has(song.id)) continue;
      seen.add(song.id); ids.push(song.id);
    }
    return ids;
  }

  $('save-btn').onclick = async () => {
    const ids = chosenSongs();
    if (!ids.length) return say('save-status', 'Tick at least one song first.', true);
    const btn = $('save-btn');
    btn.disabled = true;
    const chunks = [];
    for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100).map((id) => ({ id, type: 'songs' })));
    try {
      let playlistId, name;
      if (state.dest === 'new') {
        name = $('pl-name').value.trim() || 'From YouTube';
        say('save-status', 'Creating the playlist…');
        const j = await amFetch('/v1/me/library/playlists', {
          method: 'POST',
          body: JSON.stringify({ attributes: { name, description: $('pl-desc').value.trim() }, relationships: { tracks: { data: chunks.shift() } } }),
        });
        playlistId = j && j.data && j.data[0] && j.data[0].id;
        if (!playlistId) throw new Error('Apple Music didn’t return the new playlist. Check your library before trying again.');
      } else {
        playlistId = $('pl-existing').value;
        name = $('pl-existing').selectedOptions[0] ? $('pl-existing').selectedOptions[0].textContent : '';
        if (!playlistId) throw new Error('Choose a playlist to add to.');
      }
      let added = state.dest === 'new' ? Math.min(100, ids.length) : 0;
      for (const data of chunks) {
        say('save-status', `Adding songs… ${added} of ${ids.length}`);
        await amFetch(`/v1/me/library/playlists/${encodeURIComponent(playlistId)}/tracks`, { method: 'POST', body: JSON.stringify({ data }) });
        added += data.length;
      }
      const status = $('save-status');
      status.classList.remove('err');
      status.replaceChildren(el('div', { class: 'done' },
        `Saved ${plural(ids.length, 'song')} to “${name}”. It can take a minute to show up on your devices. `,
        el('a', { href: 'https://music.apple.com/library/playlist/' + encodeURIComponent(playlistId), target: '_blank', rel: 'noopener' }, 'Open in Apple Music')));
      if (state.dest === 'existing') state.existingLoaded = false;
    } catch (e) {
      say('save-status', e.message, true);
    } finally { btn.disabled = false; }
  };

  $('copy-missing').onclick = async () => {
    const lines = state.tracks.filter((t) => !t.include || !pickedSong(t)).map((t) => t.raw);
    if (!lines.length) return say('save-status', 'Every song is included.');
    try { await navigator.clipboard.writeText(lines.join('\n')); say('save-status', `Copied ${plural(lines.length, 'song')} that won’t be saved.`); }
    catch (e) { say('save-status', 'Couldn’t copy. Your browser blocked the clipboard.', true); }
  };

  let resizeTimer = 0;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(renderWave, 150); });

  // ---------- Start ----------
  const params = new URLSearchParams(location.search);
  if (params.get('list')) $('yt-link').value = 'https://www.youtube.com/playlist?list=' + params.get('list');
  renderAll();
  preloadMusicKit();
})();
