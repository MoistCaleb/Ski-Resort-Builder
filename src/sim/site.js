// Laying out the base: a new resort starts with you placing the ticket office (in the
// base area, where every guest buys a ticket), then the parking lot, with room to
// grow, and then the access road from the lot out to the edge of the map. Pure logic
// on a World.

import { fromUV, toUV, autoRoad, distToPolyline, footprint, roadGate, smoothRoad } from './town.js';
import { LOT_DEPTH, PARKING_TIERS, lotRect } from './transport.js';

export const OFFICE = { w: 5, d: 4 };
/** Half the size of the biggest lodge, so it can always be upgraded in place. */
const LODGE_HALF = 7;

function lodgeRect(terrain, pad = 0) {
  const c = toUV(terrain.base.lodge.x, terrain.base.lodge.z);
  return { u0: c.u - LODGE_HALF - pad, u1: c.u + LODGE_HALF + pad, v0: c.v - LODGE_HALF - pad, v1: c.v + LODGE_HALF + pad };
}

function snap(x, z) {
  const p = toUV(x, z);
  return fromUV(Math.round(p.u), Math.round(p.v));
}

export function officeRect(office, pad = 0) {
  const c = toUV(office.x, office.z);
  return { u0: c.u - OFFICE.d / 2 - pad, u1: c.u + OFFICE.d / 2 + pad, v0: c.v - OFFICE.w / 2 - pad, v1: c.v + OFFICE.w / 2 + pad };
}

/** Where guests walk to buy their ticket: just in front of the office. */
export function officeDoor(terrain) {
  const o = terrain.base.office;
  const c = toUV(o.x, o.z);
  return fromUV(c.u + OFFICE.d / 2 + 1, c.v);
}

/** The ticket office for worlds that skip the setup (tests, old saves, quick starts). */
export function defaultOffice(terrain) {
  const L = terrain.base.lodge;
  const c = toUV(L.x, L.z);
  const p = fromUV(c.u + 2, c.v + 11);
  return { x: p.x, z: p.z, y: terrain.heightAt(p.x, p.z) };
}

function rectSamples(r, step = 2) {
  const out = [];
  for (let u = r.u0; u <= r.u1 + 1e-6; u += Math.max(0.5, (r.u1 - r.u0) / Math.ceil((r.u1 - r.u0) / step))) {
    for (let v = r.v0; v <= r.v1 + 1e-6; v += Math.max(0.5, (r.v1 - r.v0) / Math.ceil((r.v1 - r.v0) / step))) out.push(fromUV(u, v));
  }
  return out;
}

function overlaps(a, b) {
  return a.u0 < b.u1 && b.u0 < a.u1 && a.v0 < b.v1 && b.v0 < a.v1;
}

function inside(r, x, z) {
  const p = toUV(x, z);
  return p.u >= r.u0 && p.u <= r.u1 && p.v >= r.v0 && p.v <= r.v1;
}

function stationIn(world, r) {
  for (const lift of world.lifts.values()) {
    for (const st of [lift.bottom, ...(lift.stops || [])]) if (inside(r, st.x, st.z)) return lift;
  }
  return null;
}

/** Can the ticket office go at p? {ok, error?, x, z, y} */
export function planOffice(world, p) {
  const t = world.terrain;
  const spot = snap(p.x, p.z);
  const r = officeRect(spot);
  for (const q of rectSamples(r, 1.5)) {
    if (!t.isBaseArea(q.x, q.z)) return { ok: false, ...spot, error: 'The ticket office goes in the base area (shaded), where guests can walk to the lifts.' };
    if (t.slopeAt(q.x, q.z) > 12) return { ok: false, ...spot, error: 'Too steep here. Find flatter ground.' };
  }
  if (overlaps(officeRect(spot, 1), lodgeRect(t))) return { ok: false, ...spot, error: 'Too close to the lodge.' };
  if (!world.setup && overlaps(r, lotRect(t, PARKING_TIERS.length - 1, 1.5))) return { ok: false, ...spot, error: 'That’s where the parking lot goes.' };
  const lift = stationIn(world, officeRect(spot, 2));
  if (lift) return { ok: false, ...spot, error: `Too close to ${lift.name}’s station.` };
  return { ok: true, ...spot, y: t.heightAt(spot.x, spot.z) };
}

