/* Drone, photo view: Google's Photorealistic 3D Tiles drawn into the Drone map (the owner's request, 13 Dec). A real photographed
 * city mesh instead of our shapes. Off unless the page carries the Google Map Tiles key (keys.js, written at deploy from the
 * secret GOOGLE_MAP_TILES_KEY; restricted by Google to this site and to that API): without it the button never appears.
 * Off by default each time Drone opens, because Google bills by session: a visitor turns it on with the camera button.
 * deck.gl (assets/vendor/deck, MIT, an unchanged copy, with its Draco decoder) draws the tiles through MapLibre's own camera, so
 * the flight, price labels and controls are the same. Google's terms are kept: its name and the tiles' own copyright credits are
 * shown while the view is on, nothing is saved or recorded from it (Record is off in this view), and the tiles are never cached by us.
 * Any failure turns the view back off and the flight goes on with the usual buildings. */
(function () {
  'use strict';
  const KEY = window.GMAP_TILES_KEY;
  if (!KEY || /^__/.test(KEY) || typeof T === 'undefined') return;
  const SRC = (document.currentScript && document.currentScript.src) || '', VER = (SRC.match(/\?v=[^&]*/) || [''])[0];
  const ROOT = 'https://tile.googleapis.com/v1/3dtiles/root.json';
  const abs = p => new URL(p, document.baseURI).href;
  const DEBUG = /dronedebug/.test(location.search), diag = { http: {}, loaded: 0 };
  let loading = null, st = null; // st: { map, box, btn, overlay, attr, on, ticket }

  function loadDeck() {
    if (window.deck && window.deck.Tile3DLayer) return Promise.resolve();
    return loading || (loading = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'assets/vendor/deck/deck.min.js' + VER; s.onload = ok; s.onerror = no; document.head.append(s); }));
  }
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
  function credits(el, set) { el.innerHTML = '<b>Google</b>' + (set.size ? ' · ' + [...set].map(s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')).join(', ') : ''); }

  function off() {
    if (!st || !st.on) return; st.on = false; st.ticket++;
    try { if (st.overlay) st.map.removeControl(st.overlay); } catch (_) { /* gone */ } st.overlay = null; if (st.stopStandalone) st.stopStandalone();
    setBuildings(st.map, true); document.dispatchEvent(new CustomEvent('drone:photo', { detail: { on: false } }));
    if (st.attr) { st.attr.remove(); st.attr = null; } st.box.classList.remove('drPhotoOn'); st.btn.setAttribute('aria-pressed', 'false');
  }
  async function on() {
    if (!st || st.on) return; const mine = ++st.ticket, s = st; s.on = true; s.btn.setAttribute('aria-pressed', 'true'); s.btn.disabled = true;
    try {
      await loadDeck(); if (!st || st !== s || s.ticket !== mine) return;
      const seen = new Set(); s.attr = document.createElement('p'); s.attr.className = 'drAttr'; credits(s.attr, seen); s.box.append(s.attr);
      const mk = ex => new deck.Tile3DLayer(Object.assign({ id: 'drPhotoTiles', data: ROOT, operation: 'terrain+draw',
        loadOptions: { fetch: DEBUG ? (u, o) => fetch(u, Object.assign({}, o, { headers: Object.assign({}, o && o.headers, { 'X-GOOG-API-KEY': KEY }) })).then(r => { diag.http[r.status] = (diag.http[r.status] || 0) + 1; return r; }, e => { diag.err = String(e); throw e; }) : { headers: { 'X-GOOG-API-KEY': KEY } }, tileset: { maximumScreenSpaceError: 20, maximumMemoryUsage: window.innerWidth <= 860 ? 256 : 512, memoryAdjustedScreenSpaceError: true }, draco: { workerUrl: abs('assets/vendor/deck/draco-worker.js'), libraryPath: abs('assets/vendor/deck/libs/') } },
        onTilesetLoad: t => { t.options.onTraversalComplete = tiles => { const c = new Set(); for (const x of tiles) { const cp = x.content && x.content.gltf && x.content.gltf.asset && x.content.gltf.asset.copyright; if (cp) cp.split(';').forEach(q => q.trim() && c.add(q.trim())); }
          if (s.attr && [...c].join() !== [...seen].join()) { seen.clear(); c.forEach(q => seen.add(q)); credits(s.attr, seen); } return tiles; }; },
        onTileError: e => { diag.tileErr = (diag.tileErr || 0) + 1; diag.last = String(e && e.message || e).slice(0, 80); },
        onTileLoad: () => { diag.loaded++; },
        onTilesetError: () => { fail(s); } }, ex));
      if (DEBUG) {
        const d = document.createElement('pre'); d.className = 'drAttr'; d.style.cssText = 'inset-block-start:70px;inset-block-end:auto;white-space:pre-wrap;font-size:12px;max-width:70%'; s.box.append(d);
        const bar = document.createElement('div'); bar.className = 'drAttr'; bar.style.cssText = 'inset-block-start:150px;inset-block-end:auto;display:flex;gap:6px;flex-wrap:wrap'; s.box.append(bar);
        const logs = []; for (const k of ['error', 'warn']) { const o = console[k]; console[k] = function () { logs.push(k + ': ' + [].map.call(arguments, x => String(x && x.message || x)).join(' ').slice(0, 120)); if (logs.length > 4) logs.shift(); return o.apply(this, arguments); }; }
        const act = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.style.cssText = 'font:inherit;padding:4px 8px'; b.onclick = () => { try { fn(); } catch (e) { logs.push('btn: ' + e.message); } }; bar.append(b); };
        const ban = document.createElement('div'); ban.className = 'drAttr'; ban.style.cssText = 'inset-block-start:110px;inset-block-end:auto;inset-inline-start:50%;transform:translateX(-50%);font:700 18px/1.2 sans-serif'; s.box.append(ban);
        act('CYCLE all (2 min)', async () => { const step = window.__cyc || 22000, V = [['1 separate canvas', () => s.mkOverlay('separate')], ['2 standalone Deck (official recipe)', () => s.mkOverlay('standalone')], ['3 interleaved', () => s.mkOverlay('interleaved')], ['4 separate, depth test off', () => s.mkOverlay('separate', { parameters: { depthTest: false } })], ['5 separate, seen from above', () => { s.mkOverlay('separate'); s.map.jumpTo({ center: [55.1384, 25.0777], zoom: 16, pitch: 0, bearing: 0 }); }]];
          for (let i = 0; i < V.length && s.on; i++) { ban.textContent = 'VARIANT ' + V[i][0] + ' — screenshot at the end'; V[i][1](); await new Promise(r => setTimeout(r, step)); }
          ban.textContent = 'cycle finished'; });
        act('interleaved', () => s.mkOverlay('interleaved'));
        act('standalone', () => s.mkOverlay('standalone'));
        act('separate canvas', () => s.mkOverlay('separate'));
        act('draw only', () => s.mkOverlay('separate', { operation: 'draw' }));
        act('no depth test', () => s.mkOverlay('separate', { parameters: { depthTest: false } }));
        act('top view', () => s.map.jumpTo({ center: [55.1384, 25.0777], zoom: 16, pitch: 0, bearing: 0 }));
        act('lift 40m', () => s.mkOverlay('separate', { modelMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 40, 1] }));
        const iv = setInterval(() => { if (!s.on) { clearInterval(iv); d.remove(); bar.remove(); ban.remove(); return; }
          const dk = (s.overlay && s.overlay._deck) || (s.sa && s.sa.deck); const lv = dk && dk.layerManager && dk.layerManager.getLayers().find(l => l.id === 'drPhotoTiles'); const ts = lv && lv.state && lv.state.tileset3d;
          let info = {}; try { const sub = lv.getSubLayers(); info.sub = sub.length; info.subIds = sub.slice(0, 2).map(l => l.constructor.name + ':' + l.id.slice(-24)); const t = ts.selectedTiles.find(x => x.content && x.content.gltf); info.t = t && { type: t.content.type, org: t.content.cartographicOrigin, gl: !!t.content.gltf, bv: t.boundingVolume && t.boundingVolume.center && [...t.boundingVolume.center].map(Math.round) }; } catch (e) { info.e = e.message; }
          let cam = null; try { const tr = s.map.transform; cam = { z: +s.map.getZoom().toFixed(1), p: Math.round(s.map.getPitch()), fov: tr.fov, near: tr.nearZ, far: tr.farZ }; } catch (_) { /* none */ }
          d.textContent = JSON.stringify({ diag, selected: ts && ts.selectedTiles && ts.selectedTiles.length, tiles: ts && ts.tiles && ts.tiles.length, info, cam, logs }); }, 1000);
      }
      // Drawn on deck.gl's own transparent canvas over the map, with its own depth buffer: sharing the map's (interleaved) left every
      // tile hidden on the owner's screen (14 Dec). The debug view can flip it back to check.
      // Three ways to draw the tiles: on deck.gl's own canvas over the map (default), inside the map's canvas (interleaved), or
      // deck.gl's official example recipe: a plain Deck with its own MapView, steered by the map's camera (standalone).
      s.stopStandalone = () => { if (s.sa) { try { s.map.off('move', s.sa.sync); s.sa.deck.finalize(); s.sa.host.remove(); } catch (_) { /* gone */ } s.sa = null; } };
      s.mkOverlay = (mode, props) => {
        if (s.overlay) { try { s.map.removeControl(s.overlay); } catch (_) { /* gone */ } s.overlay = null; } s.stopStandalone();
        const layer = mk(props || {});
        if (mode === 'standalone') {
          const host = document.createElement('div'); host.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:1'; s.box.append(host);
          const vs = () => { const m = s.map, c = m.getCenter(); return { longitude: c.lng, latitude: c.lat, zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing(), padding: m.getPadding ? m.getPadding() : undefined }; };
          const d = new deck.Deck({ parent: host, controller: false, style: { pointerEvents: 'none' }, views: new deck.MapView({ id: 'm', minimumElevation: -500, fovy: 50 }), viewState: vs(), layers: [layer] });
          const sync = () => d.setProps({ viewState: vs() }); s.map.on('move', sync); s.sa = { deck: d, host, sync }; return;
        }
        s.overlay = new deck.MapboxOverlay({ interleaved: mode === 'interleaved', layers: [layer] }); s.map.addControl(s.overlay);
      };
      s.mkOverlay('separate');
      setBuildings(s.map, false); s.box.classList.add('drPhotoOn'); document.dispatchEvent(new CustomEvent('drone:photo', { detail: { on: true } })); if (window.countUse) countUse('drone-photo');
    } catch (_) { fail(s); } finally { s.btn.disabled = false; }
  }
  function fail(s) { if (st !== s) return; off(); s.btn.title = T('Photo view unavailable'); s.btn.setAttribute('aria-label', T('Photo view unavailable')); }

  document.addEventListener('drone:ready', e => {
    const box = e.detail.box, tools = box.querySelector('.drTools'); if (!tools) return;
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'drPhoto'; btn.textContent = '📷'; btn.setAttribute('aria-pressed', 'false');
    btn.title = T('Photo view (Google 3D)'); btn.setAttribute('aria-label', T('Photo view (Google 3D)')); tools.prepend(btn);
    st = { map: e.detail.map, box, btn, overlay: null, attr: null, on: false, ticket: 0 };
    btn.addEventListener('click', () => { st.on ? off() : on(); });
  });
  document.addEventListener('drone:close', () => { if (st) { st.ticket++; st.on = false; st = null; } });
  window.dronePhoto = () => st && st.on;
})();
