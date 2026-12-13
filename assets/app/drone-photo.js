/* Drone, photo view: Google's Photorealistic 3D Tiles drawn into the Drone map (the owner's request, 13 Dec). A real photographed
 * city mesh instead of our shapes. Off unless the page carries the Google Map Tiles key (keys.js, written at deploy from the
 * secret GOOGLE_MAP_TILES_KEY; restricted by Google to this site and to that API): without it the button never appears.
 * Off by default each time Drone opens, because Google bills by session: a visitor turns it on with the camera button.
 * The tiles are drawn the way that works on the visitor's screen, found by the page itself (14 Dec: deck.gl's drawing loaded every
 * tile and showed none on the owner's screen): first 3d-tiles-renderer on three.js (drone-photo3.js, the renderer Google's own
 * documentation shows), then deck.gl's standalone canvas (its official Google example), then deck.gl over the map. Each is judged by
 * whether its canvas really holds picture; one that loads tiles and shows nothing is dropped for the next. All of them take the map's
 * camera, so the flight, price labels and controls are the same. Google's terms are kept: its name and the tiles' own copyright
 * credits are shown while the view is on, nothing is saved or recorded from it (Record is off in this view), and the tiles are never
 * cached by us. If no way shows anything the view turns itself off and the flight goes on with the usual buildings. */