/**
 * Can the parking lot go at p? It must sit in the base area, with flat ground on both
 * sides to grow into, and a road out that misses the lodge and the ticket office.
 */
export function planParking(world, p) {
  const t = world.terrain;
  const spot = snap(p.x, p.z);
  const where = { x: spot.x, z: spot.z };
  const fake = { base: { ...t.base, parking: where }, size: t.size, heightAt: (x, z) => t.heightAt(x, z) };
  if (!t.isBaseArea(spot.x, spot.z)) return { ok: false, ...spot, error: 'The parking lot goes in the base area (shaded), so guests can walk from their cars.' };
  const reserve = lotRect(fake, PARKING_TIERS.length - 1, 1);
  for (const q of rectSamples(reserve, 2)) {
    if (!t.inBounds(q.x, q.z, 3)) return { ok: false, ...spot, error: 'Too close to the edge of the map: the lot needs room to grow.' };
    if (!(t.isBaseArea(q.x, q.z) || t.isTownLand(q.x, q.z)) || t.slopeAt(q.x, q.z) > 9) {
      return { ok: false, ...spot, error: 'Not flat enough: the lot needs level ground, with room to grow to both sides.' };
    }
  }
  const office = t.base.office;
  if (office && overlaps(reserve, officeRect(office, 1.5))) return { ok: false, ...spot, error: 'Too close to the ticket office: leave room for the lot to grow.' };
  if (overlaps(reserve, lodgeRect(t, 1))) return { ok: false, ...spot, error: 'Too close to the lodge: leave room for the lot to grow.' };
  const lift = stationIn(world, reserve);
  if (lift) return { ok: false, ...spot, error: `${lift.name}’s station is in the way.` };
  for (const b of world.town?.values() || []) {
    if (inside(lotRect(fake, PARKING_TIERS.length - 1, 5), b.x, b.z)) return { ok: false, ...spot, error: `${b.name} is in the way.` };
  }
  const gate = roadGate(fake);
  for (let k = 0; k <= 4; k++) {
    const x = gate[0].x + ((gate[1].x - gate[0].x) * k) / 4;
    const z = gate[0].z + ((gate[1].z - gate[0].z) * k) / 4;
    if (!t.inBounds(x, z, 1) || t.slopeAt(x, z) > ROAD_SLOPE) return { ok: false, ...spot, error: 'No room for the road to leave the lot on the valley side.' };
    if (office && inside(officeRect(office, 2), x, z)) return { ok: false, ...spot, error: 'The ticket office is in the way of the lot’s gate.' };
    if (inside(lodgeRect(t, 1.5), x, z)) return { ok: false, ...spot, error: 'The lodge is in the way of the lot’s gate.' };
  }
  return { ok: true, ...spot, y: t.heightAt(spot.x, spot.z), gate };
}

// ---------------------------------------------------------------- the access road

/** Steepest ground a road can climb, in degrees. */
export const ROAD_SLOPE = 14;
/** A tap this close to the map edge ends the road on the edge. */
export const EDGE_SNAP = 10;
const MIN_LEG = 3;

/** If p is near the map edge, the point on the edge the road would run out to. */
export function roadEdge(terrain, p) {
  const S = terrain.size;
  const gaps = [
    { d: p.x, q: { x: 0.5, z: p.z } },
    { d: p.z, q: { x: p.x, z: 0.5 } },
    { d: S - p.x, q: { x: S - 0.5, z: p.z } },
    { d: S - p.z, q: { x: p.x, z: S - 0.5 } },
  ].sort((a, b) => a.d - b.d);
  if (gaps[0].d > EDGE_SNAP) return null;
  const q = gaps[0].q;
  return { x: Math.min(S - 0.5, Math.max(0.5, q.x)), z: Math.min(S - 0.5, Math.max(0.5, q.z)) };
}

