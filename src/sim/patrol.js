// Ski patrol and avalanche control. Patrollers wait at a post (the base, or a patrol
// hut at the top of a lift), race to injured guests, treat them and take them down by
// toboggan. After a big snowfall the steep, high trails start the day closed until a
// patroller has cleared them of avalanche danger, or remote exploders have. You can
// open one anyway, and risk a slide. Pure logic on a World.

import { staffOf, housedIds, UNHOUSED_EFFORT } from './staff.js';
import { DAY_START, LIFTS_CLOSE, LIFTS_OPEN } from './clock.js';

/** A patrol hut at a lift's top station. */
export const HUT_COST = 4000;
/** With nobody on patrol, an ambulance comes up from the valley. */
export const AMBULANCE_MINUTES = 40;
/** Minutes to treat someone before the toboggan ride down. */
export const TREAT_MINUTES = 7;
/** Minutes to get kitted out and moving. */
const GEAR_UP = 1.5;
/** Patrol speed in world units per game minute, skiing down and riding or sledding up. */
const DOWN_SPEED = 30;
const UP_SPEED = 13;
const SLED_SPEED = 20;

/** Trails this steep (degrees), reaching this high up, slide after a big snowfall. */
export const AVY_SLOPE = 28;
export const AVY_HEIGHT = 0.25;
/** Fresh snow overnight (cm) that puts steep trails on avalanche closure. */
export const AVY_CM = 12;
/** Patrol minutes to clear a trail: a fixed part plus a bit per unit of trail. */
export function avyWork(trail) {
  return Math.round(22 + trail.length / 12);
}
/** Remote exploders fire at this time and clear their trail at once. */
export const EXPLODERS_AT = 8 * 60 + 30;
export function explodersCost(length) {
  return Math.round((3000 + 22 * length) / 100) * 100;
}
/** Chance per game minute that an uncontrolled trail slides while it's open. */
export const SLIDE_PER_MINUTE = 0.002;

export function initPatrol(world) {
  world.patrol = { units: [], incidents: [], blasts: [], next: 1 };
}

// ---------------------------------------------------------------- where patrol lives

/** Patrol's base post and first-aid room: beside the lodge, where the toboggans end. */
export function basePost(world) {
  const L = world.terrain.base.lodge;
  const x = L.x - 6;
  const z = L.z + 7;
  return { x, z, y: world.terrain.heightAt(x, z) };
}

/** A patrol hut sits beside a lift's top station. */
export function hutSpot(world, lift) {
  const x = lift.top.x - lift.dirZ * 4.5 + lift.dirX * 1.5;
  const z = lift.top.z + lift.dirX * 4.5 + lift.dirZ * 1.5;
  return { x, z, y: world.terrain.heightAt(x, z) };
}

/** Posts in staffing order: huts high on the mountain first, then the base. */
export function posts(world) {
  const huts = [...world.lifts.values()]
    .filter((l) => l.hut)
    .sort((a, b) => b.top.y - a.top.y)
    .map((l) => ({ kind: 'hut', liftId: l.id, ...hutSpot(world, l) }));
  return [...huts, { kind: 'base', ...basePost(world) }];
}

/** Minutes for a patroller to get from a to b (skiing down, riding up). */
export function travelMinutes(a, b, effort = 1) {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const up = (b.y ?? 0) - (a.y ?? 0) > 2;
  return GEAR_UP + d / (up ? UP_SPEED : DOWN_SPEED) / effort;
}

// ---------------------------------------------------------------- staffing

