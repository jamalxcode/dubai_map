// Drone: the flight path (constant speed, heading, banking), the routes, and how the button is wired.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const require = createRequire(import.meta.url);
const F = require('../assets/app/flight.js');
const T = require('../assets/app/i18n.js');

const wp = [[25.00, 55.00, 200], [25.00, 55.02, 300], [25.02, 55.02, 250], [25.02, 55.00, 220]].map(([lat, lng, alt]) => ({ lat, lng, alt }));

test('the path is sampled at equal distances, so the camera moves at a constant speed through corners', () => {
  const p = F.build(wp, { step: 10 });
  assert.ok(p.length > 4000 && p.length < 8000, 'length ' + p.length);
  let prev = F.at(p, 0), worst = 0;
  for (let s = 10; s <= p.length - 10; s += 10) {
    const q = F.at(p, s), d = F.metres(prev, q); worst = Math.max(worst, Math.abs(d - 10)); prev = q;
  }
  assert.ok(worst < 0.8, 'steps stay within 0.8 m of 10 m, worst ' + worst);
});

test('the path starts and ends at the waypoints and passes near the middle ones', () => {
  const p = F.build(wp, { step: 10 });
  assert.ok(F.metres(F.at(p, 0), wp[0]) < 2);
  assert.ok(F.metres(F.at(p, p.length), wp[3]) < 12);
  for (const m of p.marks.slice(1, -1)) assert.ok(wp.some(w => F.metres(F.at(p, m), w) < 15));
  assert.equal(p.marks.length, wp.length);
});

test('altitude follows the waypoints smoothly', () => {
  const p = F.build(wp, { step: 10 });
  assert.ok(Math.abs(F.at(p, 0).alt - 200) < 1);
  let prev = F.at(p, 0).alt;
  for (let s = 10; s < p.length; s += 10) { const a = F.at(p, s).alt; assert.ok(Math.abs(a - prev) < 8, 'no jump at ' + s); prev = a; }
});

test('heading follows the direction of travel and the bank leans into turns', () => {
  const east = F.build([{ lat: 25, lng: 55, alt: 200 }, { lat: 25, lng: 55.05, alt: 200 }], { step: 10 });
  assert.ok(Math.abs(F.at(east, 800).heading - 90) < 1);
  const left = F.build(wp, { step: 10 });                   // east, then north: a left turn
  assert.ok(F.bank(left, left.marks[1], 45) < -3, 'left turn is negative');
  const right = F.build([wp[0], wp[1]].concat([{ lat: 24.98, lng: 55.02, alt: 250 }, { lat: 24.98, lng: 55.0, alt: 220 }]), { step: 10 }); // east, then south: right
  assert.ok(F.bank(right, right.marks[1], 45) > 3, 'right turn is positive');
  assert.ok(Math.abs(F.bank(east, 800, 45)) < 0.5, 'straight: no bank');
  assert.ok(Math.abs(F.bank(left, left.marks[1], 90)) <= 14, 'never beyond the limit');
});

// The routes, read the way the page does (a stub T and no map: the file lists the routes before it checks for a map).
const sandbox = { T: Object.assign(s => s, { place: s => s }), window: {}, matchMedia: () => ({ matches: false }) };
vm.createContext(sandbox); vm.runInContext(read('assets/app/drone.js'), sandbox);
const routes = sandbox.window.DRONE_ROUTES;

test('three routes, each flown by a smooth path inside Dubai at drone height, with Arabic names', () => {
  assert.deepEqual(Array.from(routes, r => r.id), ['marina', 'szr', 'creek']);
  for (const r of routes) {
    assert.ok(r.name in T.AR, 'Arabic name: ' + r.name);
    assert.ok(r.wp.length >= 5);
    for (const [lat, lng, alt] of r.wp) { assert.ok(lat > 24.9 && lat < 25.4 && lng > 54.9 && lng < 55.5, r.id + ' inside Dubai'); assert.ok(alt >= 150 && alt <= 400, r.id + ' altitude ' + alt); }
    const p = F.build(r.wp.map(([lat, lng, alt]) => ({ lat, lng, alt })), { step: 10 });
    assert.ok(p.length > 3000 && p.length < 30000, r.id + ' length ' + p.length); // about a minute and a half at 45 m/s, not seconds
    let worstTurn = 0; for (let s = 0; s < p.length - 100; s += 50) worstTurn = Math.max(worstTurn, Math.abs(F.angleDiff(F.at(p, s).heading, F.at(p, s + 50).heading)));
    assert.ok(worstTurn < 45, r.id + ' no sharp corner: ' + worstTurn);
  }
});

test('the Drone button is wired like Street: in the view bar, hidden without WebGL, closing the other modes and closed by them', () => {
  const html = read('index.html'), d = read('assets/app/drone.js');
  assert.match(html, /assets\/app\/flight\.js\?v=__BUILD__/); assert.match(html, /assets\/app\/drone\.js\?v=__BUILD__/);
  assert.ok(html.indexOf('flight.js') < html.indexOf('drone.js'), 'the maths loads first');
  assert.match(d, /className = 'peaksBtn drBtn'/); assert.match(d, /btn\.hidden = !canGL\(\)|const h = !canGL\(\)/);
  for (const f of ['closeStreet', 'close3d', 'closePeaks']) assert.ok(d.includes("'" + f + "'"), 'drone closes ' + f);
  for (const f of ['assets/app/street.js', 'assets/app/fun.js']) assert.match(read(f), /closeDrone\(\)/, f + ' closes the drone');
  assert.match(read('assets/app/time.js'), /\.drBtn/); assert.match(read('assets/app/atlas.js'), /data-fly/);
  assert.match(read('assets/app/fun.css'), /\.map3d\.drone/); assert.match(read('assets/app/fun.css'), /prefers-reduced-motion/);
});