/** What's in the way of a road along these points (after the first `skip` units), or null. */
function roadBlocker(world, pts, skip = 0) {
  const t = world.terrain;
  const office = t.base.office;
  const lot = lotRect(t, PARKING_TIERS.length - 1, 0.5);
  const stations = [];
  for (const lift of world.lifts.values()) for (const st of [lift.bottom, ...(lift.stops || [])]) stations.push({ st, lift });
  let walked = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / 1.2));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const d = walked + (len * k) / n;
      if (d < skip) continue;
      const x = a.x + ((b.x - a.x) * k) / n;
      const z = a.z + ((b.z - a.z) * k) / n;
      if (!t.inBounds(x, z)) return 'The road has to stay on the map.';
      if (t.slopeAt(x, z) > ROAD_SLOPE) return 'Too steep for a road here. Keep it on the flatter valley floor.';
      if (inside(lodgeRect(t, 1.5), x, z)) return 'The road can’t run through the lodge.';
      if (office && inside(officeRect(office, 2), x, z)) return 'The road can’t run through the ticket office.';
      if (d > 1 && inside(lot, x, z)) return 'The road can’t cut back across the parking lot.';
      for (const { st, lift } of stations) if (Math.hypot(x - st.x, z - st.z) < 4) return `${lift.name}’s station is in the way.`;
      for (const b of world.town?.values() || []) if (inside(footprint(b, 2), x, z)) return `${b.name} is in the way.`;
    }
    walked += len;
  }
  return null;
}

/**
 * Plan the next stretch of road: from the end of the waypoints laid so far (`pts`, after
 * the lot's gate) to the tapped point p. A tap near the map edge finishes the road there.
 * {ok, error?, a, b, done, road?}  road is the whole smoothed road once it's done.
 */
export function planRoadLeg(world, pts, p) {
  const t = world.terrain;
  const line = [...roadGate(t), ...pts];
  const a = line[line.length - 1];
  const edge = roadEdge(t, p);
  const b = edge || { x: p.x, z: p.z };
  const res = { a, b, done: !!edge };
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  if (len < MIN_LEG) return { ...res, ok: false, error: 'Tap a little further along.' };
  const block = roadBlocker(world, [a, b]);
  if (block) return { ...res, ok: false, error: block };
  // Don't double back over the road already laid.
  const earlier = line.slice(0, -1);
  if (earlier.length >= 2) {
    for (let k = 1; k <= Math.ceil(len / 1.5); k++) {
      const f = k / Math.ceil(len / 1.5);
      const x = a.x + (b.x - a.x) * f;
      const z = a.z + (b.z - a.z) * f;
      if (Math.hypot(x - a.x, z - a.z) > 4 && distToPolyline(earlier, x, z) < 4) return { ...res, ok: false, error: 'The road would cross itself.' };
    }
  }
  if (!edge) return { ...res, ok: true };
  const road = smoothRoad([...line, b]);
  const smoothBlock = roadBlocker(world, road);
  if (smoothBlock) return { ...res, ok: false, error: `${smoothBlock} (Rounding the bends takes it a bit wide: try a wider turn.)` };
  return { ...res, ok: true, road };
}

/** Is the waypoint line `pts` (gate excluded, ending on the edge) a road that works? */
export function checkRoad(world, pts) {
  const t = world.terrain;
  if (!pts?.length) return { ok: false, error: 'Draw the road out to the edge of the map first.' };
  const end = pts[pts.length - 1];
  const edge = roadEdge(t, end);
  if (!edge || Math.hypot(edge.x - end.x, edge.z - end.z) > 0.01) return { ok: false, error: 'The road has to reach the edge of the map.' };
  const road = smoothRoad([...roadGate(t), ...pts]);
  const block = roadBlocker(world, road);
  return block ? { ok: false, error: block } : { ok: true, road };
}

/** The road the game would lay itself, if it works here: {ok, road}. */
export function suggestedRoad(world) {
  const road = autoRoad(world.terrain);
  const block = roadBlocker(world, road);
  return { ok: !block, error: block, road };
}

export { LOT_DEPTH };
