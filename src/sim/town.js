// The ski town in the valley below the base: staff housing, shops, food, après and
// lodging. Buildings are placed on the open valley floor (town land), facing the camera
// like the parking lot. Pure logic: placement rules, costs and what each building does.

import { lotReserve } from './transport.js';

export const BUILDINGS = {
  cabin: {
    name: 'Staff cabin',
    group: 'Housing',
    w: 6,
    d: 6,
    cost: 6000,
    upkeep: 40,
    beds: 4,
    blurb: 'Beds for 4 staff.',
  },
  dorm: {
    name: 'Staff dorm',
    group: 'Housing',
    w: 10,
    d: 7,
    cost: 15000,
    upkeep: 110,
    beds: 12,
    blurb: 'Beds for 12 staff. Cheaper per bed than cabins.',
  },
  rental: {
    name: 'Rental shop',
    group: 'Shops',
    w: 6,
    d: 6,
    cost: 9000,
    upkeep: 60,
    staff: 1,
    spend: 25,
    blurb: 'Beginners rent their gear here (about $25 a day) and have a happier first run.',
  },
  school: {
    name: 'Ski school',
    group: 'Shops',
    w: 9,
    d: 7,
    cost: 14000,
    upkeep: 90,
    spend: 60,
    blurb: 'Lessons (about $60): beginners get better much faster. Hire instructors to teach.',
  },
  cafe: {
    name: 'Café',
    group: 'Food & fun',
    w: 6,
    d: 6,
    cost: 10000,
    upkeep: 70,
    staff: 1,
    seats: 20,
    spend: 14,
    blurb: '20 more lunch seats, for when the lodge is full.',
  },
  bar: {
    name: 'Après bar',
    group: 'Food & fun',
    w: 7,
    d: 6,
    cost: 12000,
    upkeep: 80,
    staff: 1,
    spend: 18,
    blurb: 'Guests unwind after skiing (about $18 each) and leave happier.',
  },
  rink: {
    name: 'Ice rink',
    group: 'Food & fun',
    w: 12,
    d: 9,
    cost: 18000,
    upkeep: 100,
    staff: 1,
    spend: 12,
    demand: 0.06,
    summerOnly: true,
    blurb: 'An evening skate after skiing. Guests leave happier, and word gets around: more visitors.',
  },
  inn: {
    name: 'Inn',
    group: 'Lodging',
    w: 12,
    d: 8,
    cost: 30000,
    upkeep: 200,
    staff: 2,
    rooms: 16,
    spend: 90,
    milestone: 'guests_100',
    summerOnly: true,
    blurb: '16 rooms at about $90 a night, on top of the ski day. Guests stay in summer too.',
  },
};

export const BUILDING_ORDER = ['cabin', 'dorm', 'rental', 'school', 'cafe', 'bar', 'rink', 'inn'];

/** Service staff the lodge needs at each tier (the warming hut is self-serve). */
export const LODGE_STAFF = [0, 1, 3];

/** How far apart buildings stay, and from the road. */
const GAP = 1.5;
const ROAD_CLEAR = 1.8 + 1.2;

const S2 = Math.SQRT1_2;

/** Rotated frame: u runs down the valley toward the camera, v across it. */
export function toUV(x, z) {
  return { u: (x + z) * S2, v: (x - z) * S2 };
}

export function fromUV(u, v) {
  return { x: (u + v) * S2, z: (u - v) * S2 };
}

/**
 * The access road's centerline, as points: from the front of the parking lot out to
 * the valley corner of the map, with a gentle S-bend so it reads as a road.
 */
/** Where the road leaves the lot, and a short straight run out of the gate toward the valley. */
export function roadGate(terrain) {
  const c = toUV(terrain.base.parking.x, terrain.base.parking.z);
  return [fromUV(c.u + 6, c.v), fromUV(c.u + 10, c.v)];
}

/**
 * The access road's centerline, from the lot out to the edge of the map. The player lays
 * it out as a few waypoints (terrain.base.road, ending on the map edge) and it's smoothed
 * into a gentle curve; worlds without one get a suggested road to the near corner.
 */
export function roadPoints(terrain) {
  if (terrain.base.road?.length) return smoothRoad([...roadGate(terrain), ...terrain.base.road]);
  return autoRoad(terrain);
}

/** The road the game suggests: out of the gate and off to the near corner, with a bend. */
export function autoRoad(terrain) {
  const a = roadGate(terrain)[0];
  const b = { x: terrain.size - 0.5, z: terrain.size - 0.5 };
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  // Perpendicular to the way out, for the bend.
  const nx = (b.z - a.z) / len;
  const nz = -(b.x - a.x) / len;
  const pts = [];
  const steps = Math.max(2, Math.ceil(len / 2.8));
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const wiggle = Math.sin(t * Math.PI * 2) * 7 * t;
    pts.push({ x: a.x + (b.x - a.x) * t + nx * wiggle, z: a.z + (b.z - a.z) * t + nz * wiggle });
  }
  return pts;
}

