// Staff: who runs the mountain. Lift operators open lifts, ski patrol answers injuries
// and does avalanche control (patrol.js), groomers and snowmakers
// work the night shift, instructors teach at the ski school and service staff run the
// lodge and the town. Your first FREE_STAFF people find their own place to live; from
// the next hire on, everyone needs a bed in town. Unhoused staff work slower and quit
// after QUIT_DAYS ski days without one. Pure logic on a World.

import { personName } from './guests.js';
import { BUILDINGS, LODGE_STAFF } from './town.js';
import { patrolNeeded, syncPatrol } from './patrol.js';

export const ROLES = {
  operator: { name: 'Lift operator', plural: 'Lift operators', wage: 90, blurb: 'Run a lift. Each lift needs one, plus one per mid-station.' },
  patrol: { name: 'Ski patroller', plural: 'Ski patrol', wage: 120, blurb: 'Reach injured guests and take them down, and clear steep trails after big snowfalls.' },
  groomer: { name: 'Groomer', plural: 'Groomers', wage: 110, blurb: 'Drive a snowcat at night: each grooms about 1.6 km of trail.' },
  snowmaker: { name: 'Snowmaker', plural: 'Snowmakers', wage: 100, blurb: 'Run the snow guns at night: each looks after 3 trails.' },
  instructor: { name: 'Ski instructor', plural: 'Ski instructors', wage: 100, blurb: 'Teach at the ski school: 8 lessons a day each.' },
  service: { name: 'Service staff', plural: 'Service staff', wage: 70, blurb: 'Run the lodge kitchen, the shops, the café, the bar and the inn.' },
};
export const ROLE_ORDER = ['operator', 'patrol', 'groomer', 'snowmaker', 'instructor', 'service'];

/** Staff who don't need a bed. Hire one more and everyone does. */
export const FREE_STAFF = 2;
/** Ski days without a bed before someone quits. */
export const QUIT_DAYS = 5;
/** How hard someone sleeping in their car can work. */
export const UNHOUSED_EFFORT = 0.7;
/** Trail length (world units) one groomer covers in a night. */
export const GROOM_PER_GROOMER = 160;
export const TRAILS_PER_SNOWMAKER = 3;
export const LESSONS_PER_INSTRUCTOR = 8;

/** A new resort starts with a lift operator and a groomer. */
export function initStaff(world) {
  world.staff = { list: [], next: 1, grace: 0 };
  hire(world, 'operator');
  hire(world, 'groomer');
}

export function hire(world, role) {
  if (!ROLES[role]) return { ok: false, error: 'No such job.' };
  if (role === 'instructor' && !townHas(world, 'school')) return { ok: false, error: 'Build a ski school first.' };
  const S = world.staff;
  const id = S.next++;
  const person = { id, name: personName(id, world.seed), role, hired: world.day, unhoused: 0 };
  S.list.push(person);
  assignStaff(world, { midday: true });
  return { ok: true, person };
}

/** Let someone go (the most recent hire of a role, or a given person). */
export function fire(world, roleOrId) {
  const S = world.staff;
  const i =
    typeof roleOrId === 'number'
      ? S.list.findIndex((p) => p.id === roleOrId)
      : S.list.map((p) => p.role).lastIndexOf(roleOrId);
  if (i < 0) return { ok: false, error: 'Nobody to let go.' };
  const [person] = S.list.splice(i, 1);
  assignStaff(world, { midday: true });
  return { ok: true, person };
}

export function staffOf(world, role) {
  return world.staff.list.filter((p) => p.role === role);
}

function townHas(world, type) {
  for (const b of world.town?.values() || []) if (b.type === type && !b.pending && b.connected !== false) return true;
  return false;
}

// ---------------------------------------------------------------- housing

export function beds(world) {
  let n = 0;
  // Only housing a path links to the base area counts: staff have to get to work.
  for (const b of world.town?.values() || []) if (!b.pending && b.connected !== false) n += BUILDINGS[b.type].beds || 0;
  return n;
}

/** Does anyone need a bed? Only once you have more than FREE_STAFF people. */
export function housingNeeded(world) {
  return world.staff.list.length > FREE_STAFF;
}

/** Ids of staff with a bed (or who don't need one). Longest-serving staff get beds first. */
export function housedIds(world) {
  const list = world.staff.list;
  if (!housingNeeded(world)) return new Set(list.map((p) => p.id));
  return new Set(list.slice(0, beds(world)).map((p) => p.id));
}

export function housingReport(world) {
  const housed = housedIds(world);
  const list = world.staff.list;
  const unhoused = list.filter((p) => !housed.has(p.id));
  return {
    needed: housingNeeded(world),
    beds: beds(world),
    staff: list.length,
    unhoused,
    // Soonest anyone will quit, in ski days.
    soonest: unhoused.length ? Math.max(0, QUIT_DAYS - Math.max(...unhoused.map((p) => p.unhoused))) : null,
  };
}

// ---------------------------------------------------------------- what's needed

