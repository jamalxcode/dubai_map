/* Drone, the world around the flight: landmark models, traffic on the real roads, sun glitter on the water (the owner's
 * "photo real" list, 13 Dec). Loaded with the page but does nothing until Drone opens (drone.js sends 'drone:ready'); then it
 * loads three.js (assets/vendor/three, MIT, an unchanged copy) once and adds one custom layer to the Drone map. Everything
 * here is optional: any failure leaves the flight exactly as it was without it.
 *   - Landmarks: Burj Khalifa, Burj Al Arab, Museum of the Future and the Dubai Frame, drawn from simple shapes (not scans),
 *     where the free map tiles have only flat boxes.
 *   - Traffic: small cars driving along the motorways and main roads near the camera, taken from the map's own road lines.
 *   - Sun glitter: points that twinkle on the water near the camera, brighter at golden hour and dusk.
 * The sun's direction follows the time-of-day button ('drone:sun'). Reads nothing from atlas.js. */
(function () {
  'use strict';
  const SRC = (document.currentScript && document.currentScript.src) || '';
  const VER = (SRC.match(/\?v=[^&]*/) || [''])[0];
  const O = { lat: 25.17, lng: 55.25 };                                   // the layer's origin; positions are metres from it
  const KX = 111320 * Math.cos(O.lat * Math.PI / 180), KY = 110574;
  const local = (lat, lng) => [(lng - O.lng) * KX, (lat - O.lat) * KY];
  const small = () => matchMedia('(max-width:860px)').matches;
  const reduced = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
  let loading = null, st = null, sun = null;

  function loadThree() {
    if (window.THREE) return Promise.resolve();
    return loading || (loading = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'assets/vendor/three/three.min.js' + VER; s.onload = ok; s.onerror = no; document.head.append(s); }));
  }

  // ---- Landmarks (simple shapes at the real places, heights as built) ---------------------------------------------------
  function landmarks(THREE) {
    const g = new THREE.Group(), mat = (c, o) => new THREE.MeshLambertMaterial(Object.assign({ color: c, flatShading: true }, o || {}));
    const put = (lat, lng, rot, parts) => { const m = new THREE.Group(), y = new THREE.Group(); parts.forEach(p => y.add(p)); y.rotation.x = Math.PI / 2; m.add(y); const [x, yy] = local(lat, lng); m.position.set(x, yy, 0); m.rotation.z = rot || 0; g.add(m); };
    const cyl = (r0, r1, h, y, seg, c) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, h, seg), mat(c)); m.position.y = y + h / 2; return m; };
    const box = (w, h, d, x, y, z, c) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c)); m.position.set(x, y + h / 2, z); return m; };
    // Burj Khalifa, 828 m: stepped tiers narrowing upward, then the spire.
    const tiers = [[34, 150], [28, 130], [23, 120], [18, 110], [13, 100], [9, 90], [6, 60]]; let y = 0; const bk = [];
    tiers.forEach(([r, h]) => { bk.push(cyl(r, r * 0.88, h, y, 6, '#C5D2DE')); y += h; }); bk.push(cyl(2.2, 0.4, 828 - y, y, 8, '#DCE4EC'));
    put(25.19719, 55.27434, 0.3, bk);
    // Burj Al Arab, 321 m: the sail on its island.
    const sail = new THREE.Mesh(new THREE.ConeGeometry(34, 280, 3), mat('#F4F1EA')); sail.scale.z = 0.32; sail.position.y = 140 + 4;
    put(25.14131, 55.18536, 0.2, [cyl(95, 95, 4, 0, 24, '#CDBFA3'), sail, cyl(1.6, 1.0, 41, 280, 6, '#F4F1EA')]);
    // Museum of the Future, 77 m: an upright oval ring.
    const ring = new THREE.Mesh(new THREE.TorusGeometry(31, 13, 14, 40), mat('#E6E2D8')); ring.scale.set(1.5, 1.0, 1.0); ring.position.y = 44;
    put(25.21938, 55.28175, 0.6, [ring, box(96, 12, 44, 0, 0, 0, '#B9B4A8')]);
    // Dubai Frame, 150 m: two towers and the bridge across their tops.
    put(25.23496, 55.30040, 0.2, [box(14, 150, 14, -46, 0, 0, '#C8A24A'), box(14, 150, 14, 46, 0, 0, '#C8A24A'), box(106, 12, 14, 0, 138, 0, '#D8B45A'), box(106, 6, 14, 0, 0, 0, '#C8A24A')]);
    return g;
  }

  // ---- Traffic: cars along the nearby motorway and main-road lines -----------------------------------------------------
  function roadLines(map, src, c) {
    const out = [];
    try { for (const f of map.querySourceFeatures(src, { sourceLayer: 'transportation', filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]] })) {
      const gm = f.geometry; const parts = gm.type === 'LineString' ? [gm.coordinates] : gm.type === 'MultiLineString' ? gm.coordinates : []; const sub = /ramp|link/.test(f.properties.subclass || '') ? 0.5 : 1;
      for (const line of parts) { const pts = line.map(([lng, lat]) => local(lat, lng)); if (pts.length < 2) continue;
        let len = 0; const cum = [0]; for (let i = 1; i < pts.length; i++) { len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); cum.push(len); }
        const mid = local(c.lat, c.lng); if (len < 60 || Math.hypot(pts[0][0] - mid[0], pts[0][1] - mid[1]) > 3200) continue; out.push({ pts, cum, len, w: sub * (f.properties.class === 'motorway' ? 3 : 1.5) }); } } } catch (_) { /* tiles not ready */ }
    return out;
  }
  function seedCars(THREE, lines, n) {
    const tot = lines.reduce((a, l) => a + l.len * l.w, 0), cars = []; if (!tot) return cars;
    for (let i = 0; i < n; i++) { let r = Math.random() * tot, l = lines[0]; for (const x of lines) { r -= x.len * x.w; if (r <= 0) { l = x; break; } }
      cars.push({ l, d: Math.random() * l.len, v: 14 + Math.random() * 14, lane: Math.random() < 0.5 ? -1 : 1 }); }
    return cars;
  }
  function carAt(car) {
    const l = car.l, d = car.lane > 0 ? car.d : l.len - car.d; let i = 1; while (i < l.pts.length - 1 && l.cum[i] < d) i++;
    const a = l.pts[i - 1], b = l.pts[i], seg = l.cum[i] - l.cum[i - 1] || 1, t = Math.min(1, Math.max(0, (d - l.cum[i - 1]) / seg)), dx = b[0] - a[0], dy = b[1] - a[1], k = 1 / (Math.hypot(dx, dy) || 1);
    const nx = -dy * k * 2.6 * car.lane, ny = dx * k * 2.6 * car.lane; return [a[0] + dx * t + nx, a[1] + dy * t + ny, Math.atan2(dy * car.lane, dx * car.lane)];
  }

  // ---- Sun glitter on the water near the camera ------------------------------------------------------------------------
  function waterPoints(map, src, c, n) {
    const pts = [], mid = local(c.lat, c.lng); let tries = 0;
    try { const polys = map.querySourceFeatures(src, { sourceLayer: 'water' }).filter(f => f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon');
      const rings = []; polys.forEach(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).forEach(p => { const r = p[0].map(([lng, lat]) => local(lat, lng)); if (r.length > 3) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const q of r) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); } r.bb = [x0, y0, x1, y1]; if (x1 > mid[0] - 2800 && x0 < mid[0] + 2800 && y1 > mid[1] - 2800 && y0 < mid[1] + 2800) rings.push(r); } }));
      const inR = (x, y, r) => { let o = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) o = !o; } return o; };
      const R = 2600; while (pts.length < n * 2 && tries++ < n * 6 && rings.length) { const x = mid[0] + (Math.random() * 2 - 1) * R, y = mid[1] + (Math.random() * 2 - 1) * R; if (rings.some(r => x > r.bb[0] && x < r.bb[2] && y > r.bb[1] && y < r.bb[3] && inR(x, y, r))) pts.push(x, y); } } catch (_) { /* none */ }
    return pts;
  }

  function start(map, box) {
    loadThree().then(() => {
      const THREE = window.THREE; if (!THREE || !map.getStyle) return;
      const style = map.getStyle(), src = Object.keys(style.sources).find(k => style.sources[k].type === 'vector');
      const sm = small(), still = reduced();
      const scene = new THREE.Scene(), camera = new THREE.Camera(), amb = new THREE.AmbientLight('#FFF3E0', 0.9), dir = new THREE.DirectionalLight('#FFE9C8', 0.9);
      scene.add(amb, dir, dir.target); scene.add(landmarks(THREE));
      const NCARS = sm ? 90 : 240, NWATER = sm ? 1200 : 3600;
      const car = new THREE.InstancedMesh(new THREE.BoxGeometry(2.0, 4.6, 1.5), new THREE.MeshLambertMaterial({ color: '#FFFFFF' }), NCARS); car.frustumCulled = false; car.count = 0; scene.add(car);
      const pal = ['#F2F2F0', '#2A2A2C', '#B8BCC2', '#8E1B1B', '#2E4A7A', '#D8D0BE', '#1C1C1C', '#E6B422']; for (let i = 0; i < NCARS; i++) car.setColorAt(i, new THREE.Color(pal[i % pal.length]));
      const gl0 = new THREE.BufferGeometry(); let glitter = null;
      const uni = { uTime: { value: 0 }, uGain: { value: 1 }, uSize: { value: (sm ? 3 : 4) * Math.min(2, window.devicePixelRatio || 1) }, uCol: { value: new THREE.Color('#FFE2A8') } };
      const gmat = new THREE.ShaderMaterial({ uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: 'attribute float aSeed; varying float vS; uniform float uSize; void main(){ vS=aSeed; gl_PointSize=uSize*(0.6+aSeed); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader: 'varying float vS; uniform float uTime; uniform float uGain; uniform vec3 uCol; void main(){ vec2 p=gl_PointCoord-0.5; float r=length(p); if(r>0.5) discard; float t=0.5+0.5*sin(uTime*(1.5+vS*3.0)+vS*60.0); float a=smoothstep(0.72,1.0,t)*(1.0-r*2.0)*uGain; gl_FragColor=vec4(uCol*a,a);}' });
      let cars = [], lines = [], lastGather = -1e9, lastC = null, last = 0;
      const o = (() => { const mc = maplibregl.MercatorCoordinate.fromLngLat([O.lng, O.lat], 0); return { mc, s: mc.meterInMercatorCoordinateUnits() }; })();
      const l = new THREE.Matrix4().makeTranslation(o.mc.x, o.mc.y, o.mc.z).scale(new THREE.Vector3(o.s, -o.s, o.s)), tmp = new THREE.Object3D();
      function gather(c, now) {
        lastGather = now; lastC = c; if (!src) return; lines = roadLines(map, src, c); cars = seedCars(THREE, lines, NCARS); car.count = cars.length;
        const w = waterPoints(map, src, c, NWATER); if (glitter) { scene.remove(glitter); glitter.geometry.dispose(); glitter = null; }
        if (w.length) { const g = new THREE.BufferGeometry(), pos = new Float32Array(w.length / 2 * 3), seed = new Float32Array(w.length / 2); for (let i = 0; i < w.length / 2; i++) { pos[i * 3] = w[i * 2]; pos[i * 3 + 1] = w[i * 2 + 1]; pos[i * 3 + 2] = 0.6; seed[i] = Math.random(); }
          g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1)); glitter = new THREE.Points(g, gmat); glitter.frustumCulled = false; scene.add(glitter); }
      }
      function applySun(d) {
        sun = d || sun; if (!sun) return; const [r, az, pol] = sun.light, a = az * Math.PI / 180, p = pol * Math.PI / 180;
        dir.position.set(Math.sin(a) * Math.sin(p) * 1000, Math.cos(a) * Math.sin(p) * 1000, Math.cos(p) * 1000); dir.color.set(sun.light[3]); dir.intensity = sun.id === 'dusk' ? 0.35 : 0.85; amb.intensity = sun.id === 'dusk' ? 0.45 : 0.85;
        uni.uGain.value = { golden: 1.0, morning: 0.7, noon: 0.45, dusk: 0.8 }[sun.id] || 0.7; uni.uCol.value.set(sun.id === 'dusk' ? '#FFB27A' : '#FFE2A8');
        try { if (map.getLayer('water')) map.setPaintProperty('water', 'fill-color', { golden: '#78AFC6', morning: '#8BBAD2', noon: '#5AA2CE', dusk: '#2C4A63' }[sun.id] || '#78AFC6'); } catch (_) { /* style without that layer */ }
      }
      const onSun = e => applySun(e.detail); document.addEventListener('drone:sun', onSun);
      const onPhoto = e => { scene.visible = !e.detail.on; }; document.addEventListener('drone:photo', onPhoto);
      const layer = { id: 'drWorld', type: 'custom', renderingMode: '3d',
        onAdd(m, gl) { this.renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true }); this.renderer.autoClear = false; },
        render(gl, args) {
          const mat = args && args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args, now = performance.now() / 1000, dt = last ? Math.min(0.1, now - last) : 0; last = now;
          const c = map.getCenter(); if (now - lastGather > 5 || (lastC && Math.hypot((c.lng - lastC.lng) * KX, (c.lat - lastC.lat) * KY) > 900)) gather({ lat: c.lat, lng: c.lng }, now);
          if (!still) for (let i = 0; i < cars.length; i++) { const k = cars[i]; k.d += k.v * dt; if (k.d > k.l.len) k.d -= k.l.len; }
          for (let i = 0; i < cars.length; i++) { const [x, y, h] = carAt(cars[i]); tmp.position.set(x, y, 0.8); tmp.rotation.set(0, 0, h - Math.PI / 2); tmp.scale.setScalar(3); tmp.updateMatrix(); car.setMatrixAt(i, tmp.matrix); }
          car.instanceMatrix.needsUpdate = true; if (car.instanceColor) car.instanceColor.needsUpdate = true; uni.uTime.value = now;
          camera.projectionMatrix = new THREE.Matrix4().fromArray(mat).multiply(l); this.renderer.resetState(); this.renderer.render(scene, camera); if (!still) map.triggerRepaint();
        },
        onRemove() { document.removeEventListener('drone:sun', onSun); document.removeEventListener('drone:photo', onPhoto); try { this.renderer.dispose(); } catch (_) { /* gone */ } } };
      try { const before = (style.layers || []).find(x => x.type === 'symbol' && x.layout && x.layout.visibility !== 'none'); map.addLayer(layer, before && before.id); applySun(sun || { id: box.dataset.sun || 'golden', light: [1.3, 250, 75, '#FFEBD0', 0.3] }); st = { map, layer: layer.id }; } catch (_) { /* custom layers unsupported: no world */ }
    }).catch(() => { /* three.js did not load: the flight goes on without the world */ });
  }
  document.addEventListener('drone:sun', e => { sun = e.detail; });
  document.addEventListener('drone:ready', e => { st = null; start(e.detail.map, e.detail.box); });
  document.addEventListener('drone:close', () => { st = null; });
  window.droneWorld = () => st;
})();
