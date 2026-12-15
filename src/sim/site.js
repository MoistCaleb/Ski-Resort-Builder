// Laying out the base: a new resort starts with you placing the ticket office (in the
// base area, where every guest buys a ticket) and then the parking lot, with room to
// grow and a road out to the edge of the map. Pure logic on a World.

import { fromUV, toUV, roadPoints, distToPolyline } from './town.js';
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
  const L = t.base.lodge;
  if (overlaps(reserve, lodgeRect(t, 1))) return { ok: false, ...spot, error: 'Too close to the lodge: leave room for the lot to grow.' };
  const lift = stationIn(world, reserve);
  if (lift) return { ok: false, ...spot, error: `${lift.name}’s station is in the way.` };
  for (const b of world.town?.values() || []) {
    if (inside(lotRect(fake, PARKING_TIERS.length - 1, 5), b.x, b.z)) return { ok: false, ...spot, error: `${b.name} is in the way.` };
  }
  const road = roadPoints(fake);
  if (distToPolyline(road, L.x, L.z) < 7) return { ok: false, ...spot, error: 'The road out would run through the lodge.' };
  if (office && distToPolyline(road, office.x, office.z) < 5) return { ok: false, ...spot, error: 'The road out would run through the ticket office.' };
  return { ok: true, ...spot, y: t.heightAt(spot.x, spot.z), road };
}

export { LOT_DEPTH };