/** Match patrol units to the patrollers on staff, and station them. Called with the rota. */
export function syncPatrol(world) {
  if (!world.patrol) initPatrol(world);
  const P = world.patrol;
  const housed = housedIds(world);
  const people = staffOf(world, 'patrol');
  const ids = new Set(people.map((p) => p.id));
  // Someone who left mid-rescue hands it back.
  for (const u of P.units) {
    if (ids.has(u.id)) continue;
    const inc = P.incidents.find((i) => i.unit === u.id);
    if (inc && inc.state === 'help') {
      inc.state = 'waiting';
      inc.unit = null;
    }
    const trail = u.trailId != null && world.trails.get(u.trailId);
    if (trail && trail.avy === 'working') trail.avy = 'closed';
  }
  P.units = P.units.filter((u) => ids.has(u.id));
  const spots = posts(world);
  people.forEach((p, k) => {
    let u = P.units.find((x) => x.id === p.id);
    const post = spots[k % spots.length];
    if (!u) {
      u = { id: p.id, name: p.name, state: 'ready', x: post.x, z: post.z, t: 0, dur: 0 };
      P.units.push(u);
    }
    u.name = p.name;
    u.effort = housed.has(p.id) ? 1 : UNHOUSED_EFFORT;
    const moved = !u.post || u.post.kind !== post.kind || u.post.liftId !== post.liftId;
    u.post = { kind: post.kind, liftId: post.liftId ?? null, x: post.x, z: post.z, y: post.y };
    if (moved && u.state === 'ready') {
      u.x = post.x;
      u.z = post.z;
    }
  });
}

/** Overnight: everyone back at their post, nothing outstanding. */
function resetUnits(world) {
  const P = world.patrol;
  P.incidents = [];
  P.blasts = [];
  for (const u of P.units) {
    u.state = 'ready';
    u.x = u.post.x;
    u.z = u.post.z;
    u.incidentId = null;
    u.trailId = null;
  }
}

// ---------------------------------------------------------------- injuries

/** A guest is hurt: they wait where they fell until patrol (or the ambulance) gets there. */
export function reportInjury(world, skier) {
  const P = world.patrol;
  skier.state = 'injured';
  skier.pose = 'fallen';
  skier.speed = 0;
  const inc = { id: P.next++, skierId: skier.id, x: skier.x, z: skier.z, y: skier.y, at: world.minutes, state: 'waiting', unit: null };
  P.incidents.push(inc);
  return inc;
}

/** Is there any patrol on staff at all? */
export function hasPatrol(world) {
  return (world.patrol?.units.length || 0) > 0;
}

function startMove(world, u, to, minutes, state) {
  u.from = { x: u.x, z: u.z };
  u.to = { x: to.x, z: to.z };
  u.t = 0;
  u.dur = Math.max(0.5, minutes);
  u.state = state;
}

function ready(world) {
  return world.patrol.units.filter((u) => u.state === 'ready');
}

/** Send the closest free patroller to each guest who's waiting. */
function dispatchInjuries(world) {
  const P = world.patrol;
  for (const inc of P.incidents) {
    if (inc.state !== 'waiting') continue;
    if (!P.units.length) {
      // No patrol: call the valley ambulance.
      inc.state = 'ambulance';
      inc.eta = inc.at + AMBULANCE_MINUTES;
      world.notify(`No ski patrol on staff: an ambulance is on its way up for ${guestName(world, inc)}.`, 'alert');
      continue;
    }
    let best = null;
    for (const u of ready(world)) {
      const m = travelMinutes({ x: u.x, z: u.z, y: world.terrain.heightAt(u.x, u.z) }, inc, u.effort);
      if (!best || m < best.m) best = { u, m };
    }
    if (!best) continue;
    inc.state = 'coming';
    inc.unit = best.u.id;
    best.u.incidentId = inc.id;
    startMove(world, best.u, inc, best.m, 'toScene');
  }
}

function guestName(world, inc) {
  return world.skiers.get(inc.skierId)?.guest.name || 'a guest';
}

