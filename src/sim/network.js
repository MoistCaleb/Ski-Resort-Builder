// Lifts and trails: geometry, difficulty rating and validation.

import { METERS_PER_UNIT } from './terrain.js';

export const DIFFICULTIES = [
  { id: 0, key: 'green', name: 'Green', label: 'Easiest', color: '#3aa356', maxSlope: 14 },
  { id: 1, key: 'blue', name: 'Blue', label: 'More difficult', color: '#2f6fd6', maxSlope: 23 },
  { id: 2, key: 'black', name: 'Black', label: 'Most difficult', color: '#1d1f24', maxSlope: 31 },
  { id: 3, key: 'double', name: 'Double black', label: 'Experts only', color: '#1d1f24', maxSlope: Infinity },
];

export const TRAIL_WIDTH = 4.2;
export const TRAIL_SPACING = 1; // world units between trail points
const SUSTAINED_WINDOW = 6; // units of trail used to measure "sustained" pitch
const SNAP_LIFT = 4.5;
const SNAP_TRAIL = 3.2;

export const LIFT_TYPES = {
  double: {
    gauge: 1.8, // distance between the up and down cables
    color: '#e03c31',
    name: 'Double chair',
    seats: 2,
    speed: 2.6, // world units per second
    chairSpacing: 5,
    towerSpacing: 13,
    towerHeight: 4.5,
    minClearance: 2,
    minLength: 12,
    maxLength: 190,
  },
  quad: {
    gauge: 2.8, // distance between the up and down cables
    color: '#2f8f9d',
    name: 'Quad chair',
    seats: 4,
    speed: 2.6,
    chairSpacing: 5,
    towerSpacing: 13,
    towerHeight: 4.5,
    minClearance: 2,
    minLength: 12,
    maxLength: 190,
  },
  hsquad: {
    gauge: 2.8, // distance between the up and down cables
    color: '#e0a42c',
    name: 'High-speed quad',
    seats: 4,
    speed: 4.4,
    chairSpacing: 6,
    towerSpacing: 13,
    towerHeight: 4.5,
    minClearance: 2,
    minLength: 12,
    maxLength: 190,
  },
  gondola: {
    gauge: 3.2, // distance between the up and down cables
    color: '#33457a',
    name: 'Gondola',
    seats: 8,
    speed: 4.6,
    chairSpacing: 9,
    towerSpacing: 13,
    towerHeight: 4.5,
    minClearance: 2,
    minLength: 12,
    maxLength: 190,
    enclosed: true,
  },
};

export function difficultyForSlope(deg) {
  for (const d of DIFFICULTIES) if (deg < d.maxSlope) return d.id;
  return DIFFICULTIES.length - 1;
}

export function slopeDegrees(drop, distance) {
  return (Math.atan2(drop, Math.max(distance, 1e-6)) * 180) / Math.PI;
}

/** Evenly resample a polyline of {x, z} at `spacing` units. */
export function resample(points, spacing = TRAIL_SPACING) {
  if (points.length === 0) return [];
  const out = [{ x: points[0].x, z: points[0].z }];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-9) continue;
    let d = spacing - carry;
    while (d <= len) {
      const t = d / len;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      d += spacing;
    }
    carry = len - (d - spacing);
  }
  const last = points[points.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.z - tail.z) > spacing * 0.3) out.push({ x: last.x, z: last.z });
  return out;
}

/** Light smoothing so finger wobble doesn't create jagged trails. */
export function smooth(points, passes = 2) {
  let pts = points;
  for (let p = 0; p < passes; p++) {
    const next = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      next.push({
        x: (pts[i - 1].x + pts[i].x * 2 + pts[i + 1].x) / 4,
        z: (pts[i - 1].z + pts[i].z * 2 + pts[i + 1].z) / 4,
      });
    }
    if (pts.length > 1) next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts;
}

/** Add heights and cumulative distance to a resampled path. */
export function buildPath(terrain, points) {
  const pts = points.map((p) => ({ x: p.x, z: p.z, y: terrain.heightAt(p.x, p.z), s: 0 }));
  for (let i = 1; i < pts.length; i++) {
    pts[i].s = pts[i - 1].s + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  }
  return pts;
}

