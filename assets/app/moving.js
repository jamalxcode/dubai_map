/* Moving: the Metro, Tram, boats and buses where RTA's timetable puts them now (the owner's request, 8 Dec). Not live
 * positions: RTA publishes no open live feed, so each vehicle is placed by its trip's timetable (collector/timetable.py,
 * data/timetable.json and data/timetable_<weekday>.json, built weekly from the GTFS feed) and every card says so, with
 * the timetable's own dates. Trains, trams and boats show at any zoom; buses from street zoom (13) or with the Bus layer
 * on, and only those in view. Vehicles move in straight lines between stops, every 2 seconds, Dubai time.
 * Reads atlas.js's globals (map, viewCtl, namesBtn, T, safe, countUse, getJSON, LINE_COLOURS) in its own function.
 */
(function () {
  'use strict';
  if (typeof map === 'undefined' || typeof viewCtl === 'undefined') return;
  const BUS_FROM = 13, TICK = 2000;
  let TT = null, DAY = null, dayNo = -1, on = false, timer = 0, asked = null, maxDur = 0;
  const marks = new Map(); // trip index in the day -> circle marker
  map.createPane('moving'); map.getPane('moving').style.zIndex = 396; // over the Metro and Tram lines, under the labels
  const canvas = L.canvas({ pane: 'moving', padding: 0.2 }), layer = L.layerGroup();

  const dark = () => document.documentElement.dataset.theme === 'dark';
  function colour(m) {
    const lc = (typeof LINE_COLOURS !== 'undefined' && LINE_COLOURS[dark() ? 'dark' : 'light']) || { metro: '#6E2230', tram: '#B8901F' };
    return m === 'metro' ? lc.metro : m === 'tram' ? lc.tram : m === 'marine' ? (dark() ? '#F6F1E7' : '#2B2118') : (dark() ? '#B3A898' : '#6F6458');
  }
  const ring = () => dark() ? '#1E1712' : '#FFFCF5';
  // Dubai time (UTC+4, no daylight saving): the weekday (0 = Monday, as the files) and seconds after midnight.
  function dubaiNow() { const d = new Date(Date.now() + 4 * 3600e3); return { day: (d.getUTCDay() + 6) % 7, t: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds() }; }
  const LINES = { MRed1: 'Red Line', MRed2: 'Red Line', MGrn: 'Green Line', T1: 'Dubai Tram' };
  function lineName(p) {
    if (p.m === 'metro' || p.m === 'tram') return T(LINES[p.ref] || (p.m === 'tram' ? 'Dubai Tram' : 'Metro'));
    return p.m === 'marine' ? T('Boat {ref}', { ref: p.ref }) : T('Bus {ref}', { ref: p.ref });
  }
  const niceD = d => new Date(d + 'T00:00:00').toLocaleDateString(T.lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  // ---- The switch, beside Metro, Bus and Boats; shown only when the timetable exists ----------------------------
  const btn = document.createElement('a'); btn.className = 'metroBtn moveBtn'; btn.href = '#'; btn.role = 'button'; btn.hidden = true;
  btn.textContent = T('Moving'); btn.title = T('Trains, trams, boats and buses where their timetable puts them now'); btn.setAttribute('aria-pressed', 'false');
  viewCtl.getContainer().insertBefore(btn, namesBtn());
  L.DomEvent.on(btn, 'click', e => { L.DomEvent.stop(e); show(!on, true); });
  fetch('data/timetable.json', { method: 'HEAD' }).then(r => { if (r.ok) { btn.hidden = false; try { if (localStorage.getItem('moving') === '1') show(true, false); } catch (e) { /* none saved */ } } }).catch(() => {});

  function loadDay(day) {
    return getJSON('data/timetable_' + day + '.json').then(d => {
      if (!d || !Array.isArray(d.trips)) throw new Error('no trips');
      DAY = d.trips; dayNo = day; maxDur = DAY.reduce((m, x) => Math.max(m, x[2]), 0); marks.forEach(m => layer.removeLayer(m)); marks.clear();
    });
  }
  function load() {
    if (asked) return asked;
    return (asked = getJSON('data/timetable.json').then(d => {
      if (!d || !Array.isArray(d.patterns) || !Array.isArray(d.stops)) throw new Error('no timetable');
      TT = d; return loadDay(dubaiNow().day);
    }).catch(() => { asked = null; btn.hidden = true; on = false; throw new Error('timetable missing'); }));
  }
  function show(want, count) {
    on = want; btn.setAttribute('aria-pressed', String(on)); btn.classList.toggle('on', on);
    try { localStorage.setItem('moving', on ? '1' : '0'); } catch (e) { /* this visit only */ }
    if (count) countUse(on ? 'moving-on' : 'moving-off');
    clearInterval(timer); timer = 0;
    if (!on) { layer.remove(); marks.forEach(m => layer.removeLayer(m)); marks.clear(); credit(false); return; }
    load().then(() => { if (!on) return; layer.addTo(map); credit(true); tick(); timer = setInterval(tick, TICK); }).catch(() => {});
  }
  let credited = false;
  function credit(want) {
    const a = map.attributionControl; if (!a) return;
    const txt = T('Timetable positions') + ': <a href="https://www.dubaipulse.gov.ae/data/rta-public-transports/rta_gtfs-open" target="_blank" rel="noopener">RTA</a>';
    if (want && !credited) { a.addAttribution(txt); credited = txt; } else if (!want && credited) { a.removeAttribution(credited); credited = false; }
  }

  // Where a trip is at time t: between the two stops whose timetable shares bracket the share of its running time gone.
  function where(trip, t) {
    const p = TT.patterns[trip[0]], f = (t - trip[1]) / trip[2] * 1000;
    let i = 0; while (i < p.f.length - 2 && p.f[i + 1] <= f) i++;
    const a = TT.stops[p.s[i]], b = TT.stops[p.s[i + 1]], span = (p.f[i + 1] - p.f[i]) || 1, k = Math.max(0, Math.min(1, (f - p.f[i]) / span));
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  }
  // The trips running now: starts from (now - longest trip) to now, by binary search on the sorted starts.
  function running(t) {
    let lo = 0, hi = DAY.length; const from = t - maxDur;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (DAY[mid][1] < from) lo = mid + 1; else hi = mid; }
    const out = []; for (let i = lo; i < DAY.length && DAY[i][1] <= t; i++) if (DAY[i][1] + DAY[i][2] >= t) out.push(i);
    return out;
  }
  function busesShown() { const r = window.routesState && routesState(); return map.getZoom() >= BUS_FROM || !!(r && r.bus); }
  function tick() {
    if (!on || !TT || !DAY || document.hidden) return;
    const now = dubaiNow();
    if (now.day !== dayNo) { loadDay(now.day).then(tick).catch(() => {}); return; } // midnight: the next day's file
    const view = map.getBounds().pad(0.15), bus = busesShown(), keep = new Set();
    for (const i of running(now.t)) {
      const trip = DAY[i], p = TT.patterns[trip[0]];
      if (p.m === 'bus' && !bus) continue;
      const ll = where(trip, now.t);
      if (p.m === 'bus' && !view.contains(ll)) continue; // thousands of buses: only those in view
      keep.add(i);
      let m = marks.get(i);
      if (m) { m.setLatLng(ll); continue; }
      const big = p.m === 'metro' || p.m === 'tram';
      m = L.circleMarker(ll, { renderer: canvas, radius: big ? 5.5 : p.m === 'marine' ? 4.5 : 3.6, weight: 2, color: ring(), fillColor: colour(p.m), fillOpacity: 0.9, opacity: 0.95, bubblingMouseEvents: false });
      m._trip = i; m.on('click', () => openTrip(i, m.getLatLng()));
      m.bindTooltip(safe(lineName(p)), { direction: 'top', offset: [0, -4] });
      marks.set(i, m); layer.addLayer(m);
    }
    for (const [i, m] of marks) if (!keep.has(i)) { layer.removeLayer(m); marks.delete(i); }
  }
  map.on('moveend', () => { if (on) tick(); });
  document.addEventListener('visibilitychange', () => { if (on && !document.hidden) tick(); });
  function openTrip(i, at) {
    const trip = DAY[i], p = TT.patterns[trip[0]];
    const hm = s => { s = ((s % 86400) + 86400) % 86400; return String(Math.floor(s / 3600)).padStart(2, '0') + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0'); };
    const html = '<span class="t">' + safe(lineName(p)) + '</span>' +
      '<p>' + T('Timetabled {a} to {b}', { a: hm(trip[1]), b: hm(trip[1] + trip[2]) }) + '</p>' +
      '<p class="muted tnote">' + (TT.feed && TT.feed.from ? T('Where RTA\'s timetable ({a} to {b}) puts it now, not a live position.', { a: niceD(TT.feed.from), b: niceD(TT.feed.to) })
        : T('Where RTA\'s timetable puts it now, not a live position.')) + '</p>';
    L.popup({ maxWidth: 280 }).setLatLng(at).setContent(html).openOn(map); countUse('moving-vehicle', p.m);
  }
  // Night colours on a theme switch.
  new MutationObserver(() => marks.forEach(m => { const p = TT && TT.patterns[DAY[m._trip][0]]; if (p) m.setStyle({ color: ring(), fillColor: colour(p.m) }); }))
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.showMoving = show;
  window.openMovingFirst = m => { const x = [...marks.values()].find(k => TT.patterns[DAY[k._trip][0]].m === m); if (x) openTrip(x._trip, x.getLatLng()); return !!x; };
  window.movingState = () => ({ on, day: dayNo, shown: marks.size, at: (m => m ? m.getLatLng() : null)([...marks.values()].find(m => TT.patterns[DAY[m._trip][0]].m === 'metro')), modes: [...marks.keys()].reduce((c, i) => { const m = TT.patterns[DAY[i][0]].m; c[m] = (c[m] || 0) + 1; return c; }, {}) });
})();
