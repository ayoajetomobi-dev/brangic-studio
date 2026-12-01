/* Playlist Converter: reads a YouTube playlist, finds each song on Apple Music, saves an Apple Music playlist. */
(function () {
  'use strict';
  const M = window.PlaylistMatch;
  const $ = (id) => document.getElementById(id);
  const cfg = window.PLAYLIST_CONFIG || {};
  const AM = 'https://api.music.apple.com';
  const YT = 'https://www.googleapis.com/youtube/v3/';

  const state = {
    source: null,      // { name, tracks: [...] }
    tracks: [],        // { i, raw, channel, parsed, candidates: [{song, score}], pick, include, status, manual }
    filter: 'all',
    music: null,
    userToken: '',
    storefront: '',
    matching: false,
    dest: 'new',
    existingLoaded: false,
  };

  // ---------- Settings (this browser only; config.js values are the fallback) ----------
  const store = {
    get(k) { try { return localStorage.getItem('playlist.' + k) || ''; } catch (e) { return ''; } },
    set(k, v) { try { v ? localStorage.setItem('playlist.' + k, v) : localStorage.removeItem('playlist.' + k); } catch (e) { /* private mode */ } },
  };
  const ytKey = () => store.get('yt') || cfg.youtubeApiKey || '';
  const devToken = () => store.get('apple') || cfg.appleDeveloperToken || '';

  function openSettings(note) {
    $('set-yt').value = store.get('yt');
    $('set-apple').value = store.get('apple');
    $('set-yt').placeholder = cfg.youtubeApiKey ? 'Using the site key' : 'Paste your key';
    $('set-apple').placeholder = cfg.appleDeveloperToken ? 'Using the site token' : 'Paste your token';
    $('set-note').textContent = note || '';
    $('settings').showModal();
  }
  $('open-settings').onclick = () => openSettings();
  $('settings').addEventListener('close', () => {
    if ($('settings').returnValue !== 'save') return;
    const oldToken = devToken();
    store.set('yt', $('set-yt').value.trim());
    store.set('apple', $('set-apple').value.trim());
    if (devToken() !== oldToken) { state.music = null; preloadMusicKit(); }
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

  // ---------- Step 1: source ----------
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      $('mode-link').hidden = b.dataset.mode !== 'link';
      $('mode-paste').hidden = b.dataset.mode !== 'paste';
    };
  });

  async function ytGet(path, params) {
    const res = await fetch(YT + path + '?' + new URLSearchParams({ ...params, key: ytKey() }));
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = (json.error && json.error.errors && json.error.errors[0] && json.error.errors[0].reason) || '';
      const msg = (json.error && json.error.message) || res.statusText;
      if (reason === 'playlistNotFound' || res.status === 404) throw new Error('YouTube can’t find that playlist. If it’s Private, set it to Public or Unlisted and try again.');
      if (reason === 'quotaExceeded') throw new Error('The YouTube key has used up today’s free requests. Try again tomorrow, or use Paste a list.');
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
    if (/^(LL|LM|WL)$/.test(id)) throw new Error('YouTube doesn’t share Liked or Watch later lists. Save the songs to a normal playlist first, or use Paste a list.');
    if (/^RD/.test(id)) throw new Error('Mixes made by YouTube can’t be read. Save the songs to a normal playlist first, or use Paste a list.');
    if (!ytKey()) { openSettings('Add a YouTube key to load links, or use Paste a list.'); throw new Error('A YouTube API key is needed for links. Add one in Settings.'); }

    say('source-status', 'Reading the playlist…');
    const meta = await ytGet('playlists', { part: 'snippet', id });
    const name = meta.items && meta.items[0] ? meta.items[0].snippet.title : '';
    if (!meta.items || !meta.items.length) throw new Error('YouTube can’t find that playlist. If it’s Private, set it to Public or Unlisted and try again.');

    const items = [];
    let pageToken = '', skipped = 0;
    do {
      const page = await ytGet('playlistItems', { part: 'snippet,contentDetails,status', playlistId: id, maxResults: 50, ...(pageToken ? { pageToken } : {}) });
      for (const it of page.items || []) {
        const sn = it.snippet || {};
        const priv = it.status && it.status.privacyStatus;
        if (priv === 'private' || priv === 'privacyStatusUnspecified' || /^(Deleted|Private) video$/.test(sn.title)) { skipped++; continue; }
        items.push({ title: sn.title, channel: sn.videoOwnerChannelTitle || '', videoId: (it.contentDetails || {}).videoId });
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
    return { name, items, skipped };
  }

  function useSource(name, items, note) {
    state.source = { name };
    state.tracks = items.map((it, i) => ({
      i, raw: it.title, channel: it.channel || '', parsed: M.parseTrack(it),
      candidates: [], pick: -1, include: false, status: 'wait', manual: false,
    }));
    $('pl-name').value = name || 'From YouTube';
    $('pl-desc').value = 'Copied from YouTube';
    $('save-status').textContent = '';
    say('source-status', `${name ? '“' + name + '” · ' : ''}${items.length} song${items.length === 1 ? '' : 's'}${note || ''}`);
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
      useSource(r.name, r.items, r.skipped ? ` (${r.skipped} private or deleted video${r.skipped === 1 ? '' : 's'} left out)` : '');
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
    await loadMusicKitScript();
    try {
      await window.MusicKit.configure({ developerToken: devToken(), app: { name: 'Playlist Converter', build: '1.0.0' } });
    } catch (e) {
      throw new Error('Apple didn’t accept the developer token. It may have expired (tokens last up to 6 months) or be limited to another website.');
    }
    state.music = window.MusicKit.getInstance();
    return state.music;
  }

  // Get MusicKit ready early, so the sign-in popup opens straight from the click (browsers block late popups).
  function preloadMusicKit() {
    if (!devToken()) return;
    setupMusicKit().then((music) => {
      if (music.isAuthorized && music.musicUserToken) onSignedIn(music.musicUserToken);
    }).catch((e) => { if (e.message !== 'needs-token') say('apple-status', e.message, true); });
  }

  $('signin-btn').onclick = async () => {
    if (!devToken()) { openSettings('Add an Apple Music developer token to sign in.'); return; }
    const btn = $('signin-btn');
    btn.disabled = true;
    try {
      const music = state.music || await setupMusicKit();
      say('apple-status', 'Waiting for Apple sign-in…');
      const token = await music.authorize();
      if (!token) throw new Error('Sign-in was cancelled.');
      await onSignedIn(token);
    } catch (e) {
      say('apple-status', /popup|blocked/i.test(e.message) ? 'Your browser blocked the Apple sign-in window. Allow pop-ups for this site and try again.' : e.message, true);
    } finally { btn.disabled = false; }
  };

  $('signout-btn').onclick = async () => {
    try { if (state.music) await state.music.unauthorize(); } catch (e) { /* already out */ }
    state.userToken = ''; state.storefront = ''; state.existingLoaded = false;
    $('signin-btn').hidden = false; $('signout-btn').hidden = true;
    say('apple-status', 'Signed out.');
    updateSteps();
  };

  async function onSignedIn(token) {
    state.userToken = token;
    let sf = null;
    try { sf = await amGet('/v1/me/storefront'); } catch (e) { /* fall back to MusicKit's own value */ }
    state.storefront = (sf && sf.data && sf.data[0] && sf.data[0].id) || (state.music && state.music.storefrontId) || 'us';
    $('signin-btn').hidden = true; $('signout-btn').hidden = false;
    say('apple-status', `Signed in · ${state.storefront.toUpperCase()} store`);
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
    let done = 0, failed = null;
    const total = todo.length;
    const tick = () => { bar.firstElementChild.style.width = (100 * done / total) + '%'; $('match-hint').textContent = `Finding songs on Apple Music… ${done} of ${total}`; };
    tick();
    const queue = todo.slice();
    async function worker() {
      while (queue.length && !failed) {
        const t = queue.shift();
        try { await matchTrack(t); } catch (e) { failed = e; t.status = 'wait'; break; }
        done++; tick(); renderRow(t); renderFilters();
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    state.matching = false;
    bar.hidden = true;
    if (failed) {
      $('match-hint').textContent = failed.message + ' The songs found so far are kept.';
      $('retry-btn').hidden = false;
    } else {
      const c = counts();
      $('match-hint').textContent = c.check || c.missing
        ? 'Look over the songs marked Check, and search again for any not found. Untick anything you don’t want.'
        : 'Every song was found. Untick anything you don’t want.';
    }
    renderAll();
  }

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
        label + ' ', el('b', {}, c[k]))));
  }

  function artwork(song, size) {
    const a = song && song.attributes && song.attributes.artwork;
    return a && a.url ? a.url.replace('{w}', size).replace('{h}', size) : '';
  }

  let audio = null, playingId = '';
  function playButton(song) {
    const url = song.attributes.previews && song.attributes.previews[0] && song.attributes.previews[0].url;
    if (!url) return null;
    const playing = playingId === song.id;
    return el('button', {
      type: 'button', class: 'ghost play', title: playing ? 'Stop preview' : 'Play a preview', 'aria-label': playing ? 'Stop preview' : 'Play a preview',
      onclick: () => {
        if (audio) audio.pause();
        if (playing) { playingId = ''; renderAll(); return; }
        audio = new Audio(url); audio.play().catch(() => {}); playingId = song.id;
        audio.onended = () => { playingId = ''; renderAll(); };
        renderAll();
      },
    }, svg(playing ? 'M2 2h8v8H2z' : 'M3 1.5v9l7.5-4.5z'));
  }
  function svg(d) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 12 12');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.append(p); return s;
  }

  const LABEL = { matched: 'Found', check: 'Check', missing: 'Not found', wait: 'Waiting' };

  function rowFor(t) {
    const pick = t.pick >= 0 ? t.candidates[t.pick] : null;
    const song = pick && pick.song;
    const li = el('li', { class: 'row' + (t.include ? '' : ' excluded'), 'data-i': t.i });

    li.append(el('input', {
      type: 'checkbox', checked: t.include, disabled: !song, 'aria-label': 'Include ' + t.raw,
      onchange: (e) => { t.include = e.target.checked; li.classList.toggle('excluded', !t.include); },
    }));
    li.append(el('div', { class: 'yt' }, el('div', { class: 't' }, t.raw), el('div', { class: 'm' }, t.channel ? t.channel.replace(/\s+-\s+Topic$/, '') : (t.parsed.artist ? 'Pasted' : ''))));

    const am = el('div', { class: 'am' });
    if (song) {
      const art = artwork(song, 84);
      am.append(art ? el('img', { src: art, alt: '', loading: 'lazy', onerror: (e) => e.target.replaceWith(el('span', { class: 'noart' })) }) : el('span', { class: 'noart' }));
      am.append(el('div', {}, el('div', { class: 't' }, song.attributes.name),
        el('div', { class: 'm' }, [song.attributes.artistName, song.attributes.albumName].filter(Boolean).join(' · '))));
    } else {
      am.append(el('span', { class: 'none' }, t.status === 'wait' ? '' : 'Nothing close on Apple Music'));
    }
    li.append(am);

    const ctl = el('div', { class: 'ctl' });
    ctl.append(el('span', { class: 'pill ' + t.status }, LABEL[t.status]));
    if (song) { const pb = playButton(song); if (pb) ctl.append(pb); }
    if (t.candidates.length > 1 || (t.pick < 0 && t.candidates.length)) {
      const sel = el('select', {
        'aria-label': 'Other versions',
        onchange: (e) => { t.pick = +e.target.value; t.include = true; t.status = 'matched'; t.manual = true; renderRow(t); renderFilters(); },
      }, t.pick < 0 ? el('option', { value: '', disabled: true, selected: true }, 'Closest results…') : null,
      t.candidates.map((c, k) => el('option', { value: k, selected: k === t.pick },
        `${c.song.attributes.name} – ${c.song.attributes.artistName}${c.song.attributes.albumName ? ' (' + c.song.attributes.albumName + ')' : ''}`)));
      ctl.append(sel);
    }
    if (t.status !== 'wait') ctl.append(el('button', { type: 'button', class: 'ghost small', onclick: () => toggleFind(li, t) }, 'Search'));
    li.append(ctl);
    return li;
  }

  function toggleFind(li, t) {
    const open = li.querySelector('.find');
    if (open) { open.remove(); return; }
    const input = el('input', { type: 'text', value: t.parsed.query || t.raw, 'aria-label': 'Search Apple Music' });
    const go = el('button', { type: 'submit', class: 'small' }, 'Find');
    const form = el('form', {
      class: 'find',
      onsubmit: async (e) => {
        e.preventDefault();
        go.disabled = true;
        try {
          const songs = await searchSongs(input.value.trim());
          if (!songs.length) { go.disabled = false; go.textContent = 'No results'; setTimeout(() => { go.textContent = 'Find'; }, 1500); return; }
          t.candidates = M.rank(t.parsed, songs).slice(0, 8);
          t.pick = 0; t.include = true; t.status = 'matched'; t.manual = true;
          renderRow(t); renderFilters();
        } catch (err) { go.disabled = false; go.textContent = 'Try again'; say('save-status', err.message, true); }
      },
    }, input, go);
    li.append(form);
    input.focus(); input.select();
  }

  function visible(t) { return state.filter === 'all' || t.status === state.filter; }

  function renderRow(t) {
    const old = $('rows').querySelector(`[data-i="${t.i}"]`);
    if (!visible(t)) { if (old) old.remove(); return; }
    const n = rowFor(t);
    if (old) old.replaceWith(n);
  }

  function renderAll() {
    renderFilters();
    $('rows').replaceChildren(...state.tracks.filter(visible).map(rowFor));
    updateSteps();
  }

  function updateSteps() {
    const ready = state.tracks.length && state.userToken;
    $('step-match').classList.toggle('off', !state.tracks.length);
    $('step-save').classList.toggle('off', !(ready && !state.matching && state.tracks.some((t) => t.status !== 'wait')));
    if (!state.tracks.length) $('match-hint').textContent = 'Load a playlist and sign in, and the songs are found on Apple Music for you.';
    else if (!state.userToken && !state.matching) $('match-hint').textContent = 'Sign in to Apple Music to find these songs.';
  }

  $('retry-btn').onclick = () => maybeMatch();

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
      if (!t.include || t.pick < 0 || !t.candidates[t.pick]) continue;
      const id = t.candidates[t.pick].song.id;
      if ($('skip-dupes').checked && seen.has(id)) continue;
      seen.add(id); ids.push(id);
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
        `Saved ${ids.length} song${ids.length === 1 ? '' : 's'} to “${name}”. It can take a minute to show up on your devices. `,
        el('a', { href: 'https://music.apple.com/library/playlist/' + encodeURIComponent(playlistId), target: '_blank', rel: 'noopener' }, 'Open in Apple Music')));
      if (state.dest === 'existing') state.existingLoaded = false;
    } catch (e) {
      say('save-status', e.message, true);
    } finally { btn.disabled = false; }
  };

  $('copy-missing').onclick = async () => {
    const lines = state.tracks.filter((t) => !t.include || t.pick < 0).map((t) => t.raw);
    if (!lines.length) return say('save-status', 'Every song is included.');
    try { await navigator.clipboard.writeText(lines.join('\n')); say('save-status', `Copied ${lines.length} song${lines.length === 1 ? '' : 's'} that won’t be saved.`); }
    catch (e) { say('save-status', 'Couldn’t copy. Your browser blocked the clipboard.', true); }
  };

  // ---------- Start ----------
  const params = new URLSearchParams(location.search);
  if (params.get('list')) $('yt-link').value = 'https://www.youtube.com/playlist?list=' + params.get('list');
  renderAll();
  preloadMusicKit();
})();