/** Per-point pitch in degrees (for coloring a trail preview by steepness). */
export function localSlopes(path) {
  const half = SUSTAINED_WINDOW / 2;
  return path.map((p, i) => {
    let a = i;
    let b = i;
    while (a > 0 && p.s - path[a].s < half) a--;
    while (b < path.length - 1 && path[b].s - p.s < half) b++;
    if (a === b) return 0;
    return slopeDegrees(path[a].y - path[b].y, path[b].s - path[a].s);
  });
}

/**
 * Rate a trail. Difficulty comes from the steepest sustained pitch measured
 * along the line the skier actually follows, so a traverse makes a run easier.
 */
export function rateTrail(path) {
  let maxSlope = 0;
  let j = 0;
  for (let i = 0; i < path.length; i++) {
    while (j < path.length - 1 && path[j].s - path[i].s < SUSTAINED_WINDOW) j++;
    const dist = path[j].s - path[i].s;
    if (dist < SUSTAINED_WINDOW * 0.6) break;
    maxSlope = Math.max(maxSlope, slopeDegrees(path[i].y - path[j].y, dist));
  }
  const length = path.length ? path[path.length - 1].s : 0;
  const vertical = path.length ? path[0].y - path[path.length - 1].y : 0;
  return {
    difficulty: difficultyForSlope(maxSlope),
    maxSlope,
    avgSlope: slopeDegrees(vertical, length),
    length,
    vertical,
    lengthMeters: length * METERS_PER_UNIT,
    verticalMeters: vertical * METERS_PER_UNIT,
  };
}

/** Closest point on a polyline path to (x, z): {dist, s, index, x, z}. */
export function closestOnPath(path, x, z) {
  let best = { dist: Infinity, s: 0, index: 0, x: 0, z: 0 };
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    let t = len2 > 0 ? ((x - a.x) * dx + (z - a.z) * dz) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.dist) best = { dist: d, s: a.s + (b.s - a.s) * t, index: i, x: px, z: pz };
  }
  if (path.length === 1) {
    best = { dist: Math.hypot(x - path[0].x, z - path[0].z), s: 0, index: 0, x: path[0].x, z: path[0].z };
  }
  return best;
}

