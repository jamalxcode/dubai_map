/* Drone: a simulated low flight through Dubai between its real 3D buildings, with the area price labels floating over
 * the areas it passes (the owner's request, 13 Dec). Not a live view and not a recording: the camera follows a smooth
 * path through a few hand-set waypoints at a constant speed, over OpenFreeMap's building shapes and heights
 * (the same free vector tiles as the base map; no new data, no key). A MapLibre map over the 2D map, like 3D, Peaks and
 * Street; the 2D map underneath is not touched, and "Back to the map" puts its view back exactly as it was.
 *
 * Reads atlas.js's globals (map, viewCtl, T, safe, AREAS, POINTS, LABEL, OUTLINES, LEAD, styleFor, labelBox, labelText,
 * labelName, sumView, focusArea, closeSheet, countUse, cssVar) and flight.js's FlightPath, and is wrapped in its own
 * function. The path maths (constant speed, heading, banking) is in flight.js, where it is unit-tested.
 *
 * A tap on an area (its label, or the ground) pauses the flight, shows the 2D map with that area's card as usual, and
 * closing the card brings the flight back where it was. Dragging, zooming or tilting the view pauses it; "Resume"
 * flies the camera back onto the path. With reduced motion asked for, there is no flight: a few still views, one
 * waypoint after another.
 */