/** The guest is off the hill: how they feel depends on how long they waited. */
function finishInjury(world, inc, how) {
  const P = world.patrol;
  const skier = world.skiers.get(inc.skierId);
  P.incidents.splice(P.incidents.indexOf(inc), 1);
  if (!skier) return;
  const wait = Math.round((inc.helpedAt ?? world.minutes) - inc.at);
  const s = world.stats;
  s.responseSum = (s.responseSum || 0) + wait;
  s.responseCount = (s.responseCount || 0) + 1;
  s.longestResponse = Math.max(s.longestResponse || 0, wait);
  skier.mood = Math.max(5, Math.min(skier.mood, 64 - 1.5 * wait));
  if (how === 'ambulance') skier.thoughts.push(`I lay in the snow for ${wait} minutes. Where was the ski patrol?`);
  else if (wait <= 8) skier.thoughts.push(`The patrol reached me in ${wait} minutes. What a crew.`);
  else if (wait <= 18) skier.thoughts.push(`Patrol took ${wait} minutes to reach me. Cold, but they were kind.`);
  else skier.thoughts.push(`${wait} minutes waiting for the patrol. Never again.`);
  skier.state = 'gone';
}

// ---------------------------------------------------------------- avalanche control

/** Is this trail steep and high enough to slide after a big snowfall? */
export function avalancheProne(world, trail) {
  if ((trail.maxSlope ?? 0) < AVY_SLOPE) return false;
  let top = -Infinity;
  for (const p of trail.path) top = Math.max(top, p.y ?? 0);
  return top >= world.terrain.maxHeight * AVY_HEIGHT;
}

/** A trail's open/closed flag from all the reasons it might be shut. */
export function syncTrailClosed(trail) {
  trail.closed = !!(trail.pending || trail.snowClosed || (trail.avy && trail.avy !== 'risky') || trail.dark);
}

/** Morning after the overnight snow: close the steep trails that need control. */
export function avalancheMorning(world) {
  const fresh = world.weather?.morningFresh || 0;
  const danger = fresh >= AVY_CM;
  let closed = 0;
  for (const trail of world.trails.values()) {
    trail.avy = danger && !trail.snowClosed && avalancheProne(world, trail) ? 'closed' : null;
    if (trail.avy) closed += 1;
    syncTrailClosed(trail);
  }
  world.avyMorning = danger ? { fresh, closed } : null;
  if (closed) {
    const them = closed === 1 ? 'it' : 'them';
    const who = hasPatrol(world) ? `until patrol clears ${them}` : `until patrol clears ${them}, and nobody is on patrol`;
    world.notify(`${fresh} cm of new snow: ${closed} steep trail${closed === 1 ? ' is' : 's are'} closed for avalanche control ${who}.`, 'alert');
  }
}

/** Clear a trail of avalanche danger and open it. */
function clearTrail(world, trail, by) {
  trail.avy = null;
  syncTrailClosed(trail);
  const top = trail.path[0];
  world.patrol.blasts.push({ x: top.x, z: top.z, at: world.minutes });
  if (world.patrol.blasts.length > 8) world.patrol.blasts.shift();
  world.stats.avyCleared = (world.stats.avyCleared || 0) + 1;
  const fresh = (trail.fresh || 0) >= 10 ? ' Fresh tracks!' : '';
  world.notify(`${by} cleared ${trail.name} of avalanche danger. It’s open.${fresh}`, 'good');
  world.revision += 1;
}

/** Open a closed trail without control. Guests can ski it, but it might slide. */
export function openUncontrolled(world, trail) {
  if (trail.avy !== 'closed') return { ok: false, error: 'This trail isn’t waiting for avalanche control.' };
  trail.avy = 'risky';
  syncTrailClosed(trail);
  world.notify(`${trail.name} is open without avalanche control.`);
  world.revision += 1;
  return { ok: true };
}

/** Put a trail first in line for control this morning. */
export function controlFirst(world, trail) {
  trail.avyFirst = (world.patrol.firstSeq = (world.patrol.firstSeq || 0) + 1);
  world.revision += 1;
}