/** Staff each role needs to cover everything you've built. */
export function staffNeeds(world) {
  let operator = 0;
  for (const lift of world.lifts.values()) operator += 1 + (lift.stops?.length || 0);
  let groom = 0;
  let snow = 0;
  for (const t of world.trails.values()) {
    if (t.grooming === 2) groom += t.length;
    else if (t.grooming === 1) groom += t.length / 2;
    if (t.snowmaking && t.snowOn !== false) snow += 1;
  }
  let service = LODGE_STAFF[world.lodge.tier] || 0;
  let school = false;
  for (const b of world.town?.values() || []) {
    if (b.pending) continue;
    service += BUILDINGS[b.type].staff || 0;
    if (b.type === 'school') school = true;
  }
  return {
    operator,
    patrol: patrolNeeded(world),
    groomer: Math.ceil(groom / GROOM_PER_GROOMER - 1e-6),
    snowmaker: Math.ceil(snow / TRAILS_PER_SNOWMAKER),
    // Instructors: as many as you like once there's a school; 2 is a good start.
    instructor: school ? 2 : 0,
    service,
  };
}

export function dailyWages(world) {
  let n = 0;
  for (const p of world.staff.list) n += ROLES[p.role].wage;
  return n;
}

// ---------------------------------------------------------------- the morning rota

/**
 * Put everyone to work: staff lifts, the lodge and the town, and work out tonight's
 * grooming, snowmaking and today's lesson capacity. `midday` reopens anything that
 * was only shut for want of staff (a new hire starts at once).
 */
export function assignStaff(world, { midday = false } = {}) {
  const housed = housedIds(world);
  const effort = (p) => (housed.has(p.id) ? 1 : UNHOUSED_EFFORT);
  const byRole = (role) => staffOf(world, role).sort((a, b) => effort(b) - effort(a));

  // Lifts, oldest first.
  const ops = byRole('operator');
  let next = 0;
  for (const lift of [...world.lifts.values()].sort((a, b) => a.id - b.id)) {
    const need = 1 + (lift.stops?.length || 0);
    const crew = ops.slice(next, next + need);
    const staffed = crew.length === need;
    if (staffed) next += need;
    lift.slow = staffed && crew.some((p) => effort(p) < 1);
    if (!staffed && !lift.noStaff) {
      lift.noStaff = true;
      if (midday && !lift.closed) world.closeLift(lift);
      lift.closed = true;
      lift.windHold = false;
    } else if (staffed && lift.noStaff) {
      lift.noStaff = false;
      if (!lift.pending && !lift.extending && !lift.windHold) lift.closed = false;
    }
  }

  // Lodge first, then the town in the order it was built.
  const service = byRole('service');
  let free = service.length;
  const lodgeNeed = LODGE_STAFF[world.lodge.tier] || 0;
  const lodgeStaffed = free >= lodgeNeed;
  if (lodgeStaffed) free -= lodgeNeed;
  if (!lodgeStaffed && !world.lodge.noStaff) {
    world.lodge.noStaff = true;
    world.lodge.closed = true;
  } else if (lodgeStaffed && world.lodge.noStaff) {
    world.lodge.noStaff = false;
    if (world.lodge.pending == null) world.lodge.closed = false;
  }
  for (const b of [...(world.town?.values() || [])].sort((a, b2) => a.id - b2.id)) {
    const need = b.pending ? 0 : BUILDINGS[b.type].staff || 0;
    b.staffed = !b.pending && free >= need;
    if (b.staffed) free -= need;
  }

  // Night shift and lessons.
  const sum = (role) => staffOf(world, role).reduce((n, p) => n + effort(p), 0);
  world.crew = {
    groom: sum('groomer') * GROOM_PER_GROOMER,
    snow: Math.floor(sum('snowmaker') * TRAILS_PER_SNOWMAKER + 1e-6),
    lessons: townHas(world, 'school') ? Math.floor(sum('instructor') * LESSONS_PER_INSTRUCTOR + 1e-6) : 0,
  };
  world.lessonsLeft = midday ? Math.min(world.lessonsLeft ?? world.crew.lessons, world.crew.lessons) : world.crew.lessons;
  syncPatrol(world);
}

// ---------------------------------------------------------------- end of a ski day

/**
 * Staff without a bed lose patience; after QUIT_DAYS ski days they quit.
 * Returns {quit: [person], unhoused: [person]} for the day's summary.
 */
export function staffDayEnd(world) {
  const S = world.staff;
  const housed = housedIds(world);
  const quit = [];
  for (const p of S.list) {
    if (housed.has(p.id)) {
      p.unhoused = 0;
      continue;
    }
    if (S.grace > 0) continue;
    p.unhoused += 1;
    if (p.unhoused > QUIT_DAYS) quit.push(p);
  }
  if (S.grace > 0) S.grace -= 1;
  for (const p of quit) {
    S.list.splice(S.list.indexOf(p), 1);
    world.notify(`${p.name} (${ROLES[p.role].name.toLowerCase()}) quit: no bed in town.`, 'good');
  }
  const unhoused = S.list.filter((p) => !housedIds(world).has(p.id));
  return { quit, unhoused };
}

/** Old saves had no staff: hire enough to run what's built, with a grace period to build beds. */
export function staffForOldSave(world) {
  world.staff = { list: [], next: 1, grace: 0 };
  const need = staffNeeds(world);
  for (const role of ROLE_ORDER) {
    const n = role === 'patrol' ? 0 : Math.max(role === 'operator' || role === 'groomer' ? 1 : 0, need[role]);
    for (let k = 0; k < n; k++) {
      const id = world.staff.next++;
      world.staff.list.push({ id, name: personName(id, world.seed), role, hired: world.day, unhoused: 0 });
    }
  }
  world.staff.grace = housingNeeded(world) ? 5 : 0;
}
