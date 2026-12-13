/* Street: walk Dubai's streets at eye level, with each nearby area's prices on signs (the owner's request, 28 Nov).
 * A MapLibre map over the 2D map, tilted almost flat to the ground, with OpenFreeMap's buildings raised and street names
 * along the roads. Each nearby area has a sign at its point: its yearly rent and sale price for every home type (the
 * area's medians from Ejari contracts and registered sales, not one building's price). A panel says which area you are
 * in, with its full figures. Move with the arrow keys or W A S D (Shift to run), the on-screen pad, or by clicking
 * the street ahead; drag to look around. "Google Street View" opens the real photos of the same spot in a new tab
 * (a Maps link); with the Maps Embed key (keys.js) the photo also shows in the page, following you.
 * Reads atlas.js's globals (map, viewCtl, T, safe, money, fmt, AREAS, POINTS, LABEL, OUTLINES, THIN,
 * styleFor, focusArea, countUse, visCenter, cssVar) and is wrapped in its own function.
 */
(function () {
  'use strict';
  if (typeof map === 'undefined' || typeof viewCtl === 'undefined') return;
  const NEAR_M = 2600;          // signs for areas within this distance of where you stand
  const MAX_SIGNS = 10;
  const WALK = 28, RUN = 90;    // metres a second (a brisk drive, and a fast one)
  const TURN = 75;              // degrees a second
  // MapLibre's camera sits behind and above the middle of the screen: at zoom 20.3 and a pitch of 82° it is about 70 m
  // back and 10 m up, close to a person's (or a car's) view along the street.
  const ZOOM = 20.3, PITCH = 82;
  const canGL = () => window.maplibregl && (!maplibregl.supported || maplibregl.supported());
  const metres = (a, b) => { const k = Math.cos((a.lat + b.lat) / 2 * Math.PI / 180); return Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * k); };
  const bearingTo = (a, b) => { const k = Math.cos(a.lat * Math.PI / 180); return (Math.atan2((b.lng - a.lng) * k, b.lat - a.lat) * 180 / Math.PI + 360) % 360; };
  // [lng, lat] rings, as data/outlines.json stores them.
  const inRing = (x, y, r) => { let inside = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; } return inside; };

  // In the view bar after Peaks (phones show it as one more chip): the layer bar beside the zoom buttons is full at 320 px.
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'peaksBtn stBtn'; btn.textContent = T('Street');
  btn.title = T('Walk the streets at eye level, with each area\'s prices'); btn.setAttribute('aria-pressed', 'false'); btn.hidden = true;
  (function addBtn() { const v = document.querySelector('.views'), pk = v && v.querySelector('.peaksBtn'); if (pk) pk.after(btn); else setTimeout(addBtn, 300); })();
  setInterval(() => { const h = !canGL(); if (btn.hidden !== h) { btn.hidden = h; if (window.atlasState === 'ready' && typeof renderLabels === "function") renderLabels(); } }, 1500);
  btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); mS ? closeStreet() : openStreet(); });
  // "Walk the street" in an area's card (atlas.js writes the link; it carries the area's name).
  document.addEventListener('click', e => { const l = e.target.closest && e.target.closest('[data-walk]'); if (!l) return;
    const a = AREAS.find(x => x.label === l.dataset.walk); if (!a || !canGL()) return; e.preventDefault(); openStreet(a); });

  let mS = null, box = null, signs = [], here = null, held = new Set(), raf = 0, last = 0, hereKey = '';

  // Where to start: the area asked for, else the spot the map is zoomed in on, else the busiest area near the middle.
  function startAt(a) {
    if (a && a.lat != null) return { lat: a.lat, lng: a.lng, a };
    const c = visCenter();
    if (map.getZoom() >= 14) return { lat: c.lat, lng: c.lng };
    const busy = AREAS.filter(x => x.lat != null && !x.staff && (x.n || 0) >= 300);
    const best = (busy.length ? busy : AREAS.filter(x => x.lat != null)).reduce((b, x) => !b || metres(c, x) < metres(c, b) ? x : b, null);
    return best ? { lat: best.lat, lng: best.lng, a: best } : { lat: c.lat, lng: c.lng };
  }

  // The area you stand in: its outline if loaded, else the nearest area point within 1.5 km.
  function areaAt(p) {
    const byL = new Map(AREAS.map(a => [a.label, a]));
    for (const o of (typeof OUTLINES !== 'undefined' && OUTLINES) || []) { const a = byL.get(o.label); if (!a) continue;
      if (o.rings.some(r => r.length > 2 && inRing(p.lng, p.lat, r))) return a; }
    let best = null, bd = 1500;
    for (const a of AREAS) if (a.lat != null) { const d = metres(p, a); if (d < bd) { bd = d; best = a; } }
    return best;
  }

  // An area's figures for each home type: yearly rent and sale price (medians), thin rows marked.
  // pick: the home type chosen in the Home picker, highlighted; links: home types as buttons (the "You are in" panel).
  function rows(a, max, links) {
    const pick = $('unit').value;
    return (a.by_unit || []).filter(u => u.median || u.sale).slice(0, max).map(u => {
      const thin = u.n != null && u.n < THIN, cls = (thin ? 'thin' : '') + (u.u === pick ? ' pick' : '');
      return '<tr' + (cls.trim() ? ' class="' + cls.trim() + '"' : '') + (thin ? ' title="' + safe(T('Fewer than {n} contracts: a thin figure', { n: THIN })) + '"' : '') + '><th scope="row">' +
        (links ? '<button type="button" class="stU" data-u="' + safe(u.u) + '" aria-label="' + safe(T('{home}: where they rent near you', { home: T.unit(u.u) })) + '">' + safe(T.unit(u.u)) + '</button>' : safe(T.unit(u.u))) + '</th><td>' +
        (u.median ? safe(money(u.median)) : '—') + '</td><td>' + (u.sale ? safe(money(u.sale)) : '—') + '</td></tr>'; }).join('');
  }
  const head = () => '<tr><th></th><th scope="col">' + T('Rent a year') + '</th><th scope="col">' + T('To buy') + '</th></tr>';
  const colourOf = a => { const p = POINTS.find(q => q.a.label === a.label); return p && LABEL.colorOf ? cssVar(LABEL.colorOf(p.v)) : ''; };

  function board(a) {
    const el = document.createElement('button'); el.type = 'button'; el.className = 'stSign';
    const c = colourOf(a); if (c) el.style.setProperty('--c', c);
    el.innerHTML = '<span class="stBoard"><b>' + safe(T.place(a.label)) + '</b><table>' + head() + rows(a, 5) + '</table></span>';
    el.setAttribute('aria-label', T('{area}: go there', { area: T.place(a.label) }));
    el.addEventListener('click', ev => { ev.stopPropagation(); goTo(a); });
    return el;
  }
  const nearAreas = p => AREAS.filter(a => a.lat != null && (a.by_unit || []).some(u => u.median || u.sale)).map(a => ({ a, d: metres(p, a) }))
    .filter(x => x.d < NEAR_M).sort((x, y) => x.d - y.d).slice(0, MAX_SIGNS).map(x => x.a);
  function sign(a) {
    const el = board(a);
    const mk = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([a.lng, a.lat]).addTo(mS);
    return { a, el, mk };
  }

  // Signs for the areas near you (re-chosen when you have moved), sized by distance and hidden behind you.
  let signAt = null;
  function placeSigns() {
    if (!mS) return; const c = mS.getCenter(), p = { lat: c.lat, lng: c.lng };
    if (!signAt || metres(signAt, p) > 400) {
      signAt = p;
      const want = nearAreas(p);
      const keep = new Set(want.map(a => a.label));
      signs = signs.filter(s => { if (keep.has(s.a.label)) return true; s.mk.remove(); return false; });
      for (const a of want) if (!signs.some(s => s.a.label === a.label)) signs.push(sign(a));
    }
    const b = mS.getBearing(), kept = [];
    signs.map(s => ({ s, d: metres(p, s.a) })).sort((x, y) => x.d - y.d).forEach(({ s, d }) => {
      const off = Math.abs(((bearingTo(p, s.a) - b) + 540) % 360 - 180), behind = d > 40 && off > 75;
      s.el.style.setProperty('--k', Math.max(0.5, Math.min(1, 1.15 - d / 3000)).toFixed(2));
      s.el.classList.toggle('stOff', behind);
      if (behind) return;
      const r = s.el.querySelector('.stBoard').getBoundingClientRect(), V = mS.getContainer().getBoundingClientRect();
      if (r.right < V.left || r.left > V.right || r.bottom < V.top || r.top > V.bottom) { s.el.classList.add('stOff'); return; }
      const hit = kept.some(k => r.left < k.right && r.right > k.left && r.top < k.bottom && r.bottom > k.top);
      s.el.classList.toggle('stOff', hit); if (!hit) kept.push(r);
    });
  }

  // The panel: the area you are in, with every home type, and the Google Street View link for this spot.
  function updateHere() {
    if (!mS || !box) return; miniMe(); const c = mS.getCenter(), a = areaAt({ lat: c.lat, lng: c.lng });
    const g = box.querySelector('.stGoogle');
    g.href = 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=' + c.lat.toFixed(6) + ',' + c.lng.toFixed(6) + '&heading=' + Math.round((mS.getBearing() + 360) % 360);
    photo();
    const key = a ? a.label : ''; if (key === hereKey) return; hereKey = key; here = a;
    const el = box.querySelector('.stHere');
    if (!a) { el.innerHTML = '<b>' + T('Between areas') + '</b><small>' + T('No figures for this spot.') + '</small>'; return; }
    const r = rows(a, 8, true);
    el.innerHTML = '<small class="stIn">' + T('You are in') + '</small><b>' + safe(T.place(a.label)) + '</b>' +
      (r ? '<details class="stMore" open><summary>' + T('Prices here') + '</summary><table>' + head() + r + '</table>' +
        '<small class="muted stHint">' + T('Tap a home type to see where it rents nearby and go there.') + '</small>' +
        '<small class="muted">' + T('Medians for the whole area, from Ejari contracts and registered sales: not one building\'s price.') + '</small></details>'
        : '<small>' + T('No figures for this area yet.') + '</small>') +
      '<button type="button" class="btn stCard">' + T('Open its card') + '</button>';
    el.querySelector('.stCard').addEventListener('click', () => { closeStreet(); focusArea(a); });
    el.querySelectorAll('.stU').forEach(b => b.addEventListener('click', () => pickUnit(b.dataset.u)));
    if (matchMedia('(max-width:600px)').matches) { const d = el.querySelector('details'); if (d) d.open = false; }
  }

  // The mini-map (1 Dec): every area as a dot in its price colour on Dubai's box, you as an arrow facing your way; a
  // dot takes you there. Keyboard users have the same jumps in the "You are in" list.
  // The box fits the areas (with a margin), stretched to the mini-map's shape so distances stay true.
  let MB = null;
  function fitBox() {
    const pts = AREAS.filter(a => a.lat != null && a.lat > 24.6 && a.lat < 25.5 && a.lng > 54.8 && a.lng < 55.8);
    if (!pts.length) return { s: 24.78, n: 25.36, w: 54.98, e: 55.62 };
    let s0 = Math.min(...pts.map(a => a.lat)), n0 = Math.max(...pts.map(a => a.lat)), w0 = Math.min(...pts.map(a => a.lng)), e0 = Math.max(...pts.map(a => a.lng));
    const k = Math.cos((s0 + n0) / 2 * Math.PI / 180), padY = (n0 - s0) * 0.06 + 0.005, padX = (e0 - w0) * 0.06 + 0.005;
    s0 -= padY; n0 += padY; w0 -= padX; e0 += padX;
    const wantRatio = 170 / 130, ratio = (e0 - w0) * k / (n0 - s0); // width over height, in metres
    if (ratio < wantRatio) { const add = ((n0 - s0) * wantRatio / k - (e0 - w0)) / 2; w0 -= add; e0 += add; }
    else { const add = ((e0 - w0) * k / wantRatio - (n0 - s0)) / 2; s0 -= add; n0 += add; }
    return { s: s0, n: n0, w: w0, e: e0 };
  }
  const mx = lng => (lng - MB.w) / (MB.e - MB.w) * 170, my = lat => (MB.n - lat) / (MB.n - MB.s) * 130;
  function miniMap() {
    const svg = box && box.querySelector('.stMini'); if (!svg) return;
    MB = fitBox();
    const inBox = a => a.lat != null && a.lat > MB.s && a.lat < MB.n && a.lng > MB.w && a.lng < MB.e;
    svg.innerHTML = '<rect width="170" height="130" rx="8" class="mmBg"/>' + AREAS.filter(inBox).map(a => {
      const x = mx(a.lng).toFixed(1), y = my(a.lat).toFixed(1), c = colourOf(a) || '#8A7F72';
      return '<g class="mmA" data-go="' + safe(a.label) + '"><title>' + safe(T.place(a.label)) + '</title><circle cx="' + x + '" cy="' + y + '" r="6" class="mmHit"/>' +
        '<circle cx="' + x + '" cy="' + y + '" r="2.6" fill="' + safe(c) + '" class="mmDot"/></g>'; }).join('') +
      '<g class="mmMe"><circle r="4.5"/><path d="M0,-10 L4,-3 L-4,-3 Z"/></g>';
    svg.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (!g) return; const a = AREAS.find(x => x.label === g.dataset.go); if (a) { countUse('street-minimap'); goTo(a); } });
  }
  function miniMe() {
    const me = box && box.querySelector('.mmMe'); if (!me || !mS || !MB) return;
    const p = gOn && gPano ? gPos() : (c => ({ lat: c.lat, lng: c.lng, b: mS.getBearing() }))(mS.getCenter());
    me.setAttribute('transform', 'translate(' + Math.max(0, Math.min(170, mx(p.lng))).toFixed(1) + ',' + Math.max(0, Math.min(130, my(p.lat))).toFixed(1) + ') rotate(' + Math.round(p.b || 0) + ')');
  }

  // A home type tapped in the panel: the Home picker follows (one control per job), the signs highlight it, and a list
  // shows the nearby areas where it rents (nearest first, within 8 km, the cheapest marked); tapping one goes there.
  function pickUnit(u) {
    if (window.setMapHome) window.setMapHome(u);
    refreshBoards(); hereKey = ''; updateHere(); countUse('street-home', u);
    const p = here0(), list = AREAS.filter(a => a.lat != null && !a.staff).map(a => ({ a, u: (a.by_unit || []).find(x => x.u === u), d: metres(p, a) }))
      .filter(x => x.u && x.u.median && x.d < 8000).sort((x, y) => x.d - y.d).slice(0, 8);
    const cheap = list.filter(x => !(x.u.n != null && x.u.n < THIN)).reduce((b, x) => !b || x.u.median < b.u.median ? x : b, null);
    const el = box.querySelector('.stHere'); let go = el.querySelector('.stGo'); if (go) go.remove();
    go = document.createElement('div'); go.className = 'stGo';
    go.innerHTML = '<div class="stGoHead"><b>' + safe(T('Where {home} rent near you', { home: T.unit(u).toLowerCase() })) + '</b><button type="button" class="stGoX" aria-label="' + T('Close') + '">×</button></div>' +
      (list.length ? '<ol>' + list.map(x => '<li><button type="button" data-go="' + safe(x.a.label) + '"><span class="stGoName">' + safe(T.place(x.a.label)) +
        (cheap && x === cheap ? ' <i class="stCheap">' + T('cheapest nearby') + '</i>' : '') + '</span><span class="stGoFig">' + safe(money(x.u.median)) + ' ' + T('a year') +
        (x.u.sale ? ' · ' + safe(money(x.u.sale)) + ' ' + T('to buy') : '') + ' · ' + (x.d < 60 ? T('you are here') : x.d < 950 ? T('{m} m', { m: Math.round(x.d / 50) * 50 }) : T('{km} km', { km: (x.d / 1000).toFixed(1) })) + '</span></button></li>').join('') + '</ol>'
        : '<small>' + T('No area within 8 km has this home type.') + '</small>');
    el.append(go);
    go.querySelector('.stGoX').addEventListener('click', () => go.remove());
    go.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { const a = AREAS.find(x => x.label === b.dataset.go); go.remove(); if (a) goTo(a); }));
    const d = el.querySelector('details'); if (d && matchMedia('(max-width:600px)').matches) d.open = false;
  }
  const here0 = () => { if (gOn && gPano) { const q = gPos(); return { lat: q.lat, lng: q.lng }; } const c = mS.getCenter(); return { lat: c.lat, lng: c.lng }; };
  function refreshBoards() { for (const x of signs.concat(gSigns)) { const t = x.el.querySelector('table'); if (t) t.innerHTML = head() + rows(x.a, 5); } }
  // Go to an area: Google moves its panorama there (the same panorama, so no new load is counted), facing the same way;
  // the drawn street glides there.
  async function goTo(a) {
    if (!a || a.lat == null || !mS) return;
    countUse('street-go');
    if (gOn && gPano) {
      note(T('Taking you to {area}…', { area: T.place(a.label) }));
      const svc = new google.maps.StreetViewService(); let data = null;
      for (const radius of [150, 600]) { try { data = (await svc.getPanorama({ location: { lat: a.lat, lng: a.lng }, radius, source: google.maps.StreetViewSource.OUTDOOR })).data; break; } catch (_) { /* wider */ } }
      if (!gOn || !gPano) return;
      if (!data) { note(T('Google has no Street View near {area}; staying here.', { area: T.place(a.label) })); return; }
      note(''); gPano.setPano(data.location.pano); return;
    }
    const c = mS.getCenter(), d = metres({ lat: c.lat, lng: c.lng }, a);
    mS.easeTo({ center: [a.lng, a.lat], duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : Math.min(4000, 800 + d / 4) });
  }
  if ($('home')) $('home').addEventListener('change', () => { if (box) { refreshBoards(); hereKey = ''; updateHere(); } });

  // Google's photo of the spot and the way you face (when the Maps Embed key is set): reloaded after a move of 60 m or
  // a turn of 45 degrees, only while its box is open.
  let shot = null;
  // The photo comes from Google (the Embed API, free) or, when Google can't show this street (no key, the key refused,
  // its script failed, or no panorama near), from Mapillary: photos people took and share (CC BY-SA 4.0), free with a
  // client token (8 Dec).
  const mlyKey = () => { const k = window.MAPILLARY_TOKEN || ''; return /^__|^$/.test(k) ? '' : k; };
  const useMly = () => !!mlyKey() && (!svKey() || gRefused || gFailed || gNone);
  function photo() {
    const d = box && box.querySelector('.stPhoto'); if (!d || !mS || gOn) return;
    const mly = useMly(), sum = d.querySelector('summary');
    sum.textContent = mly ? T('The real street (Mapillary)') : T('The real street (Google Street View)');
    if (!d.open) return;
    const c = mS.getCenter(), b = (mS.getBearing() + 360) % 360;
    if (shot && shot.mly === mly && metres(shot, c) < 60 && Math.abs(((b - shot.b) + 540) % 360 - 180) < 45) return;
    shot = { lat: c.lat, lng: c.lng, b, mly };
    const host = d.querySelector('.stPhotoBox');
    if (mly) mlyPhoto(host, c, b); else host.replaceChildren(svFrame(c.lat, c.lng, b));
  }
  // Mapillary's photo nearest the spot (within about 150 m), facing your way where it can.
  let mlyTok = 0;
  async function mlyPhoto(host, c, b) {
    const t = ++mlyTok, d = 0.0015, k = Math.cos(c.lat * Math.PI / 180);
    host.innerHTML = '<p class="muted">' + T('Looking for a street photo…') + '</p>';
    try {
      const u = 'https://graph.mapillary.com/images?access_token=' + encodeURIComponent(mlyKey()) + '&fields=id,thumb_1024_url,captured_at,compass_angle,computed_geometry,creator&limit=50&bbox=' +
        [c.lng - d / k, c.lat - d, c.lng + d / k, c.lat + d].map(v => v.toFixed(6)).join(',');
      const r = await fetch(u); if (!r.ok) throw new Error('Mapillary ' + r.status);
      const list = ((await r.json()).data || []).filter(x => x.thumb_1024_url && x.computed_geometry);
      if (t !== mlyTok || !box) return;
      const score = x => { const [lng, lat] = x.computed_geometry.coordinates, off = x.compass_angle == null ? 90 : Math.abs(((x.compass_angle - b) + 540) % 360 - 180);
        return metres({ lat, lng }, c) + off * 0.8; };
      const best = list.sort((x, y) => score(x) - score(y))[0];
      if (!best) { host.innerHTML = '<p class="muted">' + T('No street photo within about 150 m of here.') + '</p>'; return; }
      const when = best.captured_at ? new Date(best.captured_at).toLocaleDateString(T.lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-GB', { month: 'short', year: 'numeric' }) : '';
      host.innerHTML = '<a class="mlyPhoto" href="https://www.mapillary.com/app/?pKey=' + encodeURIComponent(best.id) + '" target="_blank" rel="noopener">' +
        '<img src="' + safe(best.thumb_1024_url) + '" alt="' + safe(T('Street photo near here')) + '" loading="lazy"></a>' +
        '<small>' + safe(T('Photo: {who}, {when}. © Mapillary contributors, CC BY-SA 4.0.', { who: (best.creator && best.creator.username) || T('a Mapillary contributor'), when })) + '</small>';
      countUse('street-mapillary');
    } catch (_) { if (t === mlyTok && box) host.innerHTML = '<p class="muted">' + T('Mapillary didn\'t answer; try again in a moment.') + '</p>'; }
  }
  // When Google can't show the street, the photo box opens with Mapillary's photo of the spot.
  function fallbackPhoto() { const d = box && box.querySelector('.stPhoto'); if (!d || !useMly()) return; if (!matchMedia('(max-width:600px)').matches) d.open = true; shot = null; photo(); }

  // Moving: forward or back along the way you face, turning on the spot; kept inside Dubai.
  function step(t) {
    raf = 0; if (!mS || !['f', 'b', 'l', 'r'].some(k => held.has(k))) { last = 0; return; } // Shift alone doesn't move
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 1 / 60; last = t;
    const run = held.has('run'), fwd = (held.has('f') ? 1 : 0) - (held.has('b') ? 1 : 0), turn = (held.has('r') ? 1 : 0) - (held.has('l') ? 1 : 0);
    let b = mS.getBearing() + turn * TURN * dt; const c = mS.getCenter();
    if (fwd) { const d = fwd * (run ? RUN : WALK) * dt, r = b * Math.PI / 180;
      c.lat = Math.max(24.6, Math.min(25.45, c.lat + Math.cos(r) * d / 111320));
      c.lng = Math.max(54.85, Math.min(55.65, c.lng + Math.sin(r) * d / (111320 * Math.cos(c.lat * Math.PI / 180)))); }
    mS.jumpTo({ center: c, bearing: b });
    raf = requestAnimationFrame(step);
  }
  const go = k => { held.add(k); if (!raf) raf = requestAnimationFrame(step); };
  const stop = k => held.delete(k);
  const KEYS = { ArrowUp: 'f', w: 'f', W: 'f', ArrowDown: 'b', s: 'b', S: 'b', ArrowLeft: 'l', a: 'l', A: 'l', ArrowRight: 'r', d: 'r', D: 'r' };
  const typing = e => /^(INPUT|SELECT|TEXTAREA)$/.test((e.target && e.target.tagName) || '');
  // Arabic pages mirror the screen, not the street: left still turns left.
  function onKey(e) {
    if (!mS || typing(e)) return;
    if (e.key === 'Escape') { closeStreet(); return; }
    if (gOn) return; // Google's panorama has its own keys
    if (e.key === 'Shift') { e.type === 'keydown' ? held.add('run') : held.delete('run'); return; }
    const k = KEYS[e.key]; if (!k) return;
    if (e.type === 'keydown' && (e.ctrlKey || e.metaKey || e.altKey)) return; // the browser's shortcuts (Cmd+S, Ctrl+D…)
    e.preventDefault();
    if (e.type === 'keydown') { if (e.shiftKey) held.add('run'); go(k); } else stop(k);
  }
  addEventListener('keydown', onKey); addEventListener('keyup', onKey);
  addEventListener('blur', () => held.clear());

  // Drag (mouse or one finger) to look around, like a street photo: sideways turns, up and down tilts.
  function lookDrag(cv) {
    let sx = 0, sy = 0, b0 = 0, p0 = 0, on = false, id = null;
    cv.addEventListener('pointerdown', e => { if (e.button > 0 || !e.isPrimary) return; on = true; id = e.pointerId; try { cv.setPointerCapture(e.pointerId); } catch (_) { /* old browser */ } sx = e.clientX; sy = e.clientY; b0 = mS.getBearing(); p0 = mS.getPitch(); });
    cv.addEventListener('pointermove', e => { if (!on || e.pointerId !== id) return; if (e.pointerType === 'mouse' && !e.buttons) { on = false; return; }
      mS.jumpTo({ bearing: b0 - (e.clientX - sx) * 0.25, pitch: Math.max(50, Math.min(85, p0 - (e.clientY - sy) * 0.15)) }); });
    const end = e => { if (e.pointerId === id) on = false; };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  }

  function openStreet(a) {
    if (!canGL()) return;
    if (mS) closeStreet();
    if (window.close3d) close3d(); if (window.closePeaks) closePeaks(); if (window.closeDrone) closeDrone();
    const s = startAt(a);
    box = document.createElement('div'); box.className = 'map3d street';
    box.innerHTML = '<div class="m3" id="mS"></div><button type="button" class="btn primary m3x">' + T('Back to the map') + '</button>' +
      '<section class="stHere" aria-live="polite"></section>' +
      '<svg class="stMini" viewBox="0 0 170 130" role="img" aria-label="' + T('Mini-map: where you are; tap an area to go there') + '"></svg>' +
      (svKey() || mlyKey() ? '<details class="stPhoto"' + (matchMedia('(max-width:600px)').matches ? '' : ' open') + '><summary>' + T('The real street (Google Street View)') + '</summary><div class="stPhotoBox"></div></details>' : '') +
      '<div class="stPad" role="group" aria-label="' + T('Move') + '">' +
        '<button type="button" data-k="f" aria-label="' + T('Go forward') + '">▲</button>' +
        '<button type="button" data-k="l" aria-label="' + T('Turn left') + '">↶</button>' +
        '<button type="button" data-k="b" aria-label="' + T('Go back') + '">▼</button>' +
        '<button type="button" data-k="r" aria-label="' + T('Turn right') + '">↷</button></div>' +
      '<p class="m3n stHow"><span class="stNote" role="status"></span><span class="stTip">' + T('Arrow keys or W A S D to move, Shift to go faster; drag to look around; click the street to go there.') + '</span>' +
        '<span class="stTipG">' + T('Walk with Google\'s arrows or click the street; drag to look around.') + '</span>' +
        (svKey() ? ' <button type="button" class="stMode"></button>' : '') +
        ' <a class="stGoogle" target="_blank" rel="noopener" href="#">' + T('See the real street on Google Street View') + '</a></p>';
    document.querySelector('.mapWrap').append(box);
    mS = new maplibregl.Map({ container: 'mS', style: styleFor(), center: [s.lng, s.lat], zoom: 16.5, pitch: 0, bearing: 0, maxPitch: 85,
      minZoom: 17, maxZoom: 22, dragPan: false, dragRotate: false, keyboard: false, attributionControl: { compact: true } });
    btn.setAttribute('aria-pressed', 'true'); countUse('street');
    gNone = false; gWant = !!svKey() && !gRefused; modeLabel(); if (!gWant) setTimeout(fallbackPhoto, 0);
    if (gRefused) note(T('Google refused the key earlier; showing the drawn street.') + (gErr ? ' (' + gErr + ')' : ''));
    const mb = box.querySelector('.stMode'); if (mb) mb.addEventListener('click', () => { if (gRefused) { location.reload(); return; } if (gOn) dropGoogle(''); else { const c = mS.getCenter(); gWant = true; startGoogle({ lat: c.lat, lng: c.lng }); } });
    if (gWant) startGoogle(s);
    box.querySelector('.m3x').addEventListener('click', closeStreet);
    box.querySelectorAll('.stPad button').forEach(b => {
      const k = b.dataset.k;
      b.addEventListener('pointerdown', e => { e.preventDefault(); go(k); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => b.addEventListener(t, () => stop(k)));
      b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b._kbd = true; go(k); } });
      b.addEventListener('keyup', e => { if (e.key === 'Enter' || e.key === ' ') stop(k); });
      b.addEventListener('click', e => { if (e.detail !== 0) return; if (b._kbd) { b._kbd = false; return; } go(k); setTimeout(() => stop(k), 350); }); // a screen reader's "click"
    });
    lookDrag(mS.getCanvasContainer()); miniMap();
    const ph = box.querySelector('.stPhoto'); if (ph) ph.addEventListener('toggle', () => { shot = null; photo(); if (ph.open) countUse('street-photo'); });
    const pw = parseFloat(getComputedStyle(document.querySelector('.mapWrap')).getPropertyValue('--paneW')) || 0;
    if (pw && matchMedia('(min-width:1100px)').matches) mS.setPadding(document.documentElement.dir === 'rtl' ? { right: pw } : { left: pw });
    mS.on('load', () => {
      const st = mS.getStyle(), src = Object.keys(st.sources).find(k => st.sources[k].type === 'vector'), dark = document.documentElement.dataset.theme === 'dark';
      // At eye level, symbols repeated along roads multiply (tiles stop at zoom 14 and are stretched six levels): one-way
      // arrows go (they overflow MapLibre's symbol buffers), road numbers are spaced out to one every 600 px or so.
      for (const l of st.layers || []) if (l.type === 'symbol') {
        if (/one_way/.test(l.id)) mS.setLayoutProperty(l.id, 'visibility', 'none');
        else if (l['source-layer'] === 'transportation_name' && /shield/.test(l.id)) mS.setLayoutProperty(l.id, 'symbol-spacing', 600); }
      // Each nearby area's ground in its price colour, as on the map, under the buildings.
      const byL = new Map(POINTS.map(p => [p.a.label, p]));
      const feats = ((typeof OUTLINES !== 'undefined' && OUTLINES) || []).filter(o => byL.has(o.label) && LABEL.colorOf)
        .map(o => ({ type: 'Feature', properties: { c: cssVar(LABEL.colorOf(byL.get(o.label).v)) }, geometry: { type: 'Polygon', coordinates: o.rings } }));
      const firstSym = (st.layers || []).find(l => l.type === 'symbol'), under = firstSym && firstSym.id;
      if (feats.length) {
        mS.addSource('stAreas', { type: 'geojson', data: { type: 'FeatureCollection', features: feats } });
        mS.addLayer({ id: 'stAreaFill', type: 'fill', source: 'stAreas', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.22 } },
          ((st.layers || []).find(l => l['source-layer'] === 'transportation') || {}).id || under);
        mS.addLayer({ id: 'stAreaLine', type: 'line', source: 'stAreas', paint: { 'line-color': ['get', 'c'], 'line-width': 3, 'line-opacity': 0.8 } }, under);
      }
      // Buildings raised (the tiers of tall towers only: their full-footprint outline is marked hide_3d), lighter the taller.
      if (src) mS.addLayer({ id: 'stBld', type: 'fill-extrusion', source: src, 'source-layer': 'building', minzoom: 14, filter: ['!=', ['get', 'hide_3d'], true],
        paint: { 'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, dark ? '#4F463D' : '#CFC3AF', 60, dark ? '#6B6158' : '#E3D9C8', 250, dark ? '#8A7F72' : '#F3ECDF'],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.92 } }, under);
      loaded = true; dropIn();
    });
    // Drop onto the nearest street, facing along it, then tilt up to eye level (with Google on, its panorama sets the spot).
    function dropIn() {
      if (!mS || !loaded) return;
      if (gWant) { mS.jumpTo({ zoom: ZOOM, pitch: PITCH }); return; }
      const st = mS.getStyle(), c0 = mS.getCenter(), s = { lat: c0.lat, lng: c0.lng };
      let at = { lat: s.lat, lng: s.lng }, face = mS.getBearing();
      try {
        const roads = mS.queryRenderedFeatures({ layers: (st.layers || []).filter(l => l['source-layer'] === 'transportation' && l.type === 'line').map(l => l.id) })
          .filter(f => !/rail|path|track|ferry|aeroway/.test((f.properties && f.properties.class) || ''));
        let bd = 500;
        for (const f of roads) { const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
          for (const ln of lines) for (let i = 0; i < ln.length - 1; i++) {
            const A = { lng: ln[i][0], lat: ln[i][1] }, B = { lng: ln[i + 1][0], lat: ln[i + 1][1] }, k = Math.cos(s.lat * Math.PI / 180);
            const ax = A.lng * k, bx = B.lng * k, px = s.lng * k, dx = bx - ax, dy = B.lat - A.lat, L2 = dx * dx + dy * dy;
            const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (s.lat - A.lat) * dy) / L2)) : 0, P = { lat: A.lat + t * dy, lng: A.lng + t * (B.lng - A.lng) }, d = metres(s, P);
            if (d < bd) { bd = d; at = P; face = bearingTo(A, B); } } }
      } catch (_) { /* no roads drawn yet: start on the point */ }
      mS.easeTo({ center: [at.lng, at.lat], zoom: ZOOM, pitch: PITCH, bearing: face, duration: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 1600 });
      signAt = null; placeSigns(); updateHere();
    }
    dropNow = dropIn;
    let q = false;
    mS.on('move', () => { if (!q) { q = true; requestAnimationFrame(() => { q = false; placeSigns(); miniMe(); }); } });
    mS.on('moveend', updateHere);
    // Click the street ahead to go there (up to 500 m), like stepping along in a street photo.
    mS.on('click', e => { const c = mS.getCenter(), d = metres({ lat: c.lat, lng: c.lng }, e.lngLat); if (d > 500 || d < 3) return;
      mS.easeTo({ center: e.lngLat, duration: Math.min(1800, 300 + d * 3) }); });
  }
  function closeStreet() {
    if (!mS) return; const c = gOn ? (p => ({ lat: p.lat, lng: p.lng }))(gPos()) : mS.getCenter();
    gOn = false; gPano = null; gSigns = []; gWant = false; loaded = false; dropNow = null; gLayer = gSignBox = null; gTok++;
    held.clear(); if (raf) cancelAnimationFrame(raf); raf = 0; last = 0;
    try { mS.remove(); } catch (_) { /* already gone */ }
    mS = null; signs = []; signAt = null; shot = null; hereKey = ''; here = null; if (box) box.remove(); box = null;
    btn.setAttribute('aria-pressed', 'false');
    map.setView([c.lat, c.lng], 16, { animate: false });
  }
  // ---- Google Street View as the main view (Maps JavaScript API, the owner's choice on 29 Nov) ----
  // Google's panorama fills the screen; you walk with its own arrows. Its position and the way you face drive the price
  // signs (drawn over the photo in the right direction, smaller with distance) and the "You are in" panel. The drawn
  // street stays underneath, kept at the same spot, and takes over when Google can't: no key, the key doesn't allow
  // the Maps JavaScript API (gm_authFailure), the script doesn't load, or no panorama within 600 m. Google counts one
  // panorama load each time it starts (5,000 a month free, 29 Nov); walking inside it is free.
  // gTok: each start of Google gets a number; a start overtaken by a newer one, a close or a switch gives up after its
  // awaits (two panoramas could otherwise open and both be counted). gRefused: Google reports a refused key once per
  // page load, so after that only a reload can try again.
  let gTok = 0, gRefused = false, gReady = null;
  let gOn = false, gPano = null, gLayer = null, gSignBox = null, gFailed = false, gNone = false, gSigns = [], gLoad = null, gWant = false, loaded = false, dropNow = null, gAt = null, gQ = false;
  function modeLabel() { const b = box && box.querySelector('.stMode'); if (!b) return; b.hidden = false; b.disabled = !gOn && gWant && !gRefused && !gFailed;
    b.textContent = gOn ? T('Drawn street') : gRefused ? T('Reload to try Google again') : gFailed ? T('Try Google again') : T('Google Street View'); }
  // Google writes its reason to the console ("Google Maps JavaScript API error: RefererNotAllowedMapError"); kept so the
  // note can name it (the owner can then fix the key: see docs/API_KEYS.md).
  let gErr = '';
  (function () { const ce = console.error, cw = console.warn, grab = a => { const m = /Google Maps JavaScript API (?:error|warning): (\w+)/.exec(a.map(String).join(' ')); if (m) gErr = m[1]; };
    console.error = function (...a) { grab(a); return ce.apply(this, a); }; console.warn = function (...a) { grab(a); return cw.apply(this, a); }; })();
  function note(msg) { const n = box && box.querySelector('.stNote'); if (n) n.textContent = msg ? msg + ' ' : ''; }
  // Google's script is added once per page: a slow one keeps loading after we stop waiting (15 s), and the next try
  // waits for that same script instead of adding a second.
  function loadGoogle() {
    if (window.google && google.maps && google.maps.StreetViewPanorama) return Promise.resolve();
    if (!gReady) gReady = new Promise((res, rej) => {
      window.__atlasGmReady = () => res();
      const sc = document.createElement('script'); sc.async = true;
      sc.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(svKey()) + '&v=weekly&loading=async&callback=__atlasGmReady&language=' + (T.lang === 'ar' ? 'ar' : 'en') + '&region=AE';
      sc.onerror = () => { gReady = null; sc.remove(); rej(new Error('script')); }; document.head.append(sc);
    });
    return Promise.race([gReady, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 15000))]);
  }
  // Google calls this when the key doesn't allow the Maps JavaScript API (or this address).
  window.gm_authFailure = () => { gFailed = true; gRefused = true; countUse('street-google-refused', gErr || 'auth');
    setTimeout(() => dropGoogle(T('Google refused the key; showing the drawn street.') + (gErr ? ' (' + gErr + ')' : '')), 60); };
  async function startGoogle(s) {
    if (!svKey() || gOn || gRefused) return;
    const t = ++gTok, stale = () => t !== gTok || !box || !gWant || gOn || gRefused;
    gFailed = false; gNone = false;
    note(T('Loading Google Street View…')); modeLabel();
    try { await loadGoogle(); if (google.maps.importLibrary) await google.maps.importLibrary('streetView'); }
    catch (_) { if (t !== gTok) return; gWant = false; gFailed = true; note(T('Google Street View didn\'t load; showing the drawn street.')); if (dropNow) dropNow(); modeLabel(); fallbackPhoto(); return; }
    if (stale()) return;
    let data = null;
    const svc = new google.maps.StreetViewService();
    for (const radius of [150, 600]) { try { data = (await svc.getPanorama({ location: { lat: s.lat, lng: s.lng }, radius, source: google.maps.StreetViewSource.OUTDOOR })).data; break; } catch (_) { /* wider */ } }
    if (stale()) return;
    if (!data) { gWant = false; gNone = true; note(T('Google has no Street View near here; showing the drawn street.')); if (dropNow) dropNow(); modeLabel(); fallbackPhoto(); return; }
    gLayer = document.createElement('div'); gLayer.className = 'gsv';
    gSignBox = document.createElement('div'); gSignBox.className = 'gsvSigns';
    box.querySelector('.m3').after(gLayer, gSignBox);
    const heading = (data.links && data.links[0] && data.links[0].heading) || 0;
    gPano = new google.maps.StreetViewPanorama(gLayer, { pano: data.location.pano, pov: { heading, pitch: 0 }, zoom: 1, addressControl: false, fullscreenControl: false,
      motionTracking: false, motionTrackingControl: false, enableCloseButton: false, showRoadLabels: true, zoomControl: !matchMedia('(max-width:600px)').matches,
      // Its controls bottom right (our "You are in" panel is top right); its logo and terms bottom left stay clear of our note.
      zoomControlOptions: { position: google.maps.ControlPosition.RIGHT_BOTTOM }, panControlOptions: { position: google.maps.ControlPosition.RIGHT_BOTTOM } });
    gOn = true; gAt = null; box.classList.add('google'); note(''); modeLabel(); countUse('street-google');
    gPano.addListener('position_changed', gMoved); gPano.addListener('pov_changed', gSoon); gPano.addListener('zoom_changed', gSoon);
    gMoved();
  }
  function dropGoogle(msg) {
    if (!box) return; gTok++;
    const was = gOn, p = gOn && gPano ? gPos() : null;
    gOn = false; gWant = false; gPano = null; gSigns = []; gAt = null;
    if (gLayer) gLayer.remove(); if (gSignBox) gSignBox.remove(); gLayer = gSignBox = null;
    box.classList.remove('google'); note(msg); modeLabel(); if (gRefused || gFailed) setTimeout(fallbackPhoto, 0);
    if (was && p && mS) { mS.jumpTo({ center: [p.lng, p.lat], bearing: p.b, zoom: ZOOM, pitch: PITCH }); signAt = null; placeSigns(); updateHere(); }
    else if (dropNow) dropNow();
  }
  function gPos() { const q = gPano.getPosition(), v = gPano.getPov(); return { lat: q.lat(), lng: q.lng(), b: v.heading || 0, pitch: v.pitch || 0, zoom: gPano.getZoom() || 1 }; }
  function gMoved() {
    if (!gOn || !gPano || !gPano.getPosition()) return; const p = gPos();
    if (mS) mS.jumpTo({ center: [p.lng, p.lat], bearing: p.b });
    if (!gAt || metres(gAt, p) > 250) { gAt = p; const want = nearAreas(p), keep = new Set(want.map(a => a.label));
      gSigns = gSigns.filter(x => { if (keep.has(x.a.label)) return true; x.el.remove(); return false; });
      for (const a of want) if (!gSigns.some(x => x.a.label === a.label)) { const el = board(a); gSignBox.append(el); gSigns.push({ a, el }); } }
    gDraw(); updateHere();
  }
  function gSoon() { if (!gQ) { gQ = true; requestAnimationFrame(() => { gQ = false; if (gOn && gPano) { const p = gPos(); if (mS) mS.jumpTo({ bearing: p.b }); gDraw(); } }); } }
  // Each sign at its area's direction: Google's view is a rectilinear camera, about 180/2^zoom degrees wide; the board
  // sits a little above the horizon, higher the nearer it is.
  function gDraw() {
    if (!gOn || !gSignBox) return; miniMe(); const p = gPos(), W = gSignBox.clientWidth, H = gSignBox.clientHeight; if (!W || !H) return;
    const rad = Math.PI / 180, hf = Math.max(10, Math.min(150, 180 / Math.pow(2, p.zoom))) * rad, th = Math.tan(hf / 2), tv = th * H / W, kept = [];
    gSigns.map(x => ({ x, d: Math.max(30, metres(p, x.a)) })).sort((u, v) => u.d - v.d).forEach(({ x, d }) => {
      const rel = (((bearingTo(p, x.a) - p.b) + 540) % 360 - 180) * rad;
      if (Math.abs(rel) > hf / 2 + 0.15) { x.el.classList.add('stOff'); return; }
      const e = Math.atan(8 / d) - p.pitch * rad, X = W / 2 + W / 2 * Math.tan(rel) / th, Y = H / 2 - H / 2 * Math.tan(e) / tv;
      x.el.style.left = X.toFixed(1) + 'px'; x.el.style.top = Y.toFixed(1) + 'px';
      x.el.style.setProperty('--k', Math.max(0.5, Math.min(1, 1.15 - d / 3000)).toFixed(2));
      x.el.classList.remove('stOff');
      const r = x.el.querySelector('.stBoard').getBoundingClientRect(), V = gSignBox.getBoundingClientRect();
      if (r.right < V.left || r.left > V.right || r.bottom < V.top || r.top > V.bottom) { x.el.classList.add('stOff'); return; }
      const hit = kept.some(k => r.left < k.right && r.right > k.left && r.top < k.bottom && r.bottom > k.top);
      x.el.classList.toggle('stOff', hit); if (!hit) kept.push(r);
    });
  }
  addEventListener('resize', () => { if (gOn) gDraw(); });
  window.streetGoogle = () => gOn;

  window.openStreet = openStreet; window.closeStreet = closeStreet; window.streetMap = () => mS; window.streetHere = () => here;
})();