function dispatchControl(world) {
  if (world.minutes < DAY_START) return;
  const waiting = [...world.trails.values()]
    .filter((t) => t.avy === 'closed' && !(t.exploders && world.minutes < EXPLODERS_AT))
    .sort((a, b) => (b.avyFirst || 0) - (a.avyFirst || 0) || b.difficulty - a.difficulty || a.id - b.id);
  for (const trail of waiting) {
    // Injuries are dispatched first each tick; control takes whoever is left.
    const free = ready(world);
    if (!free.length) return;
    const top = trail.path[0];
    let best = null;
    for (const u of free) {
      const m = travelMinutes({ x: u.x, z: u.z, y: world.terrain.heightAt(u.x, u.z) }, top, u.effort);
      if (!best || m < best.m) best = { u, m };
    }
    trail.avy = 'working';
    best.u.trailId = trail.id;
    startMove(world, best.u, top, best.m, 'toAvy');
  }
}

function fireExploders(world) {
  for (const trail of world.trails.values()) {
    if (trail.exploders && trail.avy === 'closed') clearTrail(world, trail, 'Remote exploders');
  }
}

/** An uncontrolled trail lets go: whoever is on it is caught, and it's shut for the day. */
export function slide(world, trail) {
  trail.avy = 'slid';
  syncTrailClosed(trail);
  world.stats.slides = (world.stats.slides || 0) + 1;
  let caught = 0;
  for (const s of world.skiers.values()) {
    if (s.trailId !== trail.id || (s.state !== 'skiing' && s.state !== 'fallen')) continue;
    caught += 1;
    if (world.rng.next() < 0.55) {
      world.stats.injuries += 1;
      reportInjury(world, s);
      s.thoughts.push(`An avalanche on ${trail.name}! I’m hurt.`);
    } else {
      s.mood -= 25;
      s.thoughts.push(`An avalanche on ${trail.name}! I got out, but I’m shaking.`);
    }
  }
  world.notify(`Avalanche on ${trail.name}!${caught ? ` ${caught} guest${caught === 1 ? ' was' : 's were'} caught.` : ' Nobody was caught.'} It’s closed for the day.`, 'alert');
  world.revision += 1;
}

// ---------------------------------------------------------------- the day

/** Overnight: reset patrol and set up today's avalanche closures. */
export function patrolMorning(world) {
  if (!world.patrol) initPatrol(world);
  resetUnits(world);
  avalancheMorning(world);
}

