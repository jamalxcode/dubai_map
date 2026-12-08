/* From space: an area's card shows its clearest recent satellite picture beside one from about a year before (the
 * owner's request, 8 Dec), so new buildings, roads and cleared plots show. Keyless and free: NASA's Harmonized Landsat
 * Sentinel-2 (HLS, 30 m a pixel), found through NASA's CMR catalogue (the clearest recent passes over the area's point)
 * and drawn by NASA Worldview Snapshots for the area's outline (or 2 km round its point). Nothing loads until the box is
 * opened. Public NASA data; HLS contains modified Copernicus Sentinel data. Reads atlas.js's globals (T, safe,
 * countUse, OUTLINES, AREAS).
 */
(function () {
  'use strict';
  const CMR = 'https://cmr.earthdata.nasa.gov/search/granules.umm_json';
  const WVS = 'https://wvs.earthdata.nasa.gov/api/v1/snapshot';
  const PRODUCTS = [ // Sentinel-2 first (a pass every few days), Landsat 8/9 when it has none clear
    { cmr: 'C2021957295-LPCLOUD', layer: 'HLS_S30_Nadir_BRDF_Adjusted_Reflectance', name: 'Sentinel-2' },
    { cmr: 'C2021957657-LPCLOUD', layer: 'HLS_L30_Nadir_BRDF_Adjusted_Reflectance', name: 'Landsat 8/9' }];
  const CLEAR = 10, FAIR = 30, DAY = 864e5; // % cloud over the whole pass
  const iso = d => new Date(d).toISOString().slice(0, 10);
  const nice = d => new Date(d + 'T00:00:00Z').toLocaleDateString(T.lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  // The box: the area's outline with a margin (1.5 to 5 km a side), or 2 km round its point.
  function boxOf(a) {
    const o = (typeof OUTLINES !== 'undefined' && OUTLINES || []).find(x => x.label === a.label);
    let w = a.lng - 0.01, e = a.lng + 0.01, s = a.lat - 0.009, n = a.lat + 0.009;
    if (o && o.rings && o.rings.length) {
      const xs = [], ys = []; o.rings.forEach(r => r.forEach(([x, y]) => { xs.push(x); ys.push(y); }));
      w = Math.min(...xs); e = Math.max(...xs); s = Math.min(...ys); n = Math.max(...ys);
    }
    const k = Math.cos(a.lat * Math.PI / 180), cx = (w + e) / 2, cy = (s + n) / 2;
    let hw = (e - w) / 2 * k * 111.32, hh = (n - s) / 2 * 110.57; // half sides, km
    const clamp = v => Math.max(0.75, Math.min(2.5, v * 1.1)); // a little margin; 1.5 to 5 km a side
    hw = clamp(hw); hh = clamp(hh);
    return { w: cx - hw / (k * 111.32), e: cx + hw / (k * 111.32), s: cy - hh / 110.57, n: cy + hh / 110.57, km: [hw * 2, hh * 2] };
  }
  // The clear passes over a point in a time window, clearest and nearest the wanted day first.
  async function passes(p, a, from, to, want) {
    const u = CMR + '?collection_concept_id=' + p.cmr + '&point=' + a.lng.toFixed(5) + ',' + a.lat.toFixed(5) +
      '&temporal=' + iso(from) + 'T00:00:00Z,' + iso(to) + 'T23:59:59Z&sort_key=-start_date&page_size=60';
    const r = await fetch(u, { headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error('CMR ' + r.status);
    const j = await r.json();
    return (j.items || []).map(it => {
      const u = it.umm || {}, day = ((u.TemporalExtent || {}).RangeDateTime || {}).BeginningDateTime;
      const cc = (u.AdditionalAttributes || []).find(x => x && x.Name === 'CLOUD_COVERAGE');
      return { day: day && day.slice(0, 10), cloud: cc && cc.Values ? +cc.Values[0] : NaN };
    }).filter(x => x.day && x.cloud <= FAIR)
      .sort((x, y) => (x.cloud > CLEAR) - (y.cloud > CLEAR) || Math.abs(Date.parse(x.day) - want) - Math.abs(Date.parse(y.day) - want));
  }
  // One picture for a day, or null when Worldview has nothing there that day (an empty, see-through image).
  async function picture(p, day, b) {
    const W = Math.round(Math.min(360, Math.max(160, b.km[0] / 0.015))), H = Math.round(W * b.km[1] / b.km[0]);
    const u = WVS + '?REQUEST=GetSnapshot&LAYERS=' + p.layer + '&CRS=EPSG:4326&TIME=' + day +
      '&BBOX=' + [b.s, b.w, b.n, b.e].map(v => v.toFixed(5)).join(',') + '&WIDTH=' + W + '&HEIGHT=' + H + '&FORMAT=image/png';
    const r = await fetch(u); if (!r.ok || !/image/.test(r.headers.get('content-type') || '')) return null;
    const blob = await r.blob(), url = URL.createObjectURL(blob);
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    try { // mostly see-through or black: no pass drawn for that day
      const c = document.createElement('canvas'); c.width = 24; c.height = 24; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 24, 24);
      const d = g.getImageData(0, 0, 24, 24).data; let empty = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 20 || d[i] + d[i + 1] + d[i + 2] < 15) empty++;
      if (empty > 24 * 24 * 0.5) { URL.revokeObjectURL(url); return null; }
    } catch (_) { /* can't read it: show it */ }
    return { url, W, H };
  }
  async function best(a, b, from, to, want) {
    for (const p of PRODUCTS) {
      let list; try { list = await passes(p, a, from, to, want); } catch (_) { continue; }
      for (const x of list.slice(0, 3)) { const pic = await picture(p, x.day, b).catch(() => null); if (pic) return Object.assign(pic, x, { by: p.name }); }
    }
    return null;
  }
  async function fill(box) {
    const a = AREAS.find(x => x.label === box.dataset.area); if (!a || a.lat == null) return;
    const out = box.querySelector('.spaceBody'); out.textContent = T('Looking for clear pictures…');
    const b = boxOf(a), now = Date.now(), yearAgo = now - 365 * DAY;
    const [n, y] = await Promise.all([best(a, b, now - 75 * DAY, now, now), best(a, b, yearAgo - 50 * DAY, yearAgo + 50 * DAY, yearAgo)]);
    if (!n && !y) { out.textContent = T('No clear satellite picture of this area could be found just now.'); return; }
    const fig = (x, cap) => x ? '<figure><img src="' + x.url + '" width="' + x.W + '" height="' + x.H + '" alt="' + safe(T('{area} from space, {d}', { area: T.place(a.label), d: nice(x.day) })) + '">' +
      '<figcaption><b>' + safe(cap) + '</b> ' + safe(nice(x.day)) + '</figcaption></figure>' : '<figure class="none"><figcaption><b>' + safe(cap) + '</b> ' + safe(T('no clear picture')) + '</figcaption></figure>';
    out.innerHTML = '<div class="spacePair">' + fig(y, T('A year ago')) + fig(n, T('Now')) + '</div>' +
      '<small class="muted">' + safe(T('NASA Harmonized Landsat Sentinel-2 ({by}), 30 m a pixel, via NASA Worldview; contains modified Copernicus Sentinel data. The clearest pass near each date.', { by: [...new Set([y, n].filter(Boolean).map(x => x.by))].join(', ') })) + '</small>';
  }
  // The card's box (atlas.js puts it in every placed area's card); it loads only when opened.
  window.spaceBox = a => '<details class="spaceBox" data-area="' + safe(a.label) + '"><summary>' + T('From space: a year ago and now') + '</summary><div class="spaceBody"></div></details>';
  document.addEventListener('toggle', e => { const d = e.target; if (!d.classList || !d.classList.contains('spaceBox') || !d.open || d.dataset.done) return;
    d.dataset.done = '1'; countUse('from-space'); fill(d).catch(() => { d.querySelector('.spaceBody').textContent = T('No clear satellite picture of this area could be found just now.'); }); }, true);
})();