(function () {
  'use strict';
  const KEY = window.GMAP_TILES_KEY;
  if (!KEY || /^__/.test(KEY) || typeof T === 'undefined') return;
  const SRC = (document.currentScript && document.currentScript.src) || '', VER = (SRC.match(/\?v=[^&]*/) || [''])[0];
  const ROOT = 'https://tile.googleapis.com/v1/3dtiles/root.json';
  const abs = p => new URL(p, document.baseURI).href;
  const DEBUG = /dronedebug/.test(location.search), diag = { http: {}, loaded: 0 };
  const ORDER = ['three', 'standalone', 'separate'], JUDGE_MS = 25000, GIVE_UP_MS = 60000;
  let loadingDeck = null, loadingThree = null, st = null; // st: { map, box, btn, attr, on, ticket, mode, ... }

  const addScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src + VER; s.onload = ok; s.onerror = no; document.head.append(s); });
  const loadDeck = () => (window.deck && window.deck.Tile3DLayer ? Promise.resolve() : loadingDeck || (loadingDeck = addScript('assets/vendor/deck/deck.min.js')));
  const loadThree = () => (window.DronePhotoThree ? Promise.resolve() : loadingThree || (loadingThree = addScript('assets/app/drone-photo3.js')));
  // The photo view hides every drawn layer of the base map (its own grey 3D buildings, ground, roads, shields) as well as
  // ours, or they sit over Google's photos; the background and sky stay. Each layer's own visibility is remembered and put back.
  let hidden = [];
  function setBuildings(map, show) {
    try {
      if (show) { for (const [id, v] of hidden) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v); hidden = []; return; }
      for (const l of map.getStyle().layers) {
        if (l.type === 'background' || l.type === 'sky' || l.type === 'custom' || (l.layout && l.layout.visibility === 'none')) continue;
        hidden.push([l.id, (l.layout && l.layout.visibility) || 'visible']); map.setLayoutProperty(l.id, 'visibility', 'none');
      }
    } catch (_) { /* style changing */ }
  }
  function credits(s, list) {
    if (!s.attr) return; const set = new Set(list || []); s.credits = set;
    s.attr.innerHTML = '<b>Google</b>' + (set.size ? ' · ' + [...set].map(x => x.replace(/&/g, '&amp;').replace(/</g, '&lt;')).join(', ') : '');
  }

  // ---- The ways of drawing ----------------------------------------------------------------------------------------
  function stopMode(s) {
    if (s.three) { try { s.three.stop(); } catch (_) { /* gone */ } s.three = null; }
    if (s.overlay) { try { s.map.removeControl(s.overlay); } catch (_) { /* gone */ } s.overlay = null; }
    if (s.sa) { try { s.map.off('move', s.sa.sync); s.sa.deck.finalize(); s.sa.host.remove(); } catch (_) { /* gone */ } s.sa = null; }
    s.deckDrawn = 0;
  }
  const deckLayer = (s, ex) => new deck.Tile3DLayer(Object.assign({ id: 'drPhotoTiles', data: ROOT, operation: 'terrain+draw',
    loadOptions: { fetch: (u, o) => fetch(u, Object.assign({}, o, { headers: Object.assign({}, o && o.headers, { 'X-GOOG-API-KEY': KEY }) })).then(r => { diag.http[r.status] = (diag.http[r.status] || 0) + 1; return r; }, e => { diag.err = String(e); throw e; }),
      tileset: { maximumScreenSpaceError: 20, maximumMemoryUsage: window.innerWidth <= 860 ? 256 : 512, memoryAdjustedScreenSpaceError: true }, draco: { workerUrl: abs('assets/vendor/deck/draco-worker.js'), libraryPath: abs('assets/vendor/deck/libs/') } },
    onTilesetLoad: t => { t.options.onTraversalComplete = tiles => { const c = new Set(); for (const x of tiles) { const cp = x.content && x.content.gltf && x.content.gltf.asset && x.content.gltf.asset.copyright; if (cp) cp.split(';').forEach(q => q.trim() && c.add(q.trim())); }
      if (s.attr && [...c].join() !== [...(s.credits || [])].join()) credits(s, [...c]); return tiles; }; },
    onTileError: e => { diag.tileErr = (diag.tileErr || 0) + 1; diag.last = String(e && e.message || e).slice(0, 80); },
    onTileLoad: () => { diag.loaded++; },
    onTilesetError: () => { s.deckFailed = true; } }, ex || {}));
  // Does the deck.gl canvas hold any picture? Sampled right after a frame is drawn, the only moment its buffer can be read.
  function sampleDeck(s, canvas) {
    if (!canvas || ++s.deckN % 20) return; try { const p = s.probe || (s.probe = document.createElement('canvas')); p.width = 64; p.height = 36; const g = p.getContext('2d', { willReadFrequently: true }); g.drawImage(canvas, 0, 0, 64, 36);
      const d = g.getImageData(0, 0, 64, 36).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 12) n++; s.deckDrawn = n / (64 * 36); } catch (_) { /* unreadable */ }
  }
  async function startMode(s, name, ticket) {
    stopMode(s); s.mode = name; s.modeT0 = Date.now(); s.loaded0 = diag.loaded; s.deckN = 0; s.deckDrawn = 0;
    try {
      if (name === 'three') {
        await loadThree(); if (!alive(s, ticket)) return;
        const h = await window.DronePhotoThree.start({ map: s.map, box: s.box, key: KEY, onAttr: l => { s.lastCredits = l; if (s.revealed) credits(s, l); } });
        if (!alive(s, ticket)) { h.stop(); return; } s.three = h; return;
      }
      await loadDeck(); if (!alive(s, ticket)) return;
      const onAfterRender = () => sampleDeck(s, (s.sa && s.sa.deck.canvas) || (s.overlay && s.overlay._deck && s.overlay._deck.canvas));
      if (name === 'standalone') {
        const host = document.createElement('div'); host.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:1'; s.box.append(host);
        const vs = () => { const m = s.map, c = m.getCenter(); return { longitude: c.lng, latitude: c.lat, zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing(), padding: m.getPadding ? m.getPadding() : undefined }; };
        const d = new deck.Deck({ parent: host, controller: false, style: { pointerEvents: 'none' }, views: new deck.MapView({ id: 'm', minimumElevation: -500, fovy: 50 }), viewState: vs(), layers: [deckLayer(s)], onAfterRender });
        const sync = () => d.setProps({ viewState: vs() }); s.map.on('move', sync); s.sa = { deck: d, host, sync }; return;
      }
      s.overlay = new deck.MapboxOverlay({ interleaved: name === 'interleaved', layers: [deckLayer(s)], onAfterRender }); s.map.addControl(s.overlay);
    } catch (e) { diag.startErr = String(e && e.message || e); s.modeFailed = true; }
  }
  const alive = (s, ticket) => st === s && s.on && s.ticket === ticket;
  // What the current way has achieved: has it got tiles, and does its canvas show them?
  function status(s) {
    if (s.three) { const i = s.three.info(); return { drawn: i.drawn, content: (i.used || 0) > 3, info: i }; }
    return { drawn: s.deckDrawn || 0, content: diag.loaded - s.loaded0 > 5, info: { loaded: diag.loaded - s.loaded0 } };
  }
  // Every two seconds: a way that shows picture is kept; one that has tiles and shows nothing for too long, or fails, gives way to the next.
  function judge(s, ticket) {
    if (!alive(s, ticket)) return; const k = ORDER.indexOf(s.mode), t = Date.now() - s.modeT0, v = status(s);
    if (!s.revealed && (s.mode === 'three' ? s.three && s.three.ready() : v.drawn > 0.002)) reveal(s);
    if (v.drawn > 0.002) { s.good = s.mode; if (!s.debugOnly) return; }
    else if (!s.good && (s.modeFailed || s.deckFailed || (v.content && t > JUDGE_MS) || t > GIVE_UP_MS)) {
      s.modeFailed = s.deckFailed = false;
      if (k + 1 < ORDER.length) startMode(s, ORDER[k + 1], ticket); else fail(s);
    }
  }

  // The photos replace the map only once they are ready: until then the flight's own map stays on screen with a note.
  function reveal(s) {
    s.revealed = true; if (s.three && s.three.reveal) s.three.reveal(); setBuildings(s.map, false); s.box.classList.add('drPhotoOn'); credits(s, [...(s.lastCredits || [])]);
  }
  function off() {
    if (!st || !st.on) return; st.on = false; st.ticket++; clearInterval(st.judgeT); stopMode(st);
    setBuildings(st.map, true); document.dispatchEvent(new CustomEvent('drone:photo', { detail: { on: false } }));
    if (st.attr) { st.attr.remove(); st.attr = null; } st.box.classList.remove('drPhotoOn'); st.btn.setAttribute('aria-pressed', 'false');
  }
  async function on() {
    if (!st || st.on) return; const mine = ++st.ticket, s = st; s.on = true; s.good = null; s.btn.setAttribute('aria-pressed', 'true'); s.btn.disabled = true;
    try {
      s.attr = document.createElement('p'); s.attr.className = 'drAttr'; credits(s, []); s.box.append(s.attr);
      s.revealed = false; credits(s, [T('Loading Google photos…')]); document.dispatchEvent(new CustomEvent('drone:photo', { detail: { on: true } })); if (window.countUse) countUse('drone-photo');
      if (DEBUG) debugPanel(s, mine);
      s.judgeT = setInterval(() => judge(s, mine), 1000);
      await startMode(s, ORDER[0], mine);
    } catch (_) { fail(s); } finally { s.btn.disabled = false; }
  }
  function fail(s) { if (st !== s) return; off(); s.btn.title = T('Photo view unavailable'); s.btn.setAttribute('aria-label', T('Photo view unavailable')); }

  // ---- ?dronedebug: what the page sees, and the ways of drawing by hand ---------------------------------------------
  function debugPanel(s, ticket) {
    const d = document.createElement('pre'); d.className = 'drAttr'; d.style.cssText = 'inset-block-start:70px;inset-block-end:auto;white-space:pre-wrap;font-size:12px;max-width:70%'; s.box.append(d);
    const bar = document.createElement('div'); bar.className = 'drAttr'; bar.style.cssText = 'inset-block-start:150px;inset-block-end:auto;display:flex;gap:6px;flex-wrap:wrap'; s.box.append(bar);
    for (const m of ['three', 'standalone', 'separate', 'interleaved']) { const b = document.createElement('button'); b.textContent = m; b.style.cssText = 'font:inherit;padding:4px 8px'; b.onclick = () => { s.good = null; clearInterval(s.judgeT); startMode(s, m, ticket); }; bar.append(b); }
    const iv = setInterval(() => { if (!alive(s, ticket)) { clearInterval(iv); d.remove(); bar.remove(); return; } let v = {}; try { v = status(s); } catch (_) { /* none */ }
      d.textContent = JSON.stringify({ mode: s.mode, good: s.good, secs: Math.round((Date.now() - s.modeT0) / 1000), status: v, diag, err: diag.startErr }); }, 1000);
  }

  document.addEventListener('drone:ready', e => {
    const box = e.detail.box, tools = box.querySelector('.drTools'); if (!tools) return;
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'drPhoto'; btn.textContent = '📷'; btn.setAttribute('aria-pressed', 'false');
    btn.title = T('Photo view (Google 3D)'); btn.setAttribute('aria-label', T('Photo view (Google 3D)')); tools.prepend(btn);
    st = { map: e.detail.map, box, btn, attr: null, on: false, ticket: 0 };
    btn.addEventListener('click', () => { st.on ? off() : on(); });
  });
  document.addEventListener('drone:close', () => { if (st) { st.ticket++; st.on = false; clearInterval(st.judgeT); stopMode(st); st = null; } });
  window.dronePhoto = () => st && st.on;
})();