/** Advance patrol by dMin game minutes. */
export function updatePatrol(world, dMin, prevMinutes) {
  const P = world.patrol;
  if (prevMinutes < EXPLODERS_AT && world.minutes >= EXPLODERS_AT) fireExploders(world);

  // Uncontrolled trails may slide while guests are on the hill.
  if (world.minutes >= LIFTS_OPEN && world.minutes < (world.nightToday ? world.nightClose : LIFTS_CLOSE)) {
    for (const trail of world.trails.values()) {
      if (trail.avy === 'risky' && world.rng.next() < SLIDE_PER_MINUTE * dMin) slide(world, trail);
    }
  }

  dispatchInjuries(world);
  dispatchControl(world);

  for (const inc of [...P.incidents]) {
    if (inc.state === 'ambulance' && world.minutes >= inc.eta) {
      inc.helpedAt = inc.eta;
      finishInjury(world, inc, 'ambulance');
    }
  }

  for (const u of P.units) {
    if (u.state === 'ready') continue;
    u.t += dMin;
    const f = Math.min(1, u.t / u.dur);
    if (u.from && u.to && u.state !== 'treating' && u.state !== 'avy') {
      u.x = u.from.x + (u.to.x - u.from.x) * f;
      u.z = u.from.z + (u.to.z - u.from.z) * f;
    }
    const inc = u.incidentId != null ? P.incidents.find((i) => i.id === u.incidentId) : null;
    const skier = inc ? world.skiers.get(inc.skierId) : null;
    if (u.state === 'sled' && skier) {
      // The guest rides the toboggan just behind.
      const dx = (u.to.x - u.from.x) / (Math.hypot(u.to.x - u.from.x, u.to.z - u.from.z) || 1);
      const dz = (u.to.z - u.from.z) / (Math.hypot(u.to.x - u.from.x, u.to.z - u.from.z) || 1);
      skier.x = u.x - dx * 1.6;
      skier.z = u.z - dz * 1.6;
      skier.y = world.terrain.heightAt(skier.x, skier.z);
      skier.heading = Math.atan2(dx, dz);
    }
    if (f < 1) continue;
    if (u.state === 'toScene') {
      if (!inc || !skier) {
        backToPost(world, u);
        continue;
      }
      inc.state = 'help';
      inc.helpedAt = world.minutes;
      skier.thoughts.push('Ski patrol is here. Thank goodness.');
      u.state = 'treating';
      u.t = 0;
      u.dur = TREAT_MINUTES;
    } else if (u.state === 'treating') {
      if (!inc || !skier) {
        backToPost(world, u);
        continue;
      }
      inc.state = 'sled';
      skier.state = 'sled';
      const clinic = basePost(world);
      const m = Math.hypot(clinic.x - u.x, clinic.z - u.z) / SLED_SPEED / u.effort + 1;
      startMove(world, u, clinic, m, 'sled');
    } else if (u.state === 'sled') {
      if (inc) finishInjury(world, inc, 'patrol');
      u.incidentId = null;
      backToPost(world, u);
    } else if (u.state === 'toAvy') {
      u.state = 'avy';
      u.t = 0;
      const trail = world.trails.get(u.trailId);
      u.dur = trail ? avyWork(trail) / u.effort : 0.5;
    } else if (u.state === 'avy') {
      const trail = world.trails.get(u.trailId);
      if (trail && trail.avy === 'working') clearTrail(world, trail, u.name || 'Patrol');
      u.trailId = null;
      backToPost(world, u);
    } else if (u.state === 'return') {
      u.state = 'ready';
      u.x = u.post.x;
      u.z = u.post.z;
    }
  }
}

function backToPost(world, u) {
  const here = { x: u.x, z: u.z, y: world.terrain.heightAt(u.x, u.z) };
  const m = travelMinutes(here, u.post, u.effort);
  if (Math.hypot(u.post.x - u.x, u.post.z - u.z) < 1) {
    u.state = 'ready';
    return;
  }
  startMove(world, u, u.post, m, 'return');
}

/** What a patroller is up to, for their card. */
export function patrolStatus(world, u) {
  switch (u.state) {
    case 'ready':
      return u.post.kind === 'hut' ? `Standing by at the ${world.lifts.get(u.post.liftId)?.name || 'lift'} hut` : 'Standing by at the base';
    case 'toScene':
      return 'Racing to an injured guest';
    case 'treating':
      return 'Treating an injured guest';
    case 'sled':
      return 'Taking a guest down by toboggan';
    case 'toAvy':
    case 'avy':
      return `Avalanche control on ${world.trails.get(u.trailId)?.name || 'a trail'}`;
    case 'return':
      return 'Heading back to post';
    default:
      return '';
  }
}

/** How patrol did today, for the day summary. */
export function patrolReport(world) {
  const s = world.stats;
  return {
    responses: s.responseCount || 0,
    avgResponse: s.responseCount ? Math.round(s.responseSum / s.responseCount) : null,
    longest: s.longestResponse || 0,
    cleared: s.avyCleared || 0,
    slides: s.slides || 0,
  };
}

/** Recommended patrol: one per two lifts, plus one when there's avalanche terrain. */
export function patrolNeeded(world) {
  if (!world.lifts.size) return 0;
  let steep = 0;
  for (const t of world.trails.values()) if (avalancheProne(world, t)) steep += 1;
  return Math.ceil(world.lifts.size / 2) + (steep ? 1 : 0);
}