/** Round off the corners of a waypoint line (Chaikin), then space the points about 2.8 apart. */
export function smoothRoad(pts) {
  let line = pts.map((p) => ({ x: p.x, z: p.z }));
  for (let pass = 0; pass < 3; pass++) {
    if (line.length < 3) break;
    const next = [line[0]];
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      // Keep the straight run out of the gate straight.
      if (i > 0) next.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 });
      if (i < line.length - 2) next.push({ x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
    }
    next.push(line[line.length - 1]);
    line = next;
  }
  const out = [line[0]];
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    let d = 2.8 - carry;
    while (d < len) {
      out.push({ x: a.x + ((b.x - a.x) * d) / len, z: a.z + ((b.z - a.z) * d) / len });
      d += 2.8;
    }
    carry = len - (d - 2.8);
  }
  const end = line[line.length - 1];
  const last = out[out.length - 1];
  if (Math.hypot(end.x - last.x, end.z - last.z) < 1) out[out.length - 1] = end;
  else out.push(end);
  return out;
}

export function distToPolyline(pts, x, z) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const L = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L));
    best = Math.min(best, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
  }
  return best;
}

/** Footprint in the rotated frame, grown by `pad`. */
export function footprint(b, pad = 0) {
  const spec = BUILDINGS[b.type];
  const c = toUV(b.x, b.z);
  return { u0: c.u - spec.d / 2 - pad, u1: c.u + spec.d / 2 + pad, v0: c.v - spec.w / 2 - pad, v1: c.v + spec.w / 2 + pad };
}

function inside(f, x, z) {
  const p = toUV(x, z);
  return p.u >= f.u0 && p.u <= f.u1 && p.v >= f.v0 && p.v <= f.v1;
}

function overlaps(a, b) {
  return a.u0 < b.u1 && b.u0 < a.u1 && a.v0 < b.v1 && b.v0 < a.v1;
}

/** Sample points over a footprint, for land and road checks. */
function samples(f) {
  const out = [];
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4; j++) out.push(fromUV(f.u0 + ((f.u1 - f.u0) * i) / 4, f.v0 + ((f.v1 - f.v0) * j) / 4));
  }
  return out;
}

/** Snap a tapped point so buildings line up neatly. */
export function snapSpot(x, z) {
  const p = toUV(x, z);
  return fromUV(Math.round(p.u), Math.round(p.v));
}

/**
 * Can a building of `type` go at (x, z)? Returns {ok, error?, x, z, trees}.
 * `world` gives the terrain, other buildings, lifts and trails.
 */
export function checkSpot(world, type, x, z, ignoreId = null) {
  const t = world.terrain;
  const spot = snapSpot(x, z);
  const b = { type, ...spot };
  const f = footprint(b);
  for (const p of samples(f)) {
    if (!t.isTownLand(p.x, p.z)) {
      const valley = t.along(p.x, p.z) > t.baseTo;
      return { ok: false, ...spot, error: valley ? 'Too steep or too close to the edge here. Find flat valley floor.' : 'Town buildings go in the valley below the base area.' };
    }
  }
  const reserve = lotReserve(t);
  if (overlaps(f, reserve)) return { ok: false, ...spot, error: 'Leave room here for the parking lot to grow.' };
  const road = world._road || (world._road = roadPoints(t));
  for (const p of samples(f)) {
    if (distToPolyline(road, p.x, p.z) < ROAD_CLEAR) return { ok: false, ...spot, error: 'Keep the road clear: build beside it.' };
  }
  for (const other of world.town.values()) {
    if (other.id === ignoreId) continue;
    if (overlaps(footprint(other, GAP / 2), footprint(b, GAP / 2))) return { ok: false, ...spot, error: `Too close to ${other.name}.` };
  }
  const grown = footprint(b, 2);
  for (const lift of world.lifts.values()) {
    if (inside(grown, lift.bottom.x, lift.bottom.z)) return { ok: false, ...spot, error: `That's where ${lift.name}'s station is.` };
  }
  const near = footprint(b, 1);
  for (const trail of world.trails.values()) {
    if (trail.path.some((p) => inside(near, p.x, p.z))) return { ok: false, ...spot, error: `That's on ${trail.name}.` };
  }
  let trees = 0;
  const clear = footprint(b, 1);
  for (const tree of t.trees) if (!tree.cleared && inside(clear, tree.x, tree.z)) trees++;
  return { ok: true, ...spot, y: t.heightAt(spot.x, spot.z), trees };
}

/** Moving a building costs a quarter of building it new. */
export function moveFee(world, b) {
  if (!world.rules?.money) return 0;
  return Math.max(500, Math.round((BUILDINGS[b.type].cost * 0.25) / 100) * 100);
}

/** Is this tree under a building? (Buildings clear the trees on their lot.) */
export function treeUnderBuilding(world, tree) {
  for (const b of world.town?.values() || []) if (inside(footprint(b, 1), tree.x, tree.z)) return true;
  return false;
}

/** The point in front of the door where guests go in and come out. */
export function doorOf(b) {
  const spec = BUILDINGS[b.type];
  const c = toUV(b.x, b.z);
  return fromUV(c.u + spec.d / 2 + 1.2, c.v);
}

/** Staffed, finished buildings of a type. */
export function openBuildings(world, type) {
  return [...(world.town?.values() || [])].filter((b) => b.type === type && !b.pending && b.staffed !== false && b.connected !== false);
}
