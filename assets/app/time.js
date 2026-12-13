/* Over time: one press takes the map back through time in the view that is on (the owner's requests, 1 Dec). The
 * button is named for the view ("Rent over time", "Sale price over time", "Yield over time", "Hotel price over time",
 * "Holiday home price over time") and plays that view's own history:
 *  - Rent and Yield: our own snapshots, one per publication (data/rent_history.json, written at deploy from
 *    data/history/ by scripts/rent_history.py); rents since 16 Nov 2026, yields kept from 1 Dec. The home picked, or all.
 *  - Sale price (total or per sq ft, as the view's switch): Dubai Data's monthly figures, about two years (sale_trend).
 *  - Hotel and holiday home nights: our own daily price history (data/stay_history.json).
 * A view with fewer than two dates of history greys the button out and says why. While a past date is on, the labels,
 * outlines, key and each label's one-year chart show that time (areaValue in atlas.js reads window.TIMEV) on one colour
 * scale for the whole timeline; switching the view while it runs moves to that view's history. "Now" or a second press
 * closes it. Reads atlas.js's globals (AREAS, T, $, draw, getJSON, countUse, FX, hotelPriced) in its own function.
 */
(function () {
  'use strict';
  if (typeof map === 'undefined' || typeof draw !== 'function') return;
  let RH = null, SH = null, bar = null, frames = null, idx = 0, playT = 0, startT = 0;
  const once = {};
  const fetchOnce = (k, url, ok) => once[k] || (once[k] = getJSON(url).then(d => ok(d) ? d : null).catch(() => null));
  const loadRent = () => fetchOnce('rent', 'data/rent_history.json', d => d && (d.dates || []).length).then(d => (RH = d));
  const loadStay = () => fetchOnce('stay', 'data/stay_history.json', d => d && (d.days || []).length).then(d => (SH = d));
  const monthName = m => new Date(m + '-01T00:00:00Z').toLocaleDateString(T.lang === 'ar' ? 'ar-AE' : 'en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const dayName = d => new Date(d + 'T00:00:00Z').toLocaleDateString(T.lang === 'ar' ? 'ar-AE' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const NAME = { median: 'Rent over time', sale: 'Sale price over time', sale_psf: 'Sale price over time', yield: 'Yield over time', hotels: 'Hotel price over time', homes: 'Holiday home price over time' };
  const label = m => T(NAME[m] || 'Over time');
  // No source has older figures for rents, yields or nights per area: ours build up a day (or publication) at a time.
  const yearBy = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCFullYear(x.getUTCFullYear() + 1);
    return T('No earlier figures exist in the open data, so a full year builds up by {d}.', { d: x.toLocaleDateString(T.lang === 'ar' ? 'ar-AE' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) }); };
  // Only dates where some area has a figure (yields start later than rents), and at least two of them.
  function keep(keys, get) {
    const idxs = keys.map((_, i) => i).filter(i => AREAS.some(a => get(a, i) > 0));
    return idxs.length >= 2 ? idxs : null;
  }

  // The frames for a view: their names, and each area's value at each frame (null where it had none).
  function build(metric, unit) {
    if (metric === 'median' || metric === 'yield') {
      if (!RH) return null;
      const by = new Map(Object.entries(RH.areas || {})), y = metric === 'yield';
      const raw = (a, i) => { const x = by.get(a.label); if (!x) return null; const s = y ? (unit ? (x.uy || {})[unit] : x.y) : (unit ? (x.u || {})[unit] : x.m); return s ? s[i] : null; };
      const ks = keep(RH.dates, raw); if (!ks) return null;
      return { metric, names: ks.map(i => dayName(RH.dates[i])), keys: ks.map(i => RH.dates[i]), what: unit ? T.unit(unit) : T('all homes'),
        src: (y ? T('Our own snapshots of the published gross yields, one per publication since {d}.', { d: dayName(RH.dates[ks[0]]) })
          : T('Our own snapshots of the published medians, one per publication since {d}.', { d: dayName(RH.dates[ks[0]]) })) +
          (ks.length < 30 ? ' ' + T('They change slowly: the history grows with every publication.') : '') + ' ' + yearBy(RH.dates[ks[0]]),
        get: (a, i) => raw(a, ks[i]) };
    }
    if (metric === 'sale_psf' || metric === 'sale') {
      // Months from the first one with figures for at least half as many areas as the best month (earlier months have a
      // handful of areas: a near-empty map, not a history).
      const f = metric === 'sale' ? 'p' : 'psf';
      const count = new Map(); for (const a of AREAS) for (const p of a.sale_trend || []) if (p[f] > 0) count.set(p.m, (count.get(p.m) || 0) + 1);
      const best = Math.max(0, ...count.values()), all = [...count.keys()].sort(), from = all.findIndex(m => count.get(m) >= best / 2);
      const ms = from < 0 ? [] : all.slice(from);
      if (ms.length < 2) return null;
      const at = new Map(AREAS.map(a => [a.label, new Map((a.sale_trend || []).filter(p => p[f] > 0).map(p => [p.m, p[f]]))]));
      return { metric, names: ms.map(monthName), keys: ms, what: f === 'p' ? T('all homes') : T('per sq ft'),
        src: T('Dubai Data\'s monthly medians of registered sales, {a} to {b}.', { a: monthName(ms[0]), b: monthName(ms[ms.length - 1]) }),
        get: (a, i) => { const m = at.get(a.label); return m ? (m.get(ms[i]) ?? null) : null; } };
    }
    if (metric === 'hotels' || metric === 'homes') {
      if (!SH || (metric === 'hotels' && !(typeof hotelPriced === 'function' && hotelPriced()))) return null;
      const days = SH.days, raw = (a, i) => { const x = ((days[i][metric] || {}).areas || {})[a.label]; return x ? x[0] : null; };
      const ks = keep(days.map(d => d.d), raw); if (!ks) return null;
      return { metric, names: ks.map(i => dayName(days[i].d)), keys: ks.map(i => days[i].d), what: metric === 'hotels' ? T('a hotel night') : T('a holiday home night'),
        src: T('Our own daily record of the typical price a night in each area, since {d}.', { d: dayName(days[ks[0]].d) }) + ' ' + yearBy(days[ks[0]].d),
        get: (a, i) => raw(a, ks[i]) };
    }
    return null;
  }
  // One colour scale for the whole timeline: the 5th to the 95th percentile of every value in it.
  function scaleOf(F) {
    const vals = [];
    for (const a of AREAS) if (a.lat != null) for (let i = 0; i < F.keys.length; i++) { const v = F.get(a, i); if (v > 0) vals.push(v); }
    vals.sort((x, y) => x - y); const q = f => vals[Math.round(f * (vals.length - 1))] || 0;
    return { lo: q(0.05), hi: q(0.95) };
  }

  function setFrame(i) {
    idx = Math.max(0, Math.min(frames.keys.length - 1, i));
    const F = frames, k = idx;
    window.TIMEV = { metric: F.metric, scale: F.scale, get: (a) => { const v = F.get(a, k); return v > 0 ? v : null; },
      // The year up to the frame shown (frames dated after the same day a year before), for the labels' charts.
      series: (a) => { const key = F.keys[k], cut = (+key.slice(0, 4) - 1) + key.slice(4), out = [];
        for (let i = 0; i <= k; i++) if (F.keys[i] > cut) out.push(F.get(a, i)); return out; } };
    bar.querySelector('input').value = String(idx);
    bar.querySelector('.tmWhen').textContent = F.names[idx];
    bar.querySelector('input').setAttribute('aria-valuetext', F.names[idx]);
    draw();
  }
  function stopPlay() { clearTimeout(startT); startT = 0; if (playT) { clearInterval(playT); playT = 0; } const b = bar && bar.querySelector('.tmPlay'); if (b) { b.textContent = '▶'; b.setAttribute('aria-label', T('Play')); } }
  function play() {
    if (playT) return stopPlay();
    if (!frames) return;
    if (idx >= frames.keys.length - 1) setFrame(0);
    const b = bar.querySelector('.tmPlay'); b.textContent = '❚❚'; b.setAttribute('aria-label', T('Pause'));
    playT = setInterval(() => { if (idx >= frames.keys.length - 1) return stopPlay(); setFrame(idx + 1); }, frames.keys.length > 20 ? 600 : 900);
    countUse('time-play');
  }

  async function need(metric) { if (metric === 'median' || metric === 'yield') await loadRent(); if (metric === 'hotels' || metric === 'homes') await loadStay(); }
  async function open(keepPlaying) {
    const metric = $('metric').value, unit = $('unit').value;
    await need(metric);
    const F = build(metric, unit);
    if (!F) return;
    F.scale = scaleOf(F); frames = F; stopPlay();
    if (!bar) {
      bar = document.createElement('div'); bar.className = 'timeBar'; bar.setAttribute('role', 'group');
      bar.innerHTML = '<button type="button" class="tmPlay" aria-label="' + T('Play') + '">▶</button>' +
        '<label class="tmRange"><span class="tmWhen"></span><input type="range" min="0" step="1"></label>' +
        '<button type="button" class="tmNow">' + T('Now') + '</button><small class="tmSrc"></small>';
      document.querySelector('.mapWrap').append(bar);
      L.DomEvent.disableClickPropagation(bar); L.DomEvent.disableScrollPropagation(bar);
      bar.querySelector('input').addEventListener('input', e => { stopPlay(); setFrame(+e.target.value); });
      bar.querySelector('.tmPlay').addEventListener('click', play);
      bar.querySelector('.tmNow').addEventListener('click', close);
    }
    bar.setAttribute('aria-label', label(F.metric) + ': ' + F.what);
    bar.querySelector('input').max = String(F.keys.length - 1);
    bar.querySelector('.tmSrc').textContent = F.src;
    bar.hidden = false; document.documentElement.classList.add('timeOn'); placeBar();
    vbtn.setAttribute('aria-pressed', 'true'); vbtn.textContent = label(F.metric); vbtn.setAttribute('aria-label', vbtn.textContent);
    countUse('time', F.metric);
    setFrame(0);
    if (FX && !matchMedia('(prefers-reduced-motion: reduce)').matches) startT = setTimeout(() => { startT = 0; if (frames && !playT) play(); }, keepPlaying ? 0 : 400); // a first play shows what it does; cancelled by a close or a press
  }
  // On computers the bar sits just under the map's view bar (two lines from 1,100 px), never under it.
  function placeBar() {
    if (!bar || bar.hidden) return; bar.style.top = '';
    if (!matchMedia('(min-width:861px)').matches) return;
    const vs = document.querySelector('.mapWrap .leaflet-top.leaflet-right .viewSw'), wrap = document.querySelector('.mapWrap');
    if (vs && wrap) bar.style.top = Math.round(vs.getBoundingClientRect().bottom - wrap.getBoundingClientRect().top + 8) + 'px';
  }
  addEventListener('resize', placeBar);
  function close() {
    stopPlay(); window.TIMEV = null; frames = null;
    if (bar) bar.hidden = true; document.documentElement.classList.remove('timeOn');
    vbtn.setAttribute('aria-pressed', 'false');
    draw();
  }
  // One button, named for the view that is on; greyed out (with why) where the view has no history yet.
  let syncing = 0;
  const vbtn = document.createElement('button'); vbtn.type = 'button'; vbtn.className = 'peaksBtn timeVBtn'; vbtn.textContent = T('Over time');
  vbtn.setAttribute('aria-pressed', 'false');
  // In the phone chip row the view chip beside it already names the view: the chip reads just "Over time" (fun.css), so
  // the views fit on two rows; its text stays the full name, which screen readers read.
  vbtn.dataset.short = T('Over time');
  (function addBtn() { const v = document.querySelector('.views'), after = v && (v.querySelector('.drBtn') || v.querySelector('.stBtn') || v.querySelector('.peaksBtn'));
    if (after) { after.after(vbtn); syncBtn(); } else setTimeout(addBtn, 300); })();
  async function syncBtn() {
    const t = ++syncing, m = $('metric').value, unit = $('unit').value;
    vbtn.textContent = label(m); vbtn.setAttribute('aria-label', vbtn.textContent);
    await need(m); if (t !== syncing) return;
    const ok = !!build(m, unit);
    vbtn.setAttribute('aria-disabled', String(!ok));
    vbtn.title = ok ? T('See how the figures changed') : m === 'yield' ? T('Yields are kept from 1 Dec 2026 (no earlier yields exist in the open data): their history starts showing after the next publication.')
      : m === 'hotels' ? T('Hotel prices appear over time once hotels have prices and a few days are kept.') : T('No history for this view yet.');
  }
  vbtn.addEventListener('click', async e => { e.preventDefault(); e.stopPropagation();
    if (frames) return close();
    if (vbtn.getAttribute('aria-disabled') === 'true') { const n = document.querySelector('.timeNote') || document.createElement('div');
      n.className = 'timeNote mapNote'; n.setAttribute('role', 'status'); n.textContent = vbtn.title; const wrap = document.querySelector('.mapWrap'); wrap.append(n);
      // Just under the button (computers) or at the map's top (phones, where the views are chips above the map).
      const w = wrap.getBoundingClientRect(), r = vbtn.getBoundingClientRect(), inMap = r.bottom > w.top && r.top < w.bottom;
      n.style.top = inMap ? Math.round(document.querySelector('.viewSw').getBoundingClientRect().bottom - w.top + 8) + 'px' : '8px';
      n.style.right = inMap ? Math.max(12, Math.round(w.right - r.right)) + 'px' : '12px';
      clearTimeout(n._t); n.hidden = false; n._t = setTimeout(() => { n.hidden = true; }, 5000); return; }
    await open(); });
  // Switching the view (or the home) while it runs moves to that view's history; one without history closes it.
  const orig = draw;
  let moving = false;
  draw = function () {
    const r = orig.apply(this, arguments);
    if (frames && frames.metric !== $('metric').value && !moving) {
      moving = true; const playing = !!playT; stopPlay(); window.TIMEV = null;
      open(playing).then(() => { moving = false; if (!frames || frames.metric !== $('metric').value) close(); });
    }
    if (vbtn.isConnected && vbtn.textContent !== label($('metric').value) && !frames) syncBtn();
    return r;
  };
  $('metric').addEventListener('change', () => setTimeout(syncBtn, 0));
  // A new home type rebuilds a rent or yield timeline for it, from the same frame.
  $('home').addEventListener('change', () => setTimeout(() => { syncBtn(); if (!frames || !['median', 'yield'].includes(frames.metric)) return;
    const F = build(frames.metric, $('unit').value); if (!F) return close(); F.scale = scaleOf(F); frames = F; stopPlay(); setFrame(Math.min(idx, F.keys.length - 1)); }, 0));
  // Escape closes it only when nothing nearer is open (a card, its sheet, a comparison, an overlay): one thing per press.
  addEventListener('keydown', e => { if (e.key === 'Escape' && frames && !document.querySelector('.map3d, .leaflet-popup, .areaSheet:not([hidden]), .cmpPanel:not([hidden]), .cmpPick:not([hidden])')) close(); }, true); // capture: before Leaflet or atlas.js close the card
  window.openTime = open; window.closeTime = close; window.timeState = () => frames ? { metric: frames.metric, idx, n: frames.keys.length, name: frames.names[idx] } : null;
})();
