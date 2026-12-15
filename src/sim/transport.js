// Getting guests to the mountain: the parking lot and bus lines. Most guests drive,
// and a full lot turns the late arrivals around. Expanding the lot makes room;
// bus lines bring guests who need no parking at all, and draw a few more.
// Pure logic on a World.

import { fromUV, roadPoints, toUV } from './town.js';

/** Guests per car, on average. */
export const GUESTS_PER_CAR = 2.5;
/** Depth of the lot (toward the camera); it grows sideways as it expands. */
export const LOT_DEPTH = 10;

export const PARKING_TIERS = [
  { name: 'Gravel lot', spaces: 60, w: 14, upkeep: 0 },
  { name: 'Paved lot', spaces: 120, w: 22, upkeep: 30, cost: 10000, blurb: 'Paved and lined, half as wide again.' },
  { name: 'Big lot', spaces: 180, w: 32, upkeep: 60, cost: 22000, milestone: 'guests_100', blurb: 'Stretches along the base area.' },
  {
    name: 'Parking garage',
    spaces: 300,
    w: 32,
    decks: 2,
    upkeep: 150,
    cost: 55000,
    research: 'garage',
    summerOnly: true,
    blurb: 'A second deck over the big lot.',
  },
];
export const MAX_LOT_W = PARKING_TIERS[PARKING_TIERS.length - 1].w;

export const BUS_LINES = {
  shuttle: {
    name: 'Valley shuttle',
    seats: 60,
    demand: 0.05,
    cost: 6000,
    daily: 250,
    research: 'transit',
    color: '#3f8f5a',
    blurb: 'A shuttle from the villages down the valley.',
  },
  coach: {
    name: 'City coach',
    seats: 150,
    demand: 0.08,
    cost: 15000,
    daily: 500,
    research: 'transit',
    milestone: 'first_season',
    color: '#2c6bd6',
    blurb: 'Coaches from the city, morning and evening.',
  },
  airport: {
    name: 'Airport express',
    seats: 220,
    demand: 0.12,
    cost: 30000,
    daily: 900,
    research: 'transit',
    milestone: 'stars_4',
    color: '#e5484d',
    blurb: 'Brings guests from far away, straight off their flights.',
  },
};
export const BUS_ORDER = ['shuttle', 'coach', 'airport'];

/** Share of guests who'd take the bus anyway, when there's room on board. */
const BUS_SHARE = 0.3;

// ---------------------------------------------------------------- parking

export function parkingTier(world) {
  return PARKING_TIERS[world.parking?.tier || 0];
}

/** Guests the lot can take in a day (they stay all day, so a space isn't reused). */
export function parkingCapacity(world) {
  return Math.round(parkingTier(world).spaces * GUESTS_PER_CAR);
}

/** The lot's rectangle in the rotated frame, for a tier (default: the current one). */
export function lotRect(terrain, tier, pad = 0) {
  const c = toUV(terrain.base.parking.x, terrain.base.parking.z);
  const w = PARKING_TIERS[tier].w;
  return { u0: c.u - LOT_DEPTH / 2 - pad, u1: c.u + LOT_DEPTH / 2 + pad, v0: c.v - w / 2 - pad, v1: c.v + w / 2 + pad };
}

export function inRect(r, x, z) {
  const p = toUV(x, z);
  return p.u >= r.u0 && p.u <= r.u1 && p.v >= r.v0 && p.v <= r.v1;
}

/** Ground the lot may grow into: kept free of town buildings. */
export function lotReserve(terrain) {
  return lotRect(terrain, PARKING_TIERS.length - 1, 1);
}

/** What's in the way of growing the lot to `tier`, or null. */
export function lotBlocker(world, tier) {
  const r = lotRect(world.terrain, tier, 1);
  for (const lift of world.lifts.values()) {
    for (const st of [lift.bottom, ...(lift.stops || [])]) {
      if (inRect(r, st.x, st.z)) return `${lift.name}’s station is where the lot would go`;
    }
  }
  for (const b of world.town?.values() || []) {
    const c = toUV(b.x, b.z);
    if (c.u > r.u0 - 6 && c.u < r.u1 + 6 && c.v > r.v0 - 6 && c.v < r.v1 + 6 && inRect(lotRect(world.terrain, tier, 4), b.x, b.z)) {
      return `${b.name} is where the lot would go`;
    }
  }
  return null;
}

/** A spot for a car arrival to step out at: somewhere along the lot. */
export function carSpot(world, rng) {
  const t = world.terrain;
  const c = toUV(t.base.parking.x, t.base.parking.z);
  const w = parkingTier(world).w;
  return fromUV(c.u + rng.range(-3, 3), c.v + rng.range(-w / 2 + 1.5, w / 2 - 1.5));
}

// ---------------------------------------------------------------- buses

