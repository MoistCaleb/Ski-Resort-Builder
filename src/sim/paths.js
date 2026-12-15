// Walking paths through the town. Guests walk freely around the base area, but a town
// building only opens once a path links its door to the base area (or the parking lot).
// Paths are straight segments; they join where an end meets another path. Guests follow
// them to and from each building. Pure logic on a World.

import { BUILDINGS, doorOf, footprint, fromUV, toUV } from './town.js';
import { lotRect } from './transport.js';
import { officeRect } from './site.js';

export const PATH_WIDTH = 1.6;
export const PATH_COST = 12; // per world unit (10 m)
export const MAX_PATH = 45;
/** How close a tap must be to snap onto a path, and a path end to join one. */
export const SNAP = 2.2;
const JOIN = 0.9;
/** How close a path must pass to a door to reach it. */
export const DOOR_REACH = 2.6;

function distToSeg(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const L = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / L));
  const x = a.x + dx * t;
  const z = a.z + dz * t;
  return { d: Math.hypot(p.x - x, p.z - z), t, x, z };
}

function inRect(r, x, z) {
  const p = toUV(x, z);
  return p.u >= r.u0 && p.u <= r.u1 && p.v >= r.v0 && p.v <= r.v1;
}

/** Ground guests roam freely: the base area and the parking lot. */
export function inHub(world, x, z) {
  return world.terrain.isBaseArea(x, z) || inRect(lotRect(world.terrain, world.parking?.tier || 0, 1.5), x, z);
}

/**
 * Snap a tapped point onto something a path can start or end at:
 * a building's door, a path (its end or anywhere along it), or the base area.
 * Returns {x, z, kind: 'door' | 'path' | 'hub' | 'free', id?}.
 */
export function snapPathPoint(world, p) {
  let best = null;
  for (const b of world.town.values()) {
    const door = doorOf(b);
    const d = Math.hypot(p.x - door.x, p.z - door.z);
    if (d < 3.2 && (!best || d < best.d)) best = { d, x: door.x, z: door.z, kind: 'door', id: b.id };
  }
  if (best) return best;
  for (const path of world.paths.values()) {
    for (const end of [path.a, path.b]) {
      const d = Math.hypot(p.x - end.x, p.z - end.z);
      if (d < SNAP && (!best || d < best.d)) best = { d, x: end.x, z: end.z, kind: 'path', id: path.id };
    }
  }
  if (best) return best;
  for (const path of world.paths.values()) {
    const c = distToSeg(p, path.a, path.b);
    if (c.d < SNAP * 0.8 && (!best || c.d < best.d)) best = { d: c.d, x: c.x, z: c.z, kind: 'path', id: path.id };
  }
  if (best) return best;
  if (inHub(world, p.x, p.z)) return { x: p.x, z: p.z, kind: 'hub' };
  return { x: p.x, z: p.z, kind: 'free' };
}

/**
 * Plan a path from tapped point a to tapped point b. The start must be on the network
 * (the base area, a path or a door). Returns {ok, error?, a, b, length, cost}.
 */
export function planPath(world, aRaw, bRaw) {
  const t = world.terrain;
  const a = snapPathPoint(world, aRaw);
  const b = snapPathPoint(world, bRaw);
  const base = { ok: false, a, b };
  if (a.kind === 'free' && b.kind === 'free') return { ...base, error: 'Start from the base area, another path or a building’s door.' };
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  if (length < 1.5) return { ...base, error: 'Too short: tap further away.' };
  if (length > MAX_PATH) return { ...base, error: 'Too long for one stretch. Tap closer, then carry on from there.' };
  if (a.kind === 'hub' && b.kind === 'hub') return { ...base, error: 'Guests already walk anywhere in the base area. Paths are for the town.' };
  const office = officeRect(t.base.office, 0.2);
  const steps = Math.ceil(length / 1);
  for (let k = 0; k <= steps; k++) {
    const f = k / steps;
    const x = a.x + (b.x - a.x) * f;
    const z = a.z + (b.z - a.z) * f;
    if (!t.inBounds(x, z, 1)) return { ...base, error: 'Off the edge of the map.' };
    if (t.slopeAt(x, z) > 20) return { ...base, error: 'Too steep for a path here.' };
    for (const bld of world.town.values()) {
      // Paths can run right up to a door, but not through a building.
      if (inRect(footprint(bld, 0.2), x, z)) return { ...base, error: `That runs through ${bld.name}.` };
    }
    if (inRect(office, x, z)) return { ...base, error: 'That runs through the ticket office.' };
    for (const lift of world.lifts.values()) {
      for (const st of [lift.bottom, ...(lift.stops || [])]) {
        if (Math.hypot(x - st.x, z - st.z) < 2) return { ...base, error: `That runs into ${lift.name}’s station.` };
      }
    }
  }
  const cost = Math.max(50, Math.round((length * PATH_COST) / 10) * 10);
  return { ok: true, a, b, length, cost };
}

// ---------------------------------------------------------------- the network

/**
 * Work out which buildings are linked to the base area and the route guests walk to
 * each: sets b.connected on every building and world.pathRoutes (building id → points
 * from where the path leaves the base area to the door).
 */