(function () {
  'use strict';
  // ---- Routes: [lat, lng, height above the ground in metres]. The camera heads along the curve through them. -------
  // Placed by hand on the map; the first leg of each starts over open water or a road, so the first frame is clear.
  const ROUTES = [
    { id: 'marina', name: T('Dubai Marina, JBR and the Palm'), wp: [
      [25.0905, 55.1465, 230], [25.0855, 55.1425, 200], [25.0805, 55.1385, 190], [25.0775, 55.1345, 190], [25.0770, 55.1305, 200],
      [25.0830, 55.1290, 220], [25.0930, 55.1360, 240], [25.1020, 55.1440, 260], [25.1120, 55.1330, 280], [25.1250, 55.1200, 300]] },
    { id: 'szr', name: T('Sheikh Zayed Road to Downtown'), wp: [
      [25.1000, 55.1700, 260], [25.1150, 55.1850, 260], [25.1280, 55.2000, 280], [25.1450, 55.2150, 300], [25.1650, 55.2300, 300],
      [25.1850, 55.2450, 320], [25.2000, 55.2560, 340], [25.2060, 55.2640, 330], [25.2000, 55.2720, 320], [25.1950, 55.2760, 300]] },
    { id: 'creek', name: T('Dubai Creek, Deira and Al Fahidi'), wp: [
      [25.2700, 55.3000, 240], [25.2650, 55.3060, 220], [25.2590, 55.3130, 220], [25.2540, 55.3190, 230], [25.2470, 55.3260, 250],
      [25.2400, 55.3330, 260], [25.2330, 55.3350, 260]] }];
  window.DRONE_ROUTES = ROUTES; // read by the tests
  if (typeof map === 'undefined' || typeof viewCtl === 'undefined' || !window.FlightPath) return;

  const SPEEDS = [1, 2];          // × the cruising speed
  const CRUISE = 45;              // metres a second at 1× (about 160 km/h: a drone's flight, not a walk)
  const PITCH = 74;               // degrees from straight down: looking well ahead, buildings against the sky
  const MAX_BANK = 12;            // degrees of lean into a turn
  const ROLL_SIGN = -1;           // MapLibre's roll is positive to the left; a right turn leans right
  const RANGE = 2800;             // labels for areas this near the view's middle
  const MAX_LABELS = 24;
  const STILL_MS = 5000;          // reduced motion: a still view every 5 seconds (at 1×)
  const canGL = () => window.maplibregl && (!maplibregl.supported || maplibregl.supported());
  const reduced = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
  const small = () => matchMedia('(max-width:860px)').matches;
  const dark = () => document.documentElement.dataset.theme === 'dark';
  const F = window.FlightPath;
  const bearingTo = (a, b) => { const k = Math.cos(a.lat * Math.PI / 180); return (Math.atan2((b.lng - a.lng) * k, b.lat - a.lat) * 180 / Math.PI + 360) % 360; };
  const inRing = (x, y, r) => { let inside = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; } return inside; };

  // ---- The button: in the view bar after Street (a chip on phones, which carry the whole bar) -----------------------
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'peaksBtn drBtn'; btn.textContent = T('Drone');
  btn.title = T('Fly low over Dubai between its buildings, with each area\'s prices'); btn.setAttribute('aria-pressed', 'false'); btn.hidden = true;
  (function addBtn() { const v = document.querySelector('.views'), st = v && (v.querySelector('.stBtn') || v.querySelector('.peaksBtn')); if (st) st.after(btn); else setTimeout(addBtn, 300); })();
  setInterval(() => { const h = !canGL(); if (btn.hidden !== h) { btn.hidden = h; if (window.atlasState === 'ready' && typeof renderLabels === 'function') renderLabels(); } }, 1500);
  btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); mD ? closeDrone() : openDrone(); });
  // "Fly over this area" in an area's card (atlas.js writes the link; it carries the area's name).
  document.addEventListener('click', e => { const l = e.target.closest && e.target.closest('[data-fly]'); if (!l) return;
    const a = AREAS.find(x => x.label === l.dataset.fly); if (!a || !canGL()) return; e.preventDefault(); openDrone({ area: a }); });

  let mD = null, box = null, path = null, route = null, routes = [], s = 0, speedIx = 0, playing = false, raf = 0, last = 0, hdg = 0, bnk = 0;
  let away = false, awaiting = false, wasPlaying = false, saved = null, tok = 0, userHold = false, still = false, stillIx = 0, stillT = 0, awayT = 0, labelT = 0, nowT = 0;
  const labels = new Map(); // key -> { el, c }
  let labelBox_ = null;

  // ---- A flight over one area (from its card): a pass along its longer side, a little way before and beyond it ---------
  function areaRoute(a) {
    const o = (typeof OUTLINES !== 'undefined' && OUTLINES || []).find(x => x.label === a.label);
    let w = a.lng - 0.01, e = a.lng + 0.01, so = a.lat - 0.009, n = a.lat + 0.009;
    if (o && o.rings && o.rings.length) { const xs = [], ys = []; o.rings.forEach(r => r.forEach(([x, y]) => { xs.push(x); ys.push(y); }));
      w = Math.min(...xs); e = Math.max(...xs); so = Math.min(...ys); n = Math.max(...ys); }
    const k = Math.cos(a.lat * Math.PI / 180), cx = (w + e) / 2, cy = (so + n) / 2, hw = (e - w) / 2 * k * 111320, hh = (n - so) / 2 * 110570;
    const east = hw >= hh, half = Math.max(hw, hh), L = Math.min(2600, Math.max(1500, half + 900)), side = 140;
    // Unit steps along the pass and across it, in degrees per metre.
    const along = east ? [0, 1 / (111320 * k)] : [1 / 110570, 0], across = east ? [1 / 110570, 0] : [0, 1 / (111320 * k)];
    const at = (f, off, alt) => [cy + along[0] * L * f + across[0] * off, cx + along[1] * L * f + across[1] * off, alt];
    return { id: 'area', name: T('Over {area}', { area: T.place(a.label) }), wp: [at(-1, 0, 300), at(-0.35, side, 250), at(0.35, -side, 250), at(1, 0, 300)] };
  }

  function areaHere(c) {
    const at = { lat: c.lat, lng: c.lng }; let a = null;
    try { a = areaAtPoint(at); } catch (_) { a = null; }
    if (a && a.lat != null) return a;
    let best = null, bd = 6000; // nearest placed area within 6 km of the map's middle
    for (const x of (typeof AREAS !== 'undefined' ? AREAS : [])) { if (x.lat == null || x.staff) continue; const m = F.metres(at, x); if (m < bd) { bd = m; best = x; } }
    return best;
  }

  // ---- Light: four times of day. Sky, haze and the sun's direction on the buildings (clear of the price blues) -----------
  const SUNS = [
    { id: 'golden', name: T('Golden hour'), sky: { 'sky-color': '#E2BC94', 'horizon-color': '#F8E3C6', 'fog-color': '#F3E4CD' }, light: [1.3, 250, 75, '#FFEBD0', 0.3] },
    { id: 'morning', name: T('Morning'), sky: { 'sky-color': '#BFD4E6', 'horizon-color': '#F4EBDD', 'fog-color': '#EEE9E0' }, light: [1.3, 100, 70, '#FFF6E8', 0.28] },
    { id: 'noon', name: T('Midday'), sky: { 'sky-color': '#8FB8E0', 'horizon-color': '#E6EEF5', 'fog-color': '#E8EDF1' }, light: [1.2, 180, 25, '#FFFFFF', 0.25] },
    { id: 'dusk', name: T('Dusk'), sky: { 'sky-color': '#2E2638', 'horizon-color': '#8C5B45', 'fog-color': '#3B2F2D' }, light: [1.3, 255, 82, '#F0C0A0', 0.18] }];
  let sunIx = 0;
  function applySun() {
    const u = SUNS[sunIx]; if (!mD) return;
    try { mD.setSky(Object.assign({ 'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.3, 'atmosphere-blend': u.id === 'dusk' ? 0.5 : 0.6 }, u.sky)); } catch (_) { /* no sky in an older MapLibre */ }
    try { mD.setLight({ anchor: 'map', position: [u.light[0], u.light[1], u.light[2]], color: u.light[3], intensity: u.light[4] }); } catch (_) { /* default light */ }
    const b = box && box.querySelector('.drSun'); if (b) { b.title = T('Light') + ': ' + u.name; b.setAttribute('aria-label', T('Light') + ': ' + u.name); }
    box && (box.dataset.sun = u.id);
    document.dispatchEvent(new CustomEvent('drone:sun', { detail: { id: u.id, light: u.light } }));
  }

  // ---- Open and close ----------------------------------------------------------------------------------------------
  function openDrone(arg) {
    if (!canGL()) return;
    if (mD) closeDrone();
    for (const f of ['closeStreet', 'close3d', 'closePeaks']) if (typeof window[f] === 'function') window[f]();
    if (typeof closeSheet === 'function') closeSheet();
    map.closePopup();
    const t = ++tok;
    saved = { center: map.getCenter(), zoom: map.getZoom() };  // put back exactly on exit
    // Opened from the button: fly over whatever the map shows (the area under its middle, else the nearest one), not always the same place.
    const here = arg && arg.area ? arg.area : (!arg || !arg.route ? areaHere(saved.center) : null);
    const extra = here ? areaRoute(here) : null;
    routes = extra ? [extra].concat(ROUTES) : ROUTES.slice();
    route = extra || ROUTES.find(r => r.id === (arg && arg.route)) || ROUTES[0];
    path = F.build(route.wp.map(([lat, lng, alt]) => ({ lat, lng, alt })), { step: 10 });
    s = 0; speedIx = 0; playing = false; away = false; awaiting = false; userHold = false; still = reduced(); stillIx = 0;
    box = document.createElement('div'); box.className = 'map3d drone';
    box.innerHTML = '<div class="m3" id="mD"></div><div class="drVig" aria-hidden="true"></div>' +
      '<button type="button" class="btn primary m3x">' + T('Back to the map') + '</button>' +
      '<div class="drUI"><div class="drLabels"></div>' +
        '<p class="drNow" aria-live="polite"></p>' +
        '<div class="drTools"><button type="button" class="drSun" aria-label="' + T('Light') + '">☀</button>' +
          '<button type="button" class="drStreet" title="' + T('Street view here') + '" aria-label="' + T('Street view here') + '">⚑</button>' +
          (window.MediaRecorder ? '<button type="button" class="drRec" aria-pressed="false" title="' + T('Record') + '" aria-label="' + T('Record') + '">●</button>' : '') + '</div>' +
        '<p class="m3n drNote">' + T('A simulated flight over the map, not a live view. Buildings: OpenStreetMap contributors.') + '</p>' +
        '<button type="button" class="btn primary drResume" hidden>' + T('Resume') + '</button>' +
        '<div class="drBar" role="group" aria-label="' + T('Flight controls') + '">' +
          '<button type="button" class="drStep drPrev" aria-label="' + T('Previous stop') + '" hidden>◀</button>' +
          '<button type="button" class="drPlay" aria-pressed="false" aria-label="' + T('Play') + '">▶</button>' +
          '<button type="button" class="drStep drNext" aria-label="' + T('Next stop') + '" hidden>▶▶</button>' +
          '<button type="button" class="drSpeed" aria-label="' + T('Speed') + ' 1×">1×</button>' +
          '<select class="drRoute" aria-label="' + T('Route') + '"></select>' +
          '<div class="drProg" role="progressbar" aria-label="' + T('Flight progress') + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>' +
        '</div></div>';
    document.querySelector('.mapWrap').append(box);
    const sel = box.querySelector('.drRoute');
    routes.forEach(r => { const o = document.createElement('option'); o.value = r.id; o.textContent = r.name; sel.append(o); }); sel.value = route.id;
    sel.addEventListener('change', () => { const r = routes.find(x => x.id === sel.value); if (r) setRoute(r, true); });
    box.querySelector('.m3x').addEventListener('click', closeDrone);
    box.querySelector('.drPlay').addEventListener('click', () => { if (playing) pause(); else start(); });
    box.querySelector('.drResume').addEventListener('click', () => start());
    box.querySelector('.drSpeed').addEventListener('click', () => { speedIx = (speedIx + 1) % SPEEDS.length; box.querySelector('.drSpeed').textContent = SPEEDS[speedIx] + '×'; box.querySelector('.drSpeed').setAttribute('aria-label', T('Speed') + ' ' + SPEEDS[speedIx] + '×'); countUse('drone-speed', SPEEDS[speedIx] + 'x'); if (still && playing) startStill(); });
    sunIx = dark() ? 3 : 0;
    box.querySelector('.drSun').addEventListener('click', () => { sunIx = (sunIx + 1) % SUNS.length; applySun(); countUse('drone-light', SUNS[sunIx].id); });
    box.querySelector('.drStreet').addEventListener('click', () => { const c = mD.getCenter(), a = areaAtPoint({ lat: c.lat, lng: c.lng }); if (a && window.openStreet) { countUse('drone-to-street'); openStreet(a); } });
    const rb = box.querySelector('.drRec'); if (rb) rb.addEventListener('click', toggleRecord);
    box.querySelector('.drPrev').addEventListener('click', () => stepStill(-1));
    box.querySelector('.drNext').addEventListener('click', () => stepStill(1));
    box.querySelectorAll('.drStep').forEach(b => b.hidden = !still);
    const p0 = F.at(path, 0);
    mD = new maplibregl.Map({ container: 'mD', style: styleFor(), center: [p0.lng, p0.lat], zoom: 15, pitch: PITCH, bearing: p0.heading, maxPitch: 85, maxZoom: 22,
      attributionControl: { compact: true }, fadeDuration: 0, pixelRatio: small() ? Math.min(window.devicePixelRatio || 1, 1.5) : undefined,
      canvasContextAttributes: { antialias: !small() } });
    btn.setAttribute('aria-pressed', 'true'); btn.classList.add('on'); countUse('drone', route.id);
    mD.on('load', () => { if (t !== tok || !mD) return; style(); pad(); if (mD.setVerticalFieldOfView) mD.setVerticalFieldOfView(small() ? 55 : 50); document.dispatchEvent(new CustomEvent('drone:ready', { detail: { map: mD, box } })); hdg = p0.heading; bnk = 0; pose(0, null); progress(); placeLabels(); nowOver(); });
    mD.on('move', onMove);
    // Dragging, zooming or tilting by hand takes the flight over: it pauses, and "Resume" flies back onto the path.
    mD.on('movestart', e => { if (e.originalEvent && playing) { pause(); userHold = true; showResume(); } else if (e.originalEvent) { userHold = true; showResume(); } });
    mD.on('click', e => { const a = areaAtPoint(e.lngLat); if (a) openCard(a); });
    addEventListener('resize', onResize);
    document.querySelector('.mapWrap').dataset.drone = '1';
  }
  function closeDrone() {
    if (!mD && !box) return;
    document.dispatchEvent(new CustomEvent('drone:close')); stopRecord(); tok++; stopLoop(); clearInterval(stillT); clearTimeout(awayT); removeEventListener('resize', onResize);
    labels.forEach(x => x.el.remove()); labels.clear();
    try { if (mD) mD.remove(); } catch (_) { /* already gone */ }
    mD = null; if (box) box.remove(); box = null; playing = false; away = false; awaiting = false; userHold = false; path = null;
    btn.setAttribute('aria-pressed', 'false'); btn.classList.remove('on');
    delete document.querySelector('.mapWrap').dataset.drone;
    if (saved) { map.setView(saved.center, saved.zoom, { animate: false }); saved = null; }
  }
  // Wide screens: the side panel floats over the left of the map, so the view's middle is the open part to its right.
  function pad() { if (!mD) return; let w = 0;
    if (matchMedia('(min-width:1100px)').matches) { const q = document.createElement('i'); q.style.cssText = 'position:absolute;visibility:hidden;width:var(--paneW);height:0'; box.append(q); w = q.getBoundingClientRect().width || 0; q.remove(); } mD.setPadding({ left: w, right: 0, top: 0, bottom: 0 }); }
  function onResize() { if (mD && !away) { mD.resize(); pad(); placeLabels(); } }

  // ---- The map's layers: price-coloured ground, raised buildings, sky and haze ------------------------------------
  function areaFeatures() {
    const byL = new Map(POINTS.map(p => [p.a.label, p]));
    return ((typeof OUTLINES !== 'undefined' && OUTLINES) || []).filter(o => byL.has(o.label) && LABEL.colorOf)
      .map(o => ({ type: 'Feature', properties: { c: cssVar(LABEL.colorOf(byL.get(o.label).v)) }, geometry: { type: 'Polygon', coordinates: o.rings } }));
  }
  function style() {
    const st = mD.getStyle(), src = Object.keys(st.sources).find(k => st.sources[k].type === 'vector'), d = dark(), sm = small();
    // Symbols repeated along roads multiply at low altitude (the tiles stop at zoom 14, so they are stretched): one-way
    // arrows, house numbers and small points of interest are hidden; road names, shields and places stay.
    for (const l of st.layers || []) if (l.type === 'symbol' && (/one_way|housenumber/.test(l.id) || /^poi/.test(l['source-layer'] || ''))) mD.setLayoutProperty(l.id, 'visibility', 'none');
    const firstSym = (st.layers || []).find(l => l.type === 'symbol' && l.layout && l.layout.visibility !== 'none'), under = firstSym && firstSym.id;
    const feats = areaFeatures();
    mD.addSource('drAreas', { type: 'geojson', data: { type: 'FeatureCollection', features: feats } });
    mD.addLayer({ id: 'drAreaFill', type: 'fill', source: 'drAreas', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': d ? 0.42 : 0.38 } },
      ((st.layers || []).find(l => l['source-layer'] === 'transportation') || {}).id || under);
    mD.addLayer({ id: 'drAreaLine', type: 'line', source: 'drAreas', paint: { 'line-color': ['get', 'c'], 'line-width': 2.5, 'line-opacity': 0.85 } }, under);
    // The buildings OpenFreeMap has (an area with none is just ground): tiers of tall towers only (their full-footprint
    // outline is marked hide_3d), warm stone, lighter the taller. Only from zoom 14, where the tiles carry them.
    if (src) mD.addLayer({ id: 'drBld', type: 'fill-extrusion', source: src, 'source-layer': 'building', minzoom: 14, filter: ['all', ['!=', ['get', 'hide_3d'], true], ['!', ['>=', ['coalesce', ['get', 'render_height'], 8], 820]], ['!', ['all', ['>=', ['coalesce', ['get', 'render_height'], 8], 320], ['<=', ['coalesce', ['get', 'render_height'], 8], 322]]]], // not the 828 m and 321 m boxes: drone-world.js draws the Burj Khalifa and Burj Al Arab instead
      paint: { 'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, d ? '#4C4237' : '#D2BFA0', 40, d ? '#5E5347' : '#DCCDB2', 100, d ? '#6E6A66' : '#D4D8DC', 200, d ? '#7C8590' : '#C3CFDB', 350, d ? '#8C98A6' : '#B4C4D6'],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': sm ? 1 : 0.94, 'fill-extrusion-vertical-gradient': !sm } }, under);
    applySun();
  }
  // The view changed (Home picker, view bar): the ground colours and the labels follow, after the page has redrawn.
  function refresh() { setTimeout(() => { if (!mD || !mD.getSource('drAreas')) return; mD.getSource('drAreas').setData({ type: 'FeatureCollection', features: areaFeatures() });
    labels.forEach(x => x.el.remove()); labels.clear(); placeLabels(); }, 200); }
  for (const id of ['home', 'metric']) { const el = document.getElementById(id); if (el) el.addEventListener('change', refresh); }

  // ---- Record: the flight as a video file, made by the browser from the map picture (labels are not in it) ------------------
  let rec = null, recChunks = [];
  function toggleRecord() { rec ? stopRecord() : startRecord(); }
  function startRecord() {
    if (!mD || rec || !window.MediaRecorder || (window.dronePhoto && window.dronePhoto())) return; // Google's terms: nothing recorded from its photo view const cv = mD.getCanvas(); if (!cv.captureStream) return;
    const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'], mt = types.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t));
    try { rec = new MediaRecorder(cv.captureStream(30), mt ? { mimeType: mt, videoBitsPerSecond: 8e6 } : { videoBitsPerSecond: 8e6 }); } catch (_) { rec = null; return; }
    recChunks = []; rec.ondataavailable = e => { if (e.data && e.data.size) recChunks.push(e.data); };
    const r = rec; rec.onstop = () => { if (!recChunks.length) return; const type = r.mimeType || 'video/webm', blob = new Blob(recChunks, { type }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'dubai-drone-' + route.id + (/mp4/.test(type) ? '.mp4' : '.webm'); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); recChunks = []; };
    rec.start(1000); const b = box && box.querySelector('.drRec'); if (b) { b.setAttribute('aria-pressed', 'true'); b.title = T('Stop recording'); b.setAttribute('aria-label', T('Stop recording')); }
    countUse('drone-record'); if (!playing) start();
  }
  function stopRecord() {
    if (!rec) return; const r = rec; rec = null; try { if (r.state !== 'inactive') r.stop(); } catch (_) { /* already stopped */ }
    const b = box && box.querySelector('.drRec'); if (b) { b.setAttribute('aria-pressed', 'false'); b.title = T('Record'); b.setAttribute('aria-label', T('Record')); }
  }

  // ---- The flight --------------------------------------------------------------------------------------------------
  // Where the camera is at distance d along the path: heading eases towards the path's direction and the camera leans into
  // turns, both a little behind the path, so corners are smooth.
  function pose(d, dt) {
    const p = F.at(path, d), want = F.bank(path, d, CRUISE * SPEEDS[speedIx], MAX_BANK), k = dt == null ? 1 : 1 - Math.exp(-dt / 0.4);
    hdg = (hdg + F.angleDiff(p.heading, hdg) * k + 360) % 360; bnk += (want - bnk) * (dt == null ? 1 : 1 - Math.exp(-dt / 0.5));
    // A little hand-held life: slow, small drifts in heading, pitch and lean (none with reduced motion or in stills).
    const w = dt != null && !reduced() ? performance.now() / 1000 : 0, sh = w ? [0.25 * Math.sin(w * 1.1) + 0.12 * Math.sin(w * 2.7), 0.35 * Math.sin(w * 0.9 + 1) + 0.15 * Math.sin(w * 2.1), 0.3 * Math.sin(w * 1.7 + 2)] : [0, 0, 0];
    const o = mD.calculateCameraOptionsFromCameraLngLatAltRotation(new maplibregl.LngLat(p.lng, p.lat), p.alt, hdg + sh[0], PITCH + sh[1], ROLL_SIGN * bnk + sh[2]);
    mD.jumpTo(o);
    cam = { lat: p.lat, lng: p.lng };
  }
  let cam = null;
  function loop(t) {
    raf = 0; if (!mD || !playing || away || still) return;
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 1 / 60; last = t;
    s = Math.min(path.length, s + CRUISE * SPEEDS[speedIx] * dt);
    pose(s, dt); progress();
    if (s >= path.length) { finish(); return; }
    raf = requestAnimationFrame(loop);
  }
  function stopLoop() { if (raf) cancelAnimationFrame(raf); raf = 0; last = 0; }
  function setPlay(on) {
    playing = on; const b = box && box.querySelector('.drPlay'); if (!b) return;
    b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '❚❚' : (s >= path.length - 1 ? '↻' : '▶'); b.setAttribute('aria-label', on ? T('Pause') : (s >= path.length - 1 ? T('Replay') : T('Play')));
  }
  function start() {
    if (!mD || away) return;
    if (s >= path.length - 1) { s = 0; hdg = F.at(path, 0).heading; bnk = 0; }
    userHold = false; showResume();
    setPlay(true); countUse('drone-play');
    if (still) { startStill(); return; }
    // After the view was taken by hand, the camera flies back onto the path before the flight goes on.
    const back = backOnPath(); stopLoop(); last = 0;
    if (back) { const t = tok; mD.once('moveend', () => { if (t === tok && playing) raf = requestAnimationFrame(loop); }); }
    else raf = requestAnimationFrame(loop);
  }
  // Is the camera far from where the path says it should be (the visitor moved it)? Then ease back to the path.
  function backOnPath() {
    const p = F.at(path, s), c = mD.getCenter(); if (!cam) return false;
    const o = mD.calculateCameraOptionsFromCameraLngLatAltRotation(new maplibregl.LngLat(p.lng, p.lat), p.alt, hdg, PITCH, ROLL_SIGN * bnk);
    const off = F.metres({ lat: c.lat, lng: c.lng }, { lat: o.center.lat, lng: o.center.lng });
    if (off < 8 && Math.abs(mD.getBearing() - hdg) < 2) return false;
    if (reduced()) { mD.jumpTo(o); return false; }
    mD.easeTo(Object.assign({}, o, { duration: 900 })); return true;
  }
  function pause() { playing = false; stopLoop(); clearInterval(stillT); setPlay(false); }
  function finish() { stopLoop(); setPlay(false); stopRecord(); const r = box && box.querySelector('.drNow'); if (r) r.dataset.end = '1'; }
  function progress() {
    const pct = path.length ? Math.round(s / path.length * 100) : 0, p = box && box.querySelector('.drProg');
    if (p) { p.setAttribute('aria-valuenow', String(pct)); p.firstChild.style.width = pct + '%'; }
  }
  function showResume() { const r = box && box.querySelector('.drResume'); if (r) r.hidden = !(userHold && !playing); }
  function setRoute(r, play) {
    route = r; path = F.build(r.wp.map(([lat, lng, alt]) => ({ lat, lng, alt })), { step: 10 });
    pause(); s = 0; stillIx = 0; userHold = false; showResume(); const p = F.at(path, 0); hdg = p.heading; bnk = 0; pose(0, null); progress(); countUse('drone-route', r.id);
    labels.forEach(x => x.el.remove()); labels.clear(); placeLabels(); nowOver();
    if (play) start();
  }
  // Reduced motion: no flight, a still view at each waypoint (jumped to), moving on every few seconds or by the buttons.
  function stepStill(dir) { if (!path) return; stillIx = (stillIx + dir + path.marks.length) % path.marks.length; s = path.marks[stillIx]; const p = F.at(path, s); hdg = p.heading; bnk = 0; pose(s, null); progress(); placeLabels(); nowOver(); }
  function startStill() { clearInterval(stillT); stillT = setInterval(() => stepStill(1), STILL_MS / SPEEDS[speedIx]); }

  // ---- The area under the view: its name in the corner -------------------------------------------------------------
  function areaAtPoint(ll) {
    const byL = new Map(AREAS.map(a => [a.label, a]));
    for (const o of (typeof OUTLINES !== 'undefined' && OUTLINES) || []) { const a = byL.get(o.label); if (a && a.lat != null && o.rings.some(r => r.length > 2 && inRing(ll.lng, ll.lat, r))) return a; }
    let best = null, bd = 700;
    for (const a of AREAS) if (a.lat != null) { const d = F.metres({ lat: ll.lat, lng: ll.lng }, a); if (d < bd) { bd = d; best = a; } }
    return best;
  }
  function nowOver() {
    const el = box && box.querySelector('.drNow'); if (!el || !mD) return; const c = mD.getCenter(), a = areaAtPoint({ lat: c.lat, lng: c.lng });
    el.textContent = a ? T('Over {area}', { area: T.place(a.label) }) : ''; el.hidden = !a;
  }

  // ---- Price labels over the areas near the view --------------------------------------------------------------------
  // Placed by labels.js as on the 2D map (no overlaps; crowded ones merge into one; none under a control), about six times
  // a second; between those, each label follows its area's point on every frame. They fade with distance and at the
  // bottom of the screen, where the drone has passed them.
  function blocksFor(cr) {
    return [...box.querySelectorAll('.m3x,.drBar,.drNow:not([hidden]),.drResume:not([hidden]),.drNote')].map(e => e.getBoundingClientRect())
      .filter(r => r.width && r.right > cr.left && r.left < cr.right && r.bottom > cr.top && r.top < cr.bottom)
      .map(r => ({ x: r.left - cr.left + r.width / 2, y: r.top - cr.top + r.height / 2, w: r.width, h: r.height }));
  }
  function placeLabels() {
    labelT = performance.now();
    if (!mD || away || !POINTS.length || !LABEL.colorOf || typeof RentLabels === 'undefined') return;
    const c = mD.getContainer(), W = c.clientWidth, H = c.clientHeight; if (!W || !H) return;
    const ctr = mD.getCenter(), at = { lat: ctr.lat, lng: ctr.lng }, b = mD.getBearing(), cr = c.getBoundingClientRect();
    const items = [];
    for (const q of POINTS) {
      const a = q.a; if (a.lat == null) continue; const d = F.metres(at, a);
      if (d > RANGE || (d > 250 && Math.abs(F.angleDiff(bearingTo(at, a), b)) > 100)) continue; // far, or behind the camera
      const pt = mD.project([a.lng, a.lat]); if (!(pt.x > -80 && pt.x < W + 80 && pt.y > -40 && pt.y < H + 40)) continue;
      items.push(Object.assign({ x: pt.x, y: pt.y, lat: a.lat, lng: a.lng, d }, q));
    }
    items.sort((p, q) => q.n - p.n); items.length = Math.min(items.length, MAX_LABELS);
    const metric = LABEL.metric, size = (members, val) => labelBox(labelText(val, metric), labelName(members), false);
    const cl = RentLabels.place(items, size, { pad: 6, sum: sumView(), blocks: blocksFor(cr), view: { x0: 0, y0: 0, x1: W, y1: H }, lead: LEAD }).filter(x => !x.hidden);
    const host = box.querySelector('.drLabels'), seen = new Set();
    for (const x of cl) {
      const g = x.members, key = g.map(o => o.a.label).sort().join('|'), txt = labelText(x.val, metric), name = labelName(g);
      let rec = labels.get(key);
      if (!rec) {
        const el = document.createElement('div'); el.setAttribute('role', 'button'); el.tabIndex = 0;
        el.addEventListener('click', ev => { ev.stopPropagation(); const cur = labels.get(key); if (cur && cur.c.single) openCard(cur.c.members[0].a); });
        el.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); const cur = labels.get(key); if (cur && cur.c.single) openCard(cur.c.members[0].a); } });
        host.append(el); rec = { el, c: x, sig: '' }; labels.set(key, rec);
        requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on'))); // fades in
      }
      clearTimeout(rec.gone); rec.gone = 0; rec.c = x; seen.add(key);
      const sig = txt + '|' + name + '|' + x.single + '|' + g.every(o => o.thin) + '|' + x.val;
      if (rec.sig !== sig) {
        rec.sig = sig; rec.el.className = 'rl rl3 drLbl' + (x.single ? '' : ' grp') + (g.every(o => o.thin) ? ' thin' : '') + (rec.el.classList.contains('on') ? ' on' : '');
        rec.el.style.setProperty('--c', LABEL.colorOf(x.val)); rec.el.style.setProperty('--on', LABEL.inkOf ? LABEL.inkOf(x.val) : '');
        rec.el.innerHTML = '<b>' + safe(txt) + '</b><small>' + safe(name) + '</small>';
        rec.el.title = x.single ? name : g.map(o => T.place(o.a.label)).join(', ');
      }
      rec.d = x.d;
    }
    labels.forEach((rec, key) => { if (seen.has(key)) return; rec.el.classList.remove('on');
      if (!rec.gone) rec.gone = setTimeout(() => { rec.el.remove(); labels.delete(key); }, 450); });
    moveLabels();
  }
  // Each frame: every label at its area's point as the camera sees it now (and out of sight when off screen or behind).
  function moveLabels() {
    if (!mD || !box) return; const c = mD.getContainer(), W = c.clientWidth, H = c.clientHeight, b = mD.getBearing(), ctr = mD.getCenter();
    labels.forEach(rec => {
      const x = rec.c, pt = mD.project([x.lng, x.lat]), ox = pt.x + (x.lx - x.x), oy = pt.y + (x.ly - x.y);
      const behind = Math.abs(F.angleDiff(bearingTo({ lat: ctr.lat, lng: ctr.lng }, x), b)) > 100 && F.metres({ lat: ctr.lat, lng: ctr.lng }, x) > 250;
      const off = behind || ox < -60 || ox > W + 60 || oy < -30 || oy > H + 30;
      rec.el.style.visibility = off ? 'hidden' : '';
      if (off) return;
      rec.el.style.transform = 'translate(' + ox.toFixed(1) + 'px,' + oy.toFixed(1) + 'px) translate(-50%,-50%)';
      // Full strength in the middle distance; fading far off, and low on the screen where the drone has passed.
      const dist = rec.d == null ? 0 : rec.d, o = Math.max(0, Math.min(1, (RANGE - dist) / 900)) * Math.max(0, Math.min(1, (H - oy) / (H * 0.2)));
      rec.el.style.setProperty('--fade', o.toFixed(2));
    });
  }
  function onMove() {
    moveLabels();
    const t = performance.now(); if (t - labelT > 170 && !away) placeLabels();
    if (t - nowT > 600) { nowT = t; nowOver(); }
  }

  // ---- A tap on an area: the flight pauses and the 2D map shows its card as usual; closing the card brings the flight back ----
  function openCard(a) {
    if (!mD || !a || a.lat == null || away) return;
    wasPlaying = playing; pause(); away = true; awaiting = true; box.classList.add('drAway'); countUse('drone-card');
    focusArea(a);
    clearTimeout(awayT); awayT = setTimeout(() => { if (away && awaiting) back(); }, 6000); // no card came: back to the flight
  }
  function back() {
    if (!away || !mD) return; clearTimeout(awayT);
    away = false; awaiting = false; box.classList.remove('drAway'); mD.resize(); placeLabels(); nowOver();
    if (wasPlaying && !userHold) start(); else showResume();
  }
  map.on('popupopen', () => { if (away) { awaiting = false; clearTimeout(awayT); } });
  map.on('popupclose', () => { if (!away || awaiting) return; setTimeout(() => { if (away && !(map._popup && map.hasLayer(map._popup)) && !document.querySelector('.areaSheet:not([hidden])')) back(); }, 90); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && mD && !away) closeDrone(); });

  window.openDrone = openDrone; window.closeDrone = closeDrone; window.droneMap = () => mD;
  window.droneState = () => ({ open: !!mD, playing, away, s, length: path ? path.length : 0, route: route && route.id, speed: SPEEDS[speedIx], still, labels: labels.size, userHold });
})();
