/* Over time: one press on "Over time" in the view bar takes the map back through time (the owner's request, 1 Dec). Two
 * honest timelines:
 *  - Rent: our own snapshots, one per publication since 16 Nov 2026 (data/rent_history.json, written at deploy from
 *    data/history/ by scripts/rent_history.py); the home picked, or all homes. Short at first, longer every day.
 *  - Sale price per sq ft: Dubai Data's monthly figures, about two years, already in each area (sale_trend).
 * While a past date or month is on, the map's labels, outlines and key show that time's figures (areaValue in atlas.js
 * reads window.TIMEV) on one colour scale for the whole timeline, so colours change with the prices. Areas with no
 * figure then are left off. Play steps through; "Now" closes it. Other views have no history and don't offer it.
 * Reads atlas.js's globals (AREAS, T, safe, money, labelText, $, draw, countUse, FX) and is wrapped in its own function.
 */
(function () {
  'use strict';
  if (typeof map === 'undefined' || typeof draw !== 'function') return;
  let RH = null, asked = false, bar = null, frames = null, idx = 0, playT = 0;
  const HAS = m => m === 'median' || m === 'sale_psf';

  function loadRent() {
    if (RH || asked) return Promise.resolve(RH); asked = true;
    return getJSON('data/rent_history.json').then(d => { RH = d && (d.dates || []).length >= 2 ? d : null; return RH; }).catch(() => null);
  }
  const monthName = m => new Date(m + '-01T00:00:00Z').toLocaleDateString(T.lang === 'ar' ? 'ar-AE' : 'en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const dayName = d => new Date(d + 'T00:00:00Z').toLocaleDateString(T.lang === 'ar' ? 'ar-AE' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  // The frames for a view: their names, and each area's value at each frame (null where it had none).
  function build(metric, unit) {
    if (metric === 'median') {
      if (!RH) return null;
      const by = new Map(Object.entries(RH.areas || {}));
      return { metric, names: RH.dates.map(dayName), keys: RH.dates, what: unit ? T.unit(unit) : T('all homes'),
        src: T('Our own snapshots of the published medians, one per publication since {d}.', { d: dayName(RH.dates[0]) }),
        get: (a, i) => { const x = by.get(a.label); if (!x) return null; const s = unit ? (x.u || {})[unit] : x.m; return s ? s[i] : null; } };
    }
    if (metric === 'sale_psf') {
      // Months from the first one with figures for at least half as many areas as the best month (earlier months have a
      // handful of areas: a near-empty map, not a history).
      const count = new Map(); for (const a of AREAS) for (const p of a.sale_trend || []) count.set(p.m, (count.get(p.m) || 0) + 1);
      const best = Math.max(0, ...count.values()), all = [...count.keys()].sort(), from = all.findIndex(m => count.get(m) >= best / 2);
      const ms = from < 0 ? [] : all.slice(from);
      if (ms.length < 2) return null;
      const at = new Map(AREAS.map(a => [a.label, new Map((a.sale_trend || []).map(p => [p.m, p.psf]))]));
      return { metric, names: ms.map(monthName), keys: ms, what: T('per sq ft'),
        src: T('Dubai Data\'s monthly medians of registered sales, {a} to {b}.', { a: monthName(ms[0]), b: monthName(ms[ms.length - 1]) }),
        get: (a, i) => { const m = at.get(a.label); return m ? (m.get(ms[i]) ?? null) : null; } };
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
      // The year up to the frame shown (12 frames), for the labels' charts.
      series: (a) => { const from = Math.max(0, k - 11), out = []; for (let i = from; i <= k; i++) out.push(F.get(a, i)); return out; } };
    bar.querySelector('input').value = String(idx);
    bar.querySelector('.tmWhen').textContent = F.names[idx];
    bar.querySelector('input').setAttribute('aria-valuetext', F.names[idx]);
    draw();
  }
  function stopPlay() { if (playT) { clearInterval(playT); playT = 0; } const b = bar && bar.querySelector('.tmPlay'); if (b) { b.textContent = '▶'; b.setAttribute('aria-label', T('Play')); } }
  function play() {
    if (playT) return stopPlay();
    if (idx >= frames.keys.length - 1) setFrame(0);
    const b = bar.querySelector('.tmPlay'); b.textContent = '❚❚'; b.setAttribute('aria-label', T('Pause'));
    playT = setInterval(() => { if (idx >= frames.keys.length - 1) return stopPlay(); setFrame(idx + 1); }, frames.keys.length > 20 ? 600 : 900);
    countUse('time-play');
  }

  async function open() {
    const metric = $('metric').value, unit = $('unit').value;
    if (metric === 'median') await loadRent();
    const F = build(metric, unit);
    if (!F) return;
    F.scale = scaleOf(F); frames = F;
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
    bar.setAttribute('aria-label', T('Over time: {what}', { what: F.what }));
    bar.querySelector('input').max = String(F.keys.length - 1);
    bar.querySelector('.tmSrc').textContent = F.src + (F.metric === 'median' && F.keys.length < 30 ? ' ' + T('Rents change slowly: the history grows with every publication.') : '');
    bar.hidden = false; document.documentElement.classList.add('timeOn'); placeBar();
    countUse('time', F.metric);
    setFrame(0);
    if (FX && !matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(play, 400); // a first play shows what it does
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
    // Back to the view the visitor was on, if "Over time" had switched it.
    if (back && $('metric').value === 'sale_psf' && [...$('metric').options].some(o => o.value === back)) { const m = back; back = null; $('metric').value = m; $('metric').dispatchEvent(new Event('change')); }
    else { back = null; draw(); }
  }
  // One press (the owner, 1 Dec: the key's clock took four steps): "Over time" in the view bar, after Peaks and Street.
  // It opens on the view's own history when that has a real one (sale price per sq ft; rents once 12 snapshots exist),
  // otherwise it switches to sale price per sq ft (two years) and plays; pressed again, it closes and returns.
  const RENT_MIN = 12;
  let back = null;
  const vbtn = document.createElement('button'); vbtn.type = 'button'; vbtn.className = 'peaksBtn timeVBtn'; vbtn.textContent = T('Over time');
  vbtn.title = T('See how the figures changed'); vbtn.setAttribute('aria-pressed', 'false');
  (function addBtn() { const v = document.querySelector('.views'), after = v && (v.querySelector('.stBtn') || v.querySelector('.peaksBtn'));
    if (after) after.after(vbtn); else setTimeout(addBtn, 300); })();
  vbtn.addEventListener('click', async e => { e.preventDefault(); e.stopPropagation();
    if (frames) return close();
    const m = $('metric').value; await loadRent();
    const rich = m === 'sale_psf' || (m === 'median' && RH && RH.dates.length >= RENT_MIN);
    if (!rich) { if (![...$('metric').options].some(o => o.value === 'sale_psf')) return; back = m; $('metric').value = 'sale_psf'; $('metric').dispatchEvent(new Event('change')); }
    await open(); if (frames) vbtn.setAttribute('aria-pressed', 'true'); else back = null; });
  // Another view (or a home without history) ends it.
  const orig = draw;
  draw = function () {
    const r = orig.apply(this, arguments);
    if (frames && frames.metric !== $('metric').value) { back = null; close(); }
    return r;
  };
  // A new home type rebuilds the rent timeline for it, from the same frame.
  $('home').addEventListener('change', () => setTimeout(() => { if (!frames || frames.metric !== 'median') return;
    const F = build('median', $('unit').value); if (!F) return close(); F.scale = scaleOf(F); frames = F; stopPlay(); setFrame(Math.min(idx, F.keys.length - 1)); }, 0));
  addEventListener('keydown', e => { if (e.key === 'Escape' && frames && !document.querySelector('.map3d')) close(); });
  window.openTime = open; window.closeTime = close; window.timeState = () => frames ? { metric: frames.metric, idx, n: frames.keys.length, name: frames.names[idx] } : null;
})();