/** The start of the road and its direction out, for the bus stop. */
function roadStart(terrain) {
  const road = terrain._busRoad || (terrain._busRoad = roadPoints(terrain));
  const a = road[0];
  const b = road[1];
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { x: a.x, z: a.z, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
}

/** The bus stop: beside the road where it meets the lot. */
export function busStop(terrain) {
  const r = roadStart(terrain);
  // Off to the left of the way out, clear of the bay.
  return { x: r.x + r.dx * 2.8 - r.dz * 4.4, z: r.z + r.dz * 2.8 + r.dx * 4.4 };
}

/** Where buses pull in: the start of the road. */
export function busBay(terrain) {
  const r = roadStart(terrain);
  return { x: r.x + r.dx * 3.5 - r.dz * 0.9, z: r.z + r.dz * 3.5 + r.dx * 0.9, heading: Math.atan2(-r.dx, -r.dz) };
}

export function busRunning(world) {
  return BUS_ORDER.filter((id) => world.buses?.[id]?.on);
}

/** Seats into the resort today. */
export function busSeats(world) {
  let n = 0;
  for (const id of busRunning(world)) n += BUS_LINES[id].seats;
  return n;
}

/** Extra guests bus lines draw (as a fraction of the day's demand). */
export function busDemand(world) {
  let d = 0;
  for (const id of busRunning(world)) d += BUS_LINES[id].demand;
  return d;
}

export function busDailyCost(world) {
  let n = 0;
  for (const id of busRunning(world)) n += BUS_LINES[id].daily;
  return n;
}

/**
 * How many of today's `guests` come by bus: some always prefer it, and when the lot
 * would overflow, the overflow rides the bus if there are seats.
 */
export function busRiders(world, guests) {
  const seats = busSeats(world);
  if (!seats) return 0;
  const overflow = guests - parkingCapacity(world);
  return Math.min(seats, Math.max(Math.round(guests * BUS_SHARE), overflow));
}

/** Morning arrival times for a line (minutes), staggered between lines. */
export function busArrivals(lineIndex) {
  const out = [];
  for (let j = 0; j < 5; j++) out.push(8 * 60 + 30 + lineIndex * 12 + j * 50);
  return out;
}

/** Afternoon departures. */
export function busDepartures(lineIndex) {
  const out = [];
  for (let j = 0; j < 3; j++) out.push(16 * 60 + lineIndex * 12 + j * 40);
  return out;
}

const DRIVE = 14;
const DWELL = 6;

/**
 * Where a line's bus is at `minutes`, or null when it's off the map.
 * Returns {x, z, heading} on the road's ground plane.
 */
export function busPose(terrain, lineIndex, minutes) {
  let leg = null;
  for (const t of busArrivals(lineIndex)) {
    if (minutes >= t - DRIVE && minutes < t) leg = { dir: 1, f: (minutes - (t - DRIVE)) / DRIVE };
    else if (minutes >= t && minutes < t + DWELL) leg = { dir: 0 };
    else if (minutes >= t + DWELL && minutes < t + DWELL + DRIVE) leg = { dir: -1, f: (minutes - t - DWELL) / DRIVE };
  }
  for (const t of busDepartures(lineIndex)) {
    if (minutes >= t - DWELL - DRIVE && minutes < t - DWELL) leg = { dir: 1, f: (minutes - (t - DWELL - DRIVE)) / DRIVE };
    else if (minutes >= t - DWELL && minutes < t) leg = { dir: 0 };
    else if (minutes >= t && minutes < t + DRIVE) leg = { dir: -1, f: (minutes - t) / DRIVE };
  }
  if (!leg) return null;
  const road = terrain._busRoad || (terrain._busRoad = roadPoints(terrain));
  if (leg.dir === 0) {
    const bay = busBay(terrain);
    return { x: bay.x, z: bay.z, heading: bay.heading, parked: true };
  }
  // Ease in and out so the bus slows down at the stop.
  const e = leg.dir === 1 ? 1 - (1 - leg.f) ** 2 : leg.f * leg.f;
  // Distance along the road from the far end (inbound) or from the stop (outbound).
  const along = leg.dir === 1 ? 1 - e : e;
  const p = pointOn(road, along);
  // Keep right: inbound and outbound buses use opposite sides of the road.
  const side = leg.dir === 1 ? 0.9 : -0.9;
  const heading = leg.dir === 1 ? p.heading + Math.PI : p.heading;
  return { x: p.x + Math.cos(p.heading) * side, z: p.z - Math.sin(p.heading) * side, heading };
}

/** A point a fraction of the way along a polyline, with the heading of travel (start → end). */
function pointOn(pts, f) {
  let total = 0;
  const seg = [];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    seg.push(d);
    total += d;
  }
  let target = Math.max(0, Math.min(1, f)) * total;
  for (let i = 1; i < pts.length; i++) {
    const d = seg[i - 1];
    if (target <= d || i === pts.length - 1) {
      const a = pts[i - 1];
      const b = pts[i];
      const k = d ? Math.min(1, target / d) : 0;
      return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, heading: Math.atan2(b.x - a.x, b.z - a.z) };
    }
    target -= d;
  }
  const last = pts[pts.length - 1];
  return { x: last.x, z: last.z, heading: 0 };
}