/** Point on a path at distance s: {x, y, z, dirX, dirZ, index}. */
export function pointAt(path, s) {
  if (s <= 0) return withDir(path, 0, 0);
  const last = path.length - 1;
  if (s >= path[last].s) return withDir(path, last - 1, 1);
  // Binary search for the segment.
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (path[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const seg = path[lo + 1].s - path[lo].s;
  return withDir(path, lo, seg > 0 ? (s - path[lo].s) / seg : 0);
}

function withDir(path, i, t) {
  i = Math.max(0, Math.min(path.length - 2, i));
  const a = path[i];
  const b = path[i + 1] || a;
  let dx = b.x - a.x;
  let dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    dirX: dx,
    dirZ: dz,
    index: i,
  };
}

/**
 * Plan a lift between two taps. The lower point becomes the bottom station.
 * Returns {ok, error?, lift?} where lift holds the geometry (no id yet).
 */
export function planLift(terrain, a, b, type = 'double', stationDs = []) {
  const spec = LIFT_TYPES[type];
  let bottom = { x: a.x, z: a.z };
  let top = { x: b.x, z: b.z };
  if (terrain.heightAt(bottom.x, bottom.z) > terrain.heightAt(top.x, top.z)) [bottom, top] = [top, bottom];
  bottom.y = terrain.heightAt(bottom.x, bottom.z);
  top.y = terrain.heightAt(top.x, top.z);

  const length = Math.hypot(top.x - bottom.x, top.z - bottom.z);
  const vertical = top.y - bottom.y;
  if (!terrain.inBounds(bottom.x, bottom.z, 2) || !terrain.inBounds(top.x, top.z, 2)) {
    return { ok: false, error: 'Stations must be inside the map.' };
  }
  if (length < spec.minLength) return { ok: false, error: 'This lift is too short.' };
  if (length > spec.maxLength) return { ok: false, error: 'This lift is too long. Try a shorter line.' };
  if (vertical < 4) return { ok: false, error: 'The top station needs to be higher than the bottom.' };
  if (terrain.slopeAt(bottom.x, bottom.z) > 34 || terrain.slopeAt(top.x, top.z) > 34) {
    return { ok: false, error: 'A station is on ground that is too steep.' };
  }

  const towers = placeTowers(terrain, bottom, top, spec, stationDs);
  const dirX = (top.x - bottom.x) / length;
  const dirZ = (top.z - bottom.z) / length;
  const cableLength = cableLengthOf(towers);
  return {
    ok: true,
    lift: {
      type,
      bottom,
      top,
      dirX,
      dirZ,
      length,
      vertical,
      towers,
      cableLength,
      rideSeconds: cableLength / spec.speed,
      capacityPerHour: Math.round((3600 * spec.speed * spec.seats) / spec.chairSpacing),
      lengthMeters: length * METERS_PER_UNIT,
      verticalMeters: vertical * METERS_PER_UNIT,
    },
  };
}

/** Towers along a lift line, adding extra ones where the cable would hit the ground. */
function placeTowers(terrain, bottom, top, spec, stationDs = []) {
  const length = Math.hypot(top.x - bottom.x, top.z - bottom.z);
  const at = (d) => {
    const t = d / length;
    const x = bottom.x + (top.x - bottom.x) * t;
    const z = bottom.z + (top.z - bottom.z) * t;
    return { d, x, z, ground: terrain.heightAt(x, z) };
  };
  const stationHeight = 3;
  // Mid-stations are fixed points; regular towers fill the spans between stations.
  const fixed = [0, ...stationDs, length];
  const ds = [...fixed];
  for (let f = 0; f < fixed.length - 1; f++) {
    const span = fixed[f + 1] - fixed[f];
    const count = Math.max(0, Math.round(span / spec.towerSpacing) - 1);
    for (let k = 1; k <= count; k++) ds.push(fixed[f] + (span * k) / (count + 1));
  }
  ds.sort((p, q) => p - q);
  const stationSet = new Set(fixed);

  const make = (list) =>
    list.map((d) => {
      const p = at(d);
      const isStation = stationSet.has(d);
      return { ...p, height: isStation ? stationHeight : spec.towerHeight, y: p.ground + (isStation ? stationHeight : spec.towerHeight) };
    });

  let towers = make(ds);
  for (let iter = 0; iter < 30; iter++) {
    let worst = null;
    for (let i = 0; i < towers.length - 1; i++) {
      const a = towers[i];
      const b = towers[i + 1];
      for (let d = a.d + 0.5; d < b.d; d += 0.5) {
        const p = at(d);
        const cable = a.y + ((b.y - a.y) * (d - a.d)) / (b.d - a.d);
        const gap = cable - p.ground;
        if (gap < spec.minClearance && (!worst || gap < worst.gap)) worst = { d, gap, i };
      }
    }
    if (!worst) break;
    const next = towers.map((t) => t.d);
    // Split the problem span with a new tower, or raise the nearest tower if too close.
    const a = towers[worst.i];
    const b = towers[worst.i + 1];
    if (worst.d - a.d > 3 && b.d - worst.d > 3) {
      next.push(worst.d);
      next.sort((p, q) => p - q);
      towers = make(next);
    } else {
      const k = worst.d - a.d < b.d - worst.d ? worst.i : worst.i + 1;
      towers[k].height += 1.5;
      towers[k].y += 1.5;
    }
  }
  return towers;
}

function cableLengthOf(towers) {
  let len = 0;
  for (let i = 1; i < towers.length; i++) {
    const a = towers[i - 1];
    const b = towers[i];
    len += Math.hypot(b.d - a.d, b.y - a.y);
  }
  return len;
}

/** Position along the cable: f in 0..1 from bottom to top. */
export function cablePoint(lift, f) {
  const towers = lift.towers;
  const d = Math.max(0, Math.min(1, f)) * lift.length;
  let i = 0;
  while (i < towers.length - 2 && towers[i + 1].d < d) i++;
  const a = towers[i];
  const b = towers[i + 1];
  const t = b.d > a.d ? (d - a.d) / (b.d - a.d) : 0;
  // A little sag between towers.
  const sag = Math.sin(Math.PI * t) * Math.min(1.2, (b.d - a.d) * 0.04);
  return {
    x: lift.bottom.x + lift.dirX * d,
    z: lift.bottom.z + lift.dirZ * d,
    y: a.y + (b.y - a.y) * t - sag,
  };
}

export const SNAP = { lift: SNAP_LIFT, trail: SNAP_TRAIL };
