/* Drone, photo view, three.js version: Google's Photorealistic 3D Tiles drawn by 3d-tiles-renderer (NASA-AMMOS, Apache-2.0), the
 * renderer Google's own documentation shows, into a canvas of its own over the Drone map. The camera is the map's: its position
 * (longitude, latitude, altitude), heading, pitch and roll are turned into an Earth-centred camera each frame, so the flight, price
 * labels and controls stay as they are. Loaded by drone-photo.js only when the photo view starts. Nothing is stored or recorded.
 * DronePhotoThree.start({ map, box, key, onAttr }) returns { stop(), info() }. */
(function () {
  'use strict';
  const SRC = (document.currentScript && document.currentScript.src) || '', VER = (SRC.match(/\?v=[^&]*/) || [''])[0];
  const abs = p => new URL(p, document.baseURI).href, D2R = Math.PI / 180, WA = 6378137, WF = 1 / 298.257223563, WE2 = WF * (2 - WF);
  let loading = null;
  const loadLib = () => (window.Tiles3D ? Promise.resolve() : loading || (loading = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'assets/vendor/tiles3d/tiles3d.min.js' + VER; s.onload = ok; s.onerror = no; document.head.append(s); })));
  const ecef = (lat, lng, h) => { const la = lat * D2R, lo = lng * D2R, N = WA / Math.sqrt(1 - WE2 * Math.sin(la) ** 2); return [(N + h) * Math.cos(la) * Math.cos(lo), (N + h) * Math.cos(la) * Math.sin(lo), (N * (1 - WE2) + h) * Math.sin(la)]; };
  // East, north and up at a place, as Earth-centred unit vectors.
  const frame = (lat, lng) => { const la = lat * D2R, lo = lng * D2R, sl = Math.sin(la), cl = Math.cos(la), so = Math.sin(lo), co = Math.cos(lo); return { e: [-so, co, 0], n: [-sl * co, -sl * so, cl], u: [cl * co, cl * so, sl] }; };
  const comb = (a, x, b, y, c, z) => [a[0] * x + b[0] * y + c[0] * z, a[1] * x + b[1] * y + c[1] * z, a[2] * x + b[2] * y + c[2] * z];

  async function start(o) {
    await loadLib(); const T = window.Tiles3D, map = o.map, box = o.box;
    const canvas = document.createElement('canvas'); canvas.className = 'drPhoto3'; canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;opacity:0;transition:opacity .7s'; box.append(canvas);
    const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0); renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const scene = new T.Scene(); // Google's pictures already carry their own light and shadow: an ambient light of exactly 1 shows them as they are (more than that burns the bright sand out to white).
    scene.add(new T.AmbientLight(0xffffff, Math.PI));
    const camera = new T.PerspectiveCamera(50, 1, 3, 2e7);
    const draco = new T.DRACOLoader(); draco.setDecoderPath(abs('assets/vendor/tiles3d/draco/'));
    const tiles = new T.TilesRenderer();
    tiles.registerPlugin(new T.GoogleCloudAuthPlugin({ apiToken: o.key, autoRefreshToken: true }));
    tiles.registerPlugin(new T.TileCompressionPlugin()); tiles.registerPlugin(new T.UpdateOnChangePlugin()); tiles.registerPlugin(new T.GLTFExtensionsPlugin({ dracoLoader: draco }));
    // Sharper than the default (16): near buildings stay real photographs instead of stretched coarse meshes; a bigger cache keeps them from being thrown out and reloaded.
    const phone = Math.min(window.innerWidth, window.innerHeight) <= 860;
    try { tiles.errorTarget = phone ? 12 : 6; tiles.lruCache.minSize = phone ? 500 : 1000; tiles.lruCache.maxSize = phone ? 800 : 1800; tiles.lruCache.maxBytesSize = (phone ? 256 : 768) * 1024 * 1024; } catch (_) { /* defaults */ }
    tiles.setCamera(camera); scene.add(tiles.group);
    const probe = document.createElement('canvas'); probe.width = 64; probe.height = 36; const pg = probe.getContext('2d', { willReadFrequently: true });
    let raf = 0, dead = false, frames = 0, drawn = 0, W = 0, H = 0, lastAttr = '', quietSince = 0, t0 = Date.now();
    function seeFraction() { try { pg.clearRect(0, 0, 64, 36); pg.drawImage(canvas, 0, 0, 64, 36); const d = pg.getImageData(0, 0, 64, 36).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 12) n++; drawn = n / (64 * 36); } catch (_) { /* unreadable */ } }
    function frameOnce() {
      raf = 0; if (dead) return;
      const w = box.clientWidth, h = box.clientHeight; if (w !== W || h !== H) { W = w; H = h; renderer.setSize(w, h, false); camera.aspect = w / h; tiles.setResolutionFromRenderer(camera, renderer); }
      const tr = map.transform, ll = tr.getCameraLngLat(), alt = tr.getCameraAltitude(), b = map.getBearing() * D2R, p = map.getPitch() * D2R, r = (map.getRoll ? map.getRoll() : 0) * D2R;
      camera.fov = tr.fov || 50;
      const fr = frame(ll.lat, ll.lng), P = ecef(ll.lat, ll.lng, alt);
      // MapLibre's pitch is measured from straight down; heading from north, clockwise. forward, right and up, in east-north-up, then Earth-centred.
      const f = [Math.sin(b) * Math.sin(p), Math.cos(b) * Math.sin(p), -Math.cos(p)], rt = [Math.cos(b), -Math.sin(b), 0];
      const upv = [rt[1] * f[2] - rt[2] * f[1], rt[2] * f[0] - rt[0] * f[2], rt[0] * f[1] - rt[1] * f[0]]; // right x forward: the camera's up
      const ur = [upv[0] * Math.cos(r) + rt[0] * Math.sin(r), upv[1] * Math.cos(r) + rt[1] * Math.sin(r), upv[2] * Math.cos(r) + rt[2] * Math.sin(r)];
      const fe = comb(fr.e, f[0], fr.n, f[1], fr.u, f[2]), ue = comb(fr.e, ur[0], fr.n, ur[1], fr.u, ur[2]);
      camera.position.set(P[0], P[1], P[2]); camera.up.set(ue[0], ue[1], ue[2]); camera.lookAt(P[0] + fe[0], P[1] + fe[1], P[2] + fe[2]);
      // The map's side panel takes part of the window: the picture's centre moves with the map's padding.
      const pad = map.getPadding ? map.getPadding() : null; if (pad) { const dx = ((pad.left || 0) - (pad.right || 0)) / 2, dy = ((pad.top || 0) - (pad.bottom || 0)) / 2; camera.setViewOffset(w, h, -dx, -dy, w, h); }
      camera.updateMatrixWorld(); camera.updateProjectionMatrix();
      tiles.update(); renderer.render(scene, camera); frames++; { const q = tiles.stats || {}; if ((q.downloading || 0) + (q.parsing || 0) > 0) quietSince = 0; else if (!quietSince) quietSince = Date.now(); } if (frames % 15 === 0) { seeFraction(); const at = []; try { tiles.getAttributions(at); } catch (_) { /* none */ } const txt = at.filter(a => a.type === 'string').map(a => a.value).join(';'); if (txt !== lastAttr) { lastAttr = txt; o.onAttr && o.onAttr(txt.split(';').map(s => s.trim()).filter(Boolean)); } }
      raf = requestAnimationFrame(frameOnce);
    }
    raf = requestAnimationFrame(frameOnce);
    // Ready: tiles are in the picture and nothing has been loading for a second (or 25 s have passed with a picture on the canvas), so the
    // photos can replace the map without showing coarse tiles that are about to be swapped for sharp ones.
    const ready = () => { const s = tiles.stats || {}; return (s.used || 0) > 0 && ((drawn > 0.05 && quietSince && Date.now() - quietSince > 1000) || (drawn > 0.002 && Date.now() - t0 > 25000)); };
    const reveal = () => { canvas.style.opacity = '1'; };
    return { ready, reveal, stop() { dead = true; cancelAnimationFrame(raf); try { tiles.dispose(); renderer.dispose(); draco.dispose(); } catch (_) { /* gone */ } canvas.remove(); }, info() { const s = tiles.stats || {}; return { frames, drawn: +drawn.toFixed(3), dl: s.downloading, parse: s.parsing, failed: s.failed, used: s.used, active: s.active, visible: tiles.visibleTiles ? tiles.visibleTiles.size : undefined }; }, canvas };
  }
  window.DronePhotoThree = { start };
})();