export function refreshPaths(world) {
  const nodes = []; // {x, z, hub}
  const node = (x, z) => {
    for (let i = 0; i < nodes.length; i++) if (Math.hypot(nodes[i].x - x, nodes[i].z - z) < 0.6) return i;
    nodes.push({ x, z, hub: inHub(world, x, z), edges: [] });
    return nodes.length - 1;
  };
  const link = (i, j) => {
    if (i === j) return;
    const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].z - nodes[j].z);
    nodes[i].edges.push([j, d]);
    nodes[j].edges.push([i, d]);
  };
  const paths = [...world.paths.values()];
  // Points along each path where something joins it: other paths' ends and doors.
  const cuts = paths.map(() => [0, 1]);
  paths.forEach((p, i) => {
    paths.forEach((q, j) => {
      if (i === j) return;
      for (const end of [q.a, q.b]) {
        const c = distToSeg(end, p.a, p.b);
        if (c.d < JOIN) cuts[i].push(c.t);
      }
    });
  });
  const doors = [];
  for (const b of world.town.values()) {
    const door = doorOf(b);
    let best = null;
    paths.forEach((p, i) => {
      const c = distToSeg(door, p.a, p.b);
      if (c.d < DOOR_REACH && (!best || c.d < best.c.d)) best = { i, c };
    });
    if (best) cuts[best.i].push(best.c.t);
    doors.push({ b, door, best });
  }
  paths.forEach((p, i) => {
    const ts = [...new Set(cuts[i].map((t) => Math.round(t * 1000) / 1000))].sort((x, y) => x - y);
    let prev = null;
    for (const t of ts) {
      const id = node(p.a.x + (p.b.x - p.a.x) * t, p.a.z + (p.b.z - p.a.z) * t);
      if (prev != null) link(prev, id);
      prev = id;
    }
  });
  // Shortest walk from the base area to every node.
  const dist = nodes.map((n) => (n.hub ? 0 : Infinity));
  const from = nodes.map(() => -1);
  const open = new Set(nodes.map((_, i) => i));
  while (open.size) {
    let u = -1;
    for (const i of open) if (u < 0 || dist[i] < dist[u]) u = i;
    if (dist[u] === Infinity) break;
    open.delete(u);
    for (const [v, d] of nodes[u].edges) {
      if (dist[u] + d < dist[v]) {
        dist[v] = dist[u] + d;
        from[v] = u;
      }
    }
  }
  world.pathRoutes = new Map();
  for (const { b, door, best } of doors) {
    // A door that opens onto the base area itself needs no path.
    if (inHub(world, door.x, door.z)) {
      b.connected = true;
      world.pathRoutes.set(b.id, [door]);
      continue;
    }
    if (!best) {
      b.connected = false;
      continue;
    }
    const p = paths[best.i];
    const at = node(p.a.x + (p.b.x - p.a.x) * best.c.t, p.a.z + (p.b.z - p.a.z) * best.c.t);
    if (at >= dist.length || dist[at] === Infinity) {
      b.connected = false;
      continue;
    }
    const route = [];
    for (let i = at; i >= 0; i = from[i]) route.unshift({ x: nodes[i].x, z: nodes[i].z });
    route.push(door);
    b.connected = true;
    world.pathRoutes.set(b.id, route);
  }
  world.pathRevision = (world.pathRevision || 0) + 1;
}

/** Points from the base area to a building's door (empty if it isn't linked). */
export function routeTo(world, b) {
  return (world.pathRoutes?.get(b.id) || []).map((p) => ({ ...p }));
}

/**
 * A simple way from a building's door to the base area: step out to the side of the
 * building (doors face away from the mountain), then head straight for the lodge.
 * Returns points from the door to just inside the base area, or null.
 */
export function suggestRoute(world, b) {
  const spec = BUILDINGS[b.type];
  const door = doorOf(b);
  const L = world.terrain.base.lodge;
  const c = toUV(b.x, b.z);
  const lc = toUV(L.x, L.z);
  const side = lc.v >= c.v ? 1 : -1;
  const d = toUV(door.x, door.z);
  const corner = fromUV(d.u, c.v + side * (spec.w / 2 + 1.6));
  const dx = L.x - corner.x;
  const dz = L.z - corner.z;
  const len = Math.hypot(dx, dz) || 1;
  for (let s = 1; s < len; s += 0.5) {
    const x = corner.x + (dx / len) * s;
    const z = corner.z + (dz / len) * s;
    if (inHub(world, x, z)) {
      const end = { x: x + (dx / len) * 1.5, z: z + (dz / len) * 1.5 };
      return [{ x: door.x, z: door.z }, corner, end];
    }
  }
  return null;
}

/** Links a building to the base area with free paths (old saves). */
export function connectBuilding(world, b) {
  const pts = suggestRoute(world, b);
  if (!pts) return null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const e = pts[i];
    const id = world.nextId++;
    world.paths.set(id, { id, a: { ...a }, b: { ...e }, length: Math.hypot(e.x - a.x, e.z - a.z), buildCost: 0 });
  }
  refreshPaths(world);
  world.revision += 1;
  return pts;
}

/** Is a world point on a path? (for picking) */
export function pathAt(world, p, reach = 1.2) {
  let best = null;
  for (const path of world.paths.values()) {
    const c = distToSeg(p, path.a, path.b);
    if (c.d < reach && (!best || c.d < best.d)) best = { d: c.d, path };
  }
  return best;
}
