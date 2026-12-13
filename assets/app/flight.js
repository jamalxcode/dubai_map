/* Flight paths for Drone (drone.js): no DOM, no MapLibre, so the rules are unit-tested (tests/drone.test.mjs).
 *
 *   FlightPath.build(waypoints, { step })
 *     waypoints [{ lat, lng, alt }]: where the drone passes (alt: metres above the ground). Two or more.
 *     A smooth curve (centripetal Catmull-Rom, which does not loop or overshoot at tight corners) is drawn through
 *     them in metres (east, north), then cut into samples exactly `step` metres apart along the curve, so a
 *     position is a plain function of the distance flown: moving at a constant speed needs nothing more.
 *   -> { lat0, lng0, kx, step, length, marks, pts: [{ x, y, alt }] }
 *        marks: the distance (m) flown when each waypoint is passed.
 *   FlightPath.at(path, s) -> { lat, lng, alt, heading }: the place after flying s metres (clamped to the path),
 *        heading in degrees clockwise from north, the direction of travel (looked at over about 2 x 60 m, so it is
 *        smooth on corners).
 *   FlightPath.bank(path, s, speed, max) -> degrees: how far to lean into a turn (positive: turning right),
 *        from how fast the heading is changing at that speed; limited to +-max.
 *   FlightPath.angleDiff(a, b) -> shortest signed turn (degrees) from b to a.
 *   FlightPath.metres(a, b) -> distance in metres between two { lat, lng }.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlightPath = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const M_LAT = 111320; // metres in a degree of latitude
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const angleDiff = (a, b) => ((a - b + 540) % 360) - 180;
  const metres = (a, b) => {
    const k = Math.cos((a.lat + b.lat) / 2 * Math.PI / 180);
    return Math.hypot((a.lat - b.lat) * M_LAT, (a.lng - b.lng) * M_LAT * k);
  };

  // Centripetal Catmull-Rom between p1 and p2 (p0 and p3 are their neighbours); t from 0 to 1.
  function spline(p0, p1, p2, p3, t) {
    const d = (a, b) => Math.max(1e-6, Math.pow(Math.hypot(b.x - a.x, b.y - a.y), 0.5));
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3), u = t1 + (t2 - t1) * t;
    const mix = (a, b, ta, tb, k) => ({ x: a.x + (b.x - a.x) * ((k - ta) / (tb - ta)), y: a.y + (b.y - a.y) * ((k - ta) / (tb - ta)), alt: a.alt + (b.alt - a.alt) * ((k - ta) / (tb - ta)) });
    const a1 = mix(p0, p1, t0, t1, u), a2 = mix(p1, p2, t1, t2, u), a3 = mix(p2, p3, t2, t3, u);
    const b1 = mix(a1, a2, t0, t2, u), b2 = mix(a2, a3, t1, t3, u);
    return mix(b1, b2, t1, t2, u);
  }

  function build(waypoints, { step = 10 } = {}) {
    if (!Array.isArray(waypoints) || waypoints.length < 2) throw new Error('a flight path needs at least two waypoints');
    const lat0 = waypoints[0].lat, lng0 = waypoints[0].lng, kx = M_LAT * Math.cos(lat0 * Math.PI / 180);
    const w = waypoints.map(p => ({ x: (p.lng - lng0) * kx, y: (p.lat - lat0) * M_LAT, alt: p.alt }));
    // The ends repeat themselves as their own neighbour, so the curve starts and ends on the first and last waypoint.
    const P = i => w[clamp(i, 0, w.length - 1)];
    const dense = [], at = [];
    for (let i = 0; i < w.length - 1; i++) {
      const n = 32;
      at.push(dense.length);
      for (let j = 0; j < n; j++) dense.push(spline(P(i - 1), P(i), P(i + 1), P(i + 2), j / n));
    }
    at.push(dense.length); dense.push(w[w.length - 1]);
    // Distance along the dense curve, then samples exactly `step` apart.
    const cum = [0];
    for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y));
    const length = cum[cum.length - 1], pts = [];
    let k = 0;
    for (let s = 0; s < length; s += step) {
      while (k < cum.length - 2 && cum[k + 1] < s) k++;
      const f = (s - cum[k]) / ((cum[k + 1] - cum[k]) || 1);
      pts.push({ x: dense[k].x + (dense[k + 1].x - dense[k].x) * f, y: dense[k].y + (dense[k + 1].y - dense[k].y) * f, alt: dense[k].alt + (dense[k + 1].alt - dense[k].alt) * f });
    }
    pts.push(dense[dense.length - 1]); // the last sample is the end itself (closer than `step` to the one before)
    return { lat0, lng0, kx, step, length, marks: at.map(i => cum[i]), pts };
  }

  // The point after s metres, between the two samples around it. Samples are `step` apart, so a distance is a position.
  function xy(path, s) {
    const m = path.pts.length - 1, f = clamp(s, 0, path.length) / path.step, i = Math.min(m - 1, Math.floor(f));
    const a = path.pts[i], b = path.pts[i + 1], u = i === m - 1 ? clamp((clamp(s, 0, path.length) - i * path.step) / (path.length - i * path.step || 1), 0, 1) : f - i;
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, alt: a.alt + (b.alt - a.alt) * u };
  }
  const bearingXY = (a, b) => (Math.atan2(b.x - a.x, b.y - a.y) * 180 / Math.PI + 360) % 360;
  const SPAN = 60;
  function heading(path, s) {
    return bearingXY(xy(path, Math.max(0, s - SPAN)), xy(path, Math.min(path.length, s + SPAN)));
  }
  function at(path, s) {
    const p = xy(path, s);
    return { lat: path.lat0 + p.y / M_LAT, lng: path.lng0 + p.x / path.kx, alt: p.alt, heading: heading(path, s) };
  }
  // Lean into a turn: the heading's rate of change (degrees a second at this speed), a fraction of it, limited.
  function bank(path, s, speed, max = 14) {
    const ds = 80, turn = angleDiff(heading(path, Math.min(path.length, s + ds)), heading(path, Math.max(0, s - ds)));
    const span = Math.min(path.length, s + ds) - Math.max(0, s - ds);
    if (span <= 0) return 0;
    const rate = turn / (span / Math.max(1, speed)); // degrees a second
    return clamp(rate * 0.9, -max, max);
  }

  return { build, at, bank, angleDiff, metres };
});
