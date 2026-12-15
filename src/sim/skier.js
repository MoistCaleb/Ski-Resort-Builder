// What each skier does: arrive, pick a lift, queue, ride, choose trails,
// ski (and sometimes fall), get better, take a lunch break, and go home.

import { DIFFICULTIES, LIFT_TYPES, difficultyForSlope, pointAt } from './network.js';
import { LODGE_TIERS } from './economy.js';
import { MAX_SKILL, skillName } from './guests.js';
import { LIFTS_CLOSE, LIFTS_OPEN } from './clock.js';
import { WEATHER, surfaceEffect, trackRun, trailSurface, weatherMood } from './weather.js';
import { BUILDINGS, doorOf, openBuildings } from './town.js';
import { busStop, carSpot } from './transport.js';
import { officeDoor } from './site.js';
import { routeTo } from './paths.js';
import { reportInjury } from './patrol.js';
import { closingFor, liftRunning } from './night.js';
import { PRICE_ITEMS, buyChance, buyFactor, priceMood, priceOf, priceThought } from './prices.js';

const WALK_SPEED = 1.5;
const HIKE_SPEED = 1.0;
/** Guests hop on the town shuttle: trips to town are quicker than walking. */
const TOWN_SPEED = 3;
export const CROWDED = 3; // skiers per 100 square units of trail

// ---------------------------------------------------------------- scoring

/** How much a skier wants to ski a trail (0 = no way, ~1 = great). */
export function trailAppeal(skier, trail, world = null) {
  const skill = skier.guest.skill;
  const level = trail.difficulty + 1;
  const gap = level - skill;
  let w;
  let kind;
  if (gap <= -1.6) [w, kind] = [0.3, 'boring'];
  else if (gap <= -0.4) [w, kind] = [1.0, 'comfortable'];
  else if (gap <= 0.4) [w, kind] = [0.85, 'challenge'];
  else if (gap <= 0.9) [w, kind] = [0.18, 'scary'];
  else [w, kind] = [0.03, 'terrifying'];

  switch (skier.guest.preference) {
    case 'steeps':
      if (kind === 'challenge' || kind === 'scary') w *= 1.6;
      break;
    case 'groomers':
    case 'cruising':
      if (kind === 'comfortable') w *= 1.3;
      break;
    case 'speed':
      w *= 1 + trail.vertical / 70;
      break;
    case 'scenery':
      w *= 1 + trail.length / 220;
      break;
    default:
      break;
  }
  // Snow conditions: powder hounds chase fresh snow, everyone avoids ice.
  if (world) w *= surfaceEffect(trailSurface(world, trail), skier).appeal;
  return w + 0.02;
}

/** Best trail appeal from exit k of a lift (a mid-station, or the top). */
function exitAppeal(world, skier, lift, k) {
  let best = 0;
  for (const o of world.exitOptions(lift, k)) {
    const t = world.trails.get(o.trailId);
    if (t && !t.closed) best = Math.max(best, trailAppeal(skier, t, world));
  }
  return best;
}

/**
 * How much a skier wants to take a lift from station `from` (-1 = the bottom),
 * based on the best trail from any station above, and the line.
 */
export function liftAppeal(world, skier, lift, from = -1) {
  if (lift.closed || afterHours(world, lift)) return 0;
  const n = (lift.stops || []).length;
  let best = 0;
  for (let k = from + 1; k <= n; k++) best = Math.max(best, exitAppeal(world, skier, lift, k));
  if (!best) return 0;
  return best / (1 + world.waitMinutes(lift, from) / 25);
}

/** Where a rider gets off: a station above where they got on, weighted by its trails. */
export function chooseExit(world, skier, lift, from = -1) {
  const n = (lift.stops || []).length;
  const options = [];
  for (let k = from + 1; k <= n; k++) {
    const w = exitAppeal(world, skier, lift, k);
    // A slight pull toward riding higher: more vertical for the same wait.
    if (w > 0) options.push({ value: k, weight: w * (1 + 0.15 * (k - from - 1)) });
  }
  return options.length ? world.rng.weighted(options) : n;
}

// ---------------------------------------------------------------- helpers

/** After 4 PM, only lit lifts on a night-skiing evening keep turning. */
function afterHours(world, lift) {
  return world.minutes >= LIFTS_CLOSE && !liftRunning(world, lift);
}

function think(skier, text) {
  if (skier.thoughts[0] === text) return;
  skier.thoughts.unshift(text);
  if (skier.thoughts.length > 3) skier.thoughts.length = 3;
}

function moveToward(world, skier, tx, tz, speed, dt) {
  const dx = tx - skier.x;
  const dz = tz - skier.z;
  const d = Math.hypot(dx, dz);
  const step = speed * dt;
  if (d <= step || d < 0.05) {
    skier.x = tx;
    skier.z = tz;
    skier.y = world.terrain.heightAt(tx, tz);
    return true;
  }
  skier.x += (dx / d) * step;
  skier.z += (dz / d) * step;
  skier.y = world.terrain.heightAt(skier.x, skier.z);
  skier.heading = Math.atan2(dx, dz);
  return false;
}

/** Walk any waypoints (a path through town) first, then to the target. True on arrival. */
function walkRoute(world, skier, speed, dt) {
  if (skier.route?.length) {
    const p = skier.route[0];
    if (moveToward(world, skier, p.x, p.z, speed, dt)) skier.route.shift();
    return false;
  }
  return moveToward(world, skier, skier.target.x, skier.target.z, speed, dt);
}

function plaza(world) {
  const lodge = world.terrain.base.lodge;
  return { x: lodge.x + 5, z: lodge.z + 5 };
}

/** Where a guest arrives and leaves from: their car, the bus stop or the inn. */
function homeSpot(world, skier) {
  const rng = world.rng;
  if (skier.arrivedBy === 'bus') {
    const stop = busStop(world.terrain);
    return { x: stop.x + rng.range(-1.2, 1.2), z: stop.z + rng.range(-1.2, 1.2) };
  }
  if (skier.arrivedBy === 'inn') {
    const inn = homeInn(world);
    if (inn) {
      const door = doorOf(inn);
      return { x: door.x + rng.range(-0.5, 0.5), z: door.z + rng.range(-0.5, 0.5) };
    }
  }
  if (!skier.car) skier.car = carSpot(world, rng);
  return { ...skier.car };
}

function homeInn(world) {
  return [...world.town.values()].find((b) => b.type === 'inn' && b.connected !== false) || null;
}

/** The path walk from the inn's door to the base area (or back), for inn guests. */
function innRoute(world, skier, outbound) {
  const inn = skier.arrivedBy === 'inn' && homeInn(world);
  if (!inn) return [];
  const r = routeTo(world, inn);
  r.pop(); // the door itself
  return outbound ? r.reverse() : r;
}

export function placeAtBase(world, skier) {
  const home = homeSpot(world, skier);
  skier.x = home.x;
  skier.z = home.z;
  skier.route = innRoute(world, skier, true);
  skier.y = world.terrain.heightAt(skier.x, skier.z);
  // Everyone without a season pass stops at the ticket office first.
  const pz = plaza(world);
  if (skier.paid) {
    const door = officeDoor(world.terrain);
    skier.toOffice = true;
    skier.target = { x: door.x + world.rng.range(-1.2, 1.2), z: door.z + world.rng.range(-1.2, 1.2) };
  } else {
    skier.target = { x: pz.x + world.rng.range(-3, 3), z: pz.z + world.rng.range(-3, 3) };
  }
  skier.state = 'arriving';
  skier.pose = 'walk';
}

/** Where the index-th skier stands in line at station `stop` (-1 = the bottom). */
function queueSpot(lift, index, stop = -1) {
  const back = 2.6 + Math.floor(index / 2) * 0.9;
  const side = index % 2 ? 0.5 : -0.5;
  const at = stop >= 0 && lift.stops?.[stop] ? lift.stops[stop] : lift.bottom;
  // Mid-station lines form beside the station, out of the way of the cable.
  const offset = stop >= 0 ? 3.2 : 0;
  return {
    x: at.x - lift.dirX * back - lift.dirZ * (side + offset),
    z: at.z - lift.dirZ * back + lift.dirX * (side + offset),
  };
}

/** The line a skier is in (bottom or a mid-station). */
export function liftQueue(lift, stop) {
  return stop >= 0 && lift.stops?.[stop] ? lift.stops[stop].queue : lift.queue;
}

// ---------------------------------------------------------------- town visits

/** Guests inside a building right now. */
function guestsInside(world, b) {
  let n = 0;
  for (const s of world.skiers.values()) if (s.state === 'visiting' && s.visit.id === b.id && s.visit.phase === 'inside') n++;
  return n;
}

/** Head to a town building. then: 'base' (back to the plaza) or 'home'. */
function startVisit(world, skier, b, kind, minutes, then) {
  const door = doorOf(b);
  skier.state = 'visiting';
  skier.pose = 'walk';
  skier.visit = { id: b.id, kind, minutes, then, phase: 'walk' };
  // Along the path from the base area to the door.
  const route = routeTo(world, b);
  route.pop();
  skier.route = route;
  skier.target = { x: door.x + world.rng.range(-0.6, 0.6), z: door.z + world.rng.range(-0.6, 0.6) };
  const line = {
    rental: `Picking up rental skis at ${b.name}.`,
    lesson: `Off to a lesson at ${b.name}!`,
    lunch: `The lodge is full. Lunch at ${b.name} instead.`,
    bar: `Après at ${b.name}!`,
    rink: `A skate at ${b.name} before heading home.`,
  }[kind];
  if (line) think(skier, line);
}

/** What happens inside. */
function finishVisit(world, skier, b, kind) {
  // Today's tally for the building's card.
  if (b.day !== world.day) Object.assign(b, { day: world.day, guests: 0, earned: 0 });
  b.guests += 1;
  const key = kind === 'lunch' ? 'cafe' : b.type;
  const price = PRICE_ITEMS[key] ? priceOf(world, key) : 0;
  if (world.rules.money) b.earned += price;
  if (PRICE_ITEMS[key]) {
    skier.mood += priceMood(world, key);
    const said = priceThought(world, key);
    if (said) think(skier, said);
  }
  if (kind === 'rental') {
    world.earnTown(price, 'town');
    skier.mood += 3;
    think(skier, 'Fresh rental gear, perfectly fitted.');
  } else if (kind === 'lesson') {
    world.earnTown(price, 'lessons');
    const g = skier.guest;
    g.skill = Math.min(MAX_SKILL, g.skill + 0.35);
    skier.mood += 5;
    world.stats.lessons = (world.stats.lessons || 0) + 1;
    think(skier, 'My instructor was great. I finally get it!');
  } else if (kind === 'lunch') {
    skier.energy = Math.min(100, skier.energy + 35);
    skier.mood += 4;
    skier.hadLunch = true;
    world.cashFood(price);
  } else if (kind === 'bar') {
    world.earnTown(price, 'town');
    skier.mood += 6;
    think(skier, 'Cocoa and stories by the fire. What a day.');
  } else if (kind === 'rink') {
    world.earnTown(price, 'town');
    skier.mood += 5;
    think(skier, 'Skating under the lights. Lovely.');
  }
}

function updateVisit(world, skier, dt, dMin) {
  const v = skier.visit;
  const b = v && world.town.get(v.id);
  if (!b) {
    skier.state = 'base';
    skier.pose = 'walk';
    return;
  }
  if (v.phase === 'walk') {
    if (walkRoute(world, skier, TOWN_SPEED, dt)) {
      v.phase = 'inside';
      skier.timer = v.minutes;
      skier.pose = 'hidden';
    }
  } else if (v.phase === 'inside') {
    skier.timer -= dMin;
    if (skier.timer <= 0) {
      finishVisit(world, skier, b, v.kind);
      skier.pose = 'walk';
      // Back along the path to the base area.
      const back = routeTo(world, b);
      back.pop();
      skier.route = back.reverse();
      if (v.then === 'home') return goHome(world, skier, false);
      v.phase = 'back';
      const pz = plaza(world);
      skier.target = { x: pz.x + world.rng.range(-3, 3), z: pz.z + world.rng.range(-3, 3) };
    }
  } else if (walkRoute(world, skier, TOWN_SPEED, dt)) {
    skier.state = 'base';
    skier.visit = null;
  }
}

/** Evening: a guest still in town finishes up at once so the day can end. */
export function wrapUpVisit(world, skier) {
  const v = skier.visit;
  const b = v && world.town.get(v.id);
  if (b && v.phase !== 'back') finishVisit(world, skier, b, v.kind);
  skier.visit = null;
  skier.state = 'gone';
}

/** Least busy open building of a type, or null. */
function pickBuilding(world, type, cap = Infinity) {
  let best = null;
  let bestN = Infinity;
  for (const b of openBuildings(world, type)) {
    const n = guestsInside(world, b);
    if (n < cap && n < bestN) [best, bestN] = [b, n];
  }
  return best;
}

/** First thing on arrival: beginners rent gear and book a lesson if the town has them. */
function morningErrands(world, skier) {
  const skill = skier.guest.skill;
  if (!skier.rented) {
    skier.rented = true;
    const shop = skill < 1.6 ? pickBuilding(world, 'rental') : null;
    if (shop && world.rng.chance(buyChance(world, 'rental', 0.7))) {
      startVisit(world, skier, shop, 'rental', world.rng.range(6, 12), 'base');
      return true;
    }
  }
  if (!skier.lessoned) {
    skier.lessoned = true;
    const school = skill < 2.2 && (world.lessonsLeft || 0) > 0 ? pickBuilding(world, 'school') : null;
    if (school && world.rng.chance(buyChance(world, 'school', skill < 1 ? 0.6 : 0.35))) {
      world.lessonsLeft -= 1;
      startVisit(world, skier, school, 'lesson', world.rng.range(55, 80), 'base');
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- decisions

function decideAtBase(world, skier) {
  skier.trailId = null;
  if (world.minutes < LIFTS_CLOSE - 60 && morningErrands(world, skier)) return;
  if (world.minutes >= closingFor(world, skier) - 8 || skier.energy < 12 || skier.mood < 15) {
    if (skier.mood < 15) think(skier, "I'm not having fun. Heading home.");
    else if (skier.energy < 12) think(skier, "I'm worn out. Great day though!");
    goHome(world, skier);
    return;
  }
  if (!skier.hadLunch && world.minutes > 11 * 60 + 30 && skier.energy < 80) {
    const tier = LODGE_TIERS[world.lodge.tier];
    let inside = 0;
    for (const s of world.skiers.values()) if (s.state === 'lodge') inside++;
    if (world.lodge.closed || inside >= tier.seats) {
      // The lodge is full: try a café in town.
      const cafe = pickBuilding(world, 'cafe', BUILDINGS.cafe.seats);
      if (cafe && world.rng.chance(buyChance(world, 'cafe', 1))) return startVisit(world, skier, cafe, 'lunch', world.rng.range(25, 40), 'base');
      if (cafe) return packedLunch(world, skier, 'cafe');
      // No seat: grab a snack outside and carry on, a little grumpier.
      skier.hadLunch = true;
      skier.energy = Math.min(100, skier.energy + 12);
      skier.mood -= 6;
      world.stats.lodgeFull = (world.stats.lodgeFull || 0) + 1;
      think(skier, world.lodge.closed ? 'The lodge is closed today. Just a granola bar for lunch.' : 'The lodge is packed! No seats anywhere.');
      return;
    }
    if (!world.rng.chance(buyChance(world, 'lunch', 1))) return packedLunch(world, skier, 'lunch');
    skier.state = 'lodge';
    skier.timer = world.rng.range(25, 45);
    skier.pose = 'hidden';
    think(skier, 'Lunch break at the lodge.');
    return;
  }
  if (world.minutes < LIFTS_OPEN) {
    skier.state = 'idle';
    skier.pose = 'stand';
    skier.timer = LIFTS_OPEN - world.minutes + world.rng.range(0, 6);
    think(skier, 'Waiting for the lifts to open.');
    return;
  }
  const options = world
    .baseLifts()
    .map((lift) => ({ value: lift, weight: liftAppeal(world, skier, lift) }))
    .filter((o) => o.weight > 0);
  if (!options.length) {
    // Lifts closed for upgrades are easier to forgive than an empty mountain.
    const underWork = [...world.lifts.values()].some((l) => l.closed);
    skier.mood -= underWork ? 8 : 20;
    world.stats.noLiftLeft += 1;
    if (underWork) world.stats.closedLeft = (world.stats.closedLeft || 0) + 1;
    think(skier, underWork ? 'The lifts are closed for work today. Oh well.' : "There's nothing to ski here yet.");
    goHome(world, skier);
    return;
  }
  const lift = world.rng.weighted(options);
  if (options.every((o) => o.weight < 0.25)) think(skier, 'Nothing here really suits me.');
  skier.state = 'walking';
  skier.liftId = lift.id;
  skier.pose = 'walk';
}

/** Lunch is too dear: a sandwich from the car instead, a little less cheerful. */
function packedLunch(world, skier, key) {
  skier.hadLunch = true;
  skier.energy = Math.min(100, skier.energy + 20);
  skier.mood -= 2;
  world.stats.skippedLunch = (world.stats.skippedLunch || 0) + 1;
  think(skier, priceThought(world, key, false) + ' I brought sandwiches.');
}

function goHome(world, skier, apres = true) {
  // After the lifts close, some guests stop in town on the way home.
  if (apres && world.minutes > LIFTS_CLOSE - 75 && skier.mood >= 15) {
    const bar = pickBuilding(world, 'bar', 30);
    const rink = pickBuilding(world, 'rink', 40);
    const r = world.rng.next();
    if (bar && r < 0.45 * buyFactor(world, 'bar')) return startVisit(world, skier, bar, 'bar', world.rng.range(30, 50), 'home');
    if (rink && r > 1 - 0.3 * buyFactor(world, 'rink')) return startVisit(world, skier, rink, 'rink', world.rng.range(25, 40), 'home');
  }
  skier.state = 'leaving';
  skier.pose = 'walk';
  skier.target = homeSpot(world, skier);
  // Leaving from town: back along the path first. Inn guests walk the path home.
  skier.route = [...(skier.route || []), ...innRoute(world, skier, false)];
}

function startTrail(world, skier, trailId, s, fromRun = false) {
  const trail = world.trails.get(trailId);
  if (!trail) return startHike(world, skier, 'The trail I wanted is gone.');
  const surface = trailSurface(world, trail);
  const feel = surfaceEffect(surface, skier);
  skier.mood += feel.mood + weatherMood(world);
  skier.runFall = feel.fall;
  trackRun(trail);
  if (world.rng.chance(0.3)) {
    const line = surfaceThought(world, skier, trail, surface, feel);
    if (line) think(skier, line);
  }
  skier.state = 'skiing';
  skier.pose = 'ski';
  skier.trailId = trailId;
  skier.s = s;
  skier.nextExit = 0;
  const exits = world.network.exits.get(trailId) || [];
  while (skier.nextExit < exits.length && exits[skier.nextExit].s <= s + 0.01) skier.nextExit++;
  if (!fromRun) {
    skier.runMaxLevel = 0;
    skier.runFalls = 0;
  }
  if (skier.speed < 0.5) skier.speed = 1;
}

function surfaceThought(world, skier, trail, surface, feel) {
  const n = trail.name;
  switch (surface) {
    case 'powder':
      return feel.mood > 0 ? `Fresh powder on ${n}! Best day ever.` : `So much deep snow on ${n}. I keep sinking!`;
    case 'groomed':
      return `Fresh corduroy on ${n}!`;
    case 'bumps':
      return feel.mood > 0 ? `Great moguls on ${n}.` : `${n} is all bumps and ruts.`;
    case 'icy':
      return `${n} is sheet ice. Scraping all the way down.`;
    case 'slush':
      return `${n} is slushy this afternoon.`;
    case 'thin':
      return `Rocks showing through on ${n}. Careful!`;
    default: {
      const w = world.weather?.today;
      if (w?.type === 'sun' && world.rng.chance(0.4)) return 'What a bluebird day!';
      if (w && WEATHER[w.type].wind && world.rng.chance(0.4)) return 'Brr, this wind is brutal.';
      return null;
    }
  }
}

function chooseAtTop(world, skier, lift, k = (lift.stops || []).length) {
  const options = world.exitOptions(lift, k);
  if (!options.length) return startHike(world, skier, "There's no trail down from this lift!");
  const pick = world.rng.weighted(
    options
      .map((o) => {
        const t = world.trails.get(o.trailId);
        return { value: o, weight: t && !t.closed ? trailAppeal(skier, t, world) : 0 };
      })
      .filter((o) => o.weight > 0),
  );
  if (!pick) return startHike(world, skier, "There's no trail down from this lift!");
  const trail = world.trails.get(pick.trailId);
  const gap = trail.difficulty + 1 - skier.guest.skill;
  if (gap > 0.9) think(skier, `${trail.name} looks way too hard for me...`);
  else if (gap > 0.4) think(skier, `${trail.name} looks scary.`);
  else if (gap > -0.4) think(skier, `Let's try ${trail.name}!`);
  startTrail(world, skier, pick.trailId, pick.s);
}

function startHike(world, skier, reason) {
  skier.state = 'hiking';
  skier.pose = 'walk';
  skier.target = null;
  skier.mood -= 6;
  world.stats.hiked += 1;
  if (reason) think(skier, reason);
}

/** A run is done: learn from it and update mood. */
function finishRun(world, skier) {
  if (!skier.runMaxLevel) return;
  const g = skier.guest;
  const gap = skier.runMaxLevel - g.skill;
  let learn;
  if (gap > 0.6) {
    learn = 0.05;
    skier.mood -= 3 + skier.runFalls * 2;
    think(skier, skier.runFalls ? 'That was terrifying. I fell so many times.' : 'Phew, I survived that one.');
  } else if (gap > -0.4) {
    learn = 0.07;
    skier.mood += 5 - skier.runFalls * 2;
    think(skier, skier.runFalls ? 'Tough run, but I am getting better.' : 'Great run! I feel like I am improving.');
  } else if (gap > -1.6) {
    learn = 0.02;
    skier.mood += 3;
    think(skier, 'Nice cruise.');
  } else {
    learn = 0.006;
    skier.mood += 0.5;
    think(skier, 'A bit boring for me.');
  }
  g.skill = Math.min(MAX_SKILL, g.skill + learn);
  skier.runs += 1;
  world.stats.runs += 1;
  skier.energy -= 2;
  skier.runMaxLevel = 0;
  skier.runFalls = 0;
}

/** Get in line for a lift at the bottom (stop -1) or at a mid-station. */
function joinLift(world, skier, lift, stop = -1) {
  if (stop >= (lift.stops || []).length) stop = -1;
  if (!liftRunning(world, lift) || !liftAppeal(world, skier, lift, stop)) {
    const why = lift.closed
      ? 'This lift is closed for work today.'
      : world.nightToday && !lift.lights && world.minutes >= LIFTS_CLOSE
      ? 'This lift isn’t lit for night skiing. Walking down.'
      : liftRunning(world, lift)
      ? 'This lift goes nowhere.'
      : 'The lift is closed. Walking down.';
    return startHike(world, skier, why);
  }
  skier.state = 'queue';
  skier.liftId = lift.id;
  skier.boardStop = stop;
  skier.waitMinutes = 0;
  skier.pose = 'stand';
  liftQueue(lift, stop).push(skier.id);
}

function handleTrailEnd(world, skier, trail) {
  const end = trail.end;
  if (end.kind === 'trail') {
    if (world.trails.has(end.trailId)) return startTrail(world, skier, end.trailId, end.s, true);
    return startHike(world, skier, 'This trail is a dead end!');
  }
  if (end.kind === 'lift') {
    finishRun(world, skier);
    const lift = world.lifts.get(end.liftId);
    if (!lift) return startHike(world, skier, 'This trail is a dead end!');
    if (wantsToStop(world, skier)) return startHike(world, skier, 'Time to head down.');
    return joinLift(world, skier, lift, end.stop ?? -1);
  }
  if (end.kind === 'base') {
    finishRun(world, skier);
    skier.state = 'base';
    skier.pose = 'walk';
    return;
  }
  startHike(world, skier, 'This trail is a dead end!');
}

function wantsToStop(world, skier) {
  return world.minutes >= closingFor(world, skier) - 8 || skier.energy < 12 || skier.mood < 15;
}

function handleExit(world, skier, trail, exit) {
  if (exit.kind === 'trail') {
    const other = world.trails.get(exit.trailId);
    if (!other || other.closed) return false;
    const stay = trailAppeal(skier, trail) * 1.7;
    const go = trailAppeal(skier, other);
    if (world.rng.next() * (stay + go) < go) {
      // Branch trails start where they leave this trail, so begin at s = 0.
      startTrail(world, skier, other.id, 0, true);
      return true;
    }
    return false;
  }
  if (exit.kind === 'lift') {
    const lift = world.lifts.get(exit.liftId);
    if (!lift || !liftRunning(world, lift) || wantsToStop(world, skier)) return false;
    const stop = exit.stop ?? -1;
    const go = liftAppeal(world, skier, lift, stop) * 0.8;
    const stay = 0.6;
    if (go > 0 && world.rng.next() * (stay + go) < go) {
      finishRun(world, skier);
      joinLift(world, skier, lift, stop);
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- update

export function updateSkier(world, skier, dt, dMin) {
  skier.energy -= dMin * (skier.state === 'skiing' ? 0.12 : 0.04);
  skier.mood = Math.max(0, Math.min(100, skier.mood));

  switch (skier.state) {
    case 'arriving': {
      if (walkRoute(world, skier, WALK_SPEED, dt)) {
        if (skier.toOffice) {
          // Ticket bought: on to the lifts.
          skier.toOffice = false;
          const pz = plaza(world);
          skier.target = { x: pz.x + world.rng.range(-3, 3), z: pz.z + world.rng.range(-3, 3) };
        } else {
          skier.state = 'base';
        }
      }
      break;
    }
    case 'base':
      decideAtBase(world, skier);
      break;
    case 'idle':
      skier.timer -= dMin;
      if (skier.timer <= 0) skier.state = 'base';
      break;
    case 'walking': {
      const lift = world.lifts.get(skier.liftId);
      if (!lift) {
        skier.state = 'base';
        break;
      }
      const spot = queueSpot(lift, lift.queue.length);
      if (moveToward(world, skier, spot.x, spot.z, WALK_SPEED, dt)) joinLift(world, skier, lift, -1);
      break;
    }
    case 'queue': {
      const lift = world.lifts.get(skier.liftId);
      if (!lift) {
        startHike(world, skier, 'The lift was removed!');
        break;
      }
      if (skier.liftClosed) {
        skier.liftClosed = false;
        startHike(world, skier, 'The lift closed while I was in line.');
        break;
      }
      skier.waitMinutes += dMin;
      if (skier.waitMinutes > 15) skier.mood -= dMin * 0.12;
      const stop = skier.boardStop ?? -1;
      const idx = liftQueue(lift, stop).indexOf(skier.id);
      const spot = queueSpot(lift, Math.max(0, idx), stop);
      moveToward(world, skier, spot.x, spot.z, WALK_SPEED, dt);
      skier.heading = Math.atan2(lift.dirX, lift.dirZ);
      skier.pose = 'stand';
      break;
    }
    case 'riding': {
      const lift = world.lifts.get(skier.liftId);
      if (!lift) {
        startHike(world, skier, 'The lift was removed!');
        break;
      }
      if (skier.waitMinutes !== null) {
        world.stats.longestWait = Math.max(world.stats.longestWait, skier.waitMinutes);
        if (skier.waitMinutes > 15) think(skier, `That line took ${Math.round(skier.waitMinutes)} minutes!`);
        skier.waitMinutes = null;
      }
      if (skier.arrivedAtTop) {
        skier.arrivedAtTop = false;
        const k = skier.arriveStop ?? (lift.stops || []).length;
        const at = world.exitPoint(lift, k);
        skier.x = at.x;
        skier.z = at.z;
        skier.y = at.y;
        skier.speed = 0;
        chooseAtTop(world, skier, lift, k);
        break;
      }
      const c = world.chairPosition(lift, skier.chair);
      const spec = LIFT_TYPES[lift.type];
      const off = (skier.seat - (spec.seats - 1) / 2) * 0.55;
      skier.x = c.x - lift.dirZ * off;
      skier.z = c.z + lift.dirX * off;
      skier.y = c.y;
      skier.heading = c.heading;
      // Gondola riders sit inside the cabin.
      skier.pose = spec.enclosed ? 'hidden' : 'sit';
      break;
    }
    case 'skiing':
      updateSkiing(world, skier, dt, dMin);
      break;
    case 'fallen':
      skier.timer -= dt;
      if (skier.timer <= 0) {
        skier.state = 'skiing';
        skier.pose = 'ski';
      }
      break;
    case 'injured':
    case 'sled':
      // Patrol (patrol.js) looks after them from here.
      break;
    case 'hiking': {
      const pz = plaza(world);
      if (!skier.target) skier.target = { x: pz.x + world.rng.range(-3, 3), z: pz.z + world.rng.range(-3, 3) };
      skier.mood -= dMin * 0.04;
      if (moveToward(world, skier, skier.target.x, skier.target.z, HIKE_SPEED, dt)) {
        skier.target = null;
        skier.state = 'base';
      }
      break;
    }
    case 'lodge':
      skier.timer -= dMin;
      if (skier.timer <= 0) {
        const tier = LODGE_TIERS[world.lodge.tier];
        skier.energy = Math.min(100, skier.energy + 35);
        skier.mood += 4 + tier.mood + priceMood(world, 'lunch');
        skier.hadLunch = true;
        world.cashFood(priceOf(world, 'lunch'));
        const said = priceThought(world, 'lunch');
        if (said) think(skier, said);
        skier.state = 'base';
        skier.pose = 'walk';
        const pz = plaza(world);
        skier.x = pz.x;
        skier.z = pz.z;
      }
      break;
    case 'leaving':
      if (walkRoute(world, skier, WALK_SPEED, dt)) skier.state = 'gone';
      break;
    case 'visiting':
      updateVisit(world, skier, dt, dMin);
      break;
    default:
      break;
  }
}

function updateSkiing(world, skier, dt, dMin) {
  const trail = world.trails.get(skier.trailId);
  if (!trail) return startHike(world, skier, 'The trail disappeared!');
  const skill = skier.guest.skill;
  const here = pointAt(trail.path, skier.s);
  const slope = trail.slopes[Math.min(trail.slopes.length - 1, here.index)] || 0;

  // Speed: better skiers go faster; steeper is faster, but cautious skiers brake.
  const comfort = Math.max(0.35, Math.min(1, 1.2 - (difficultyForSlope(slope) + 1 - skill) * 0.4));
  const target = (1.4 + skill * 0.9) * (0.5 + slope / 22) * comfort;
  const cap = 2.2 + skill * 1.6;
  const want = Math.max(1, Math.min(cap, target));
  skier.speed += (want - skier.speed) * Math.min(1, dt * 1.5);

  const prevS = skier.s;
  skier.s += skier.speed * dt;

  // Decisions at branches and lifts we just passed.
  const exits = world.network.exits.get(trail.id) || [];
  while (skier.nextExit < exits.length && exits[skier.nextExit].s <= skier.s) {
    const exit = exits[skier.nextExit++];
    if (exit.s < prevS - 0.01) continue;
    if (handleExit(world, skier, trail, exit)) return;
  }

  // Track the hardest pitch on this run and roll for falls.
  const level = difficultyForSlope(slope) + 1;
  skier.runMaxLevel = Math.max(skier.runMaxLevel || 0, level);
  const gap = level - skill;
  const fallRate = (gap > 0.4 ? 0.028 * gap * gap + 0.006 : 0.001) * (skier.runFall ?? 1);

  // Crowded trails are no fun.
  if (trail.crowd > CROWDED) {
    skier.mood -= dMin * 0.05 * (trail.crowd - CROWDED);
    if (world.rng.next() < dt * 0.03) think(skier, `${trail.name} is way too crowded.`);
  }
  if (world.rng.next() < fallRate * dt) {
    skier.falls += 1;
    skier.runFalls = (skier.runFalls || 0) + 1;
    world.stats.falls += 1;
    skier.mood -= 4;
    skier.speed = 0;
    const injuryChance = world.rules.injuries ? (gap > 1 ? 0.08 : 0.01) * (trail.nets ? 0.35 : 1) : 0;
    if (world.rng.next() < injuryChance) {
      world.stats.injuries += 1;
      reportInjury(world, skier);
      think(skier, 'Ouch! I think I hurt my knee.');
      world.notify(`${skier.guest.name} was injured on ${trail.name}.`);
    } else {
      skier.state = 'fallen';
      skier.pose = 'fallen';
      skier.timer = 2.5;
      if (gap > 0.4) think(skier, `${trail.name} is too steep for me!`);
    }
    return;
  }

  if (skier.s >= trail.length) {
    skier.s = trail.length;
    placeOnTrail(world, skier, trail, dt);
    return handleTrailEnd(world, skier, trail);
  }
  placeOnTrail(world, skier, trail, dt);
}

function placeOnTrail(world, skier, trail, dt) {
  const p = pointAt(trail.path, skier.s);
  const half = trail.width / 2 - 0.6;
  const skill = skier.guest.skill;
  skier.carvePhase += dt * (1 + skier.speed * 0.35);
  const amp = 0.35 + 0.25 * Math.min(skill, 3);
  // Ease toward the ends so trail connections line up.
  const edge = Math.min(1, skier.s / 3, (trail.length - skier.s) / 3);
  const off = Math.max(-half, Math.min(half, skier.lane * half * 0.7 + Math.sin(skier.carvePhase) * amp)) * edge;
  skier.x = p.x - p.dirZ * off;
  skier.z = p.z + p.dirX * off;
  skier.y = world.terrain.heightAt(skier.x, skier.z);
  skier.heading = Math.atan2(p.dirX, p.dirZ) - Math.cos(skier.carvePhase) * 0.45;
  skier.pose = skier.state === 'skiing' ? 'ski' : skier.pose;
}

// ---------------------------------------------------------------- describing

/** A sentence about what the skier is doing, for the inspect panel. */
export function describeSkier(world, skier) {
  const trail = skier.trailId ? world.trails.get(skier.trailId) : null;
  const lift = skier.liftId ? world.lifts.get(skier.liftId) : null;
  switch (skier.state) {
    case 'arriving':
      if (skier.toOffice) return 'Off to the ticket office';
      return skier.arrivedBy === 'bus' ? 'Off the bus, heading for the lifts' : skier.arrivedBy === 'inn' ? 'Walking over from the inn' : 'Heading for the lifts';
    case 'idle':
      return 'Waiting for the lifts to open';
    case 'base':
      return 'Deciding what to do next';
    case 'walking':
      return lift ? `Walking to ${lift.name}` : 'Walking';
    case 'queue': {
      if (!lift) return 'Waiting in line';
      const pos = liftQueue(lift, skier.boardStop ?? -1).indexOf(skier.id) + 1;
      return `In line for ${lift.name} (#${pos}, waited ${Math.round(skier.waitMinutes)} min)`;
    }
    case 'riding':
      return lift ? `Riding ${lift.name}` : 'Riding a lift';
    case 'skiing':
      return trail ? `Skiing ${trail.name} (${DIFFICULTIES[trail.difficulty].name})` : 'Skiing';
    case 'fallen':
      return trail ? `Fell on ${trail.name}, getting back up` : 'Getting back up';
    case 'injured': {
      const inc = world.patrol?.incidents.find((i) => i.skierId === skier.id);
      const wait = inc ? Math.round(world.minutes - inc.at) : 0;
      if (inc?.state === 'help') return 'Injured: ski patrol is treating them';
      if (inc?.state === 'coming') return `Injured: ski patrol is on the way (${wait} min so far)`;
      if (inc?.state === 'ambulance') return `Injured: waiting ${wait} min for the valley ambulance`;
      return `Injured, waiting for help (${wait} min)`;
    }
    case 'sled':
      return 'Riding the patrol toboggan down';
    case 'hiking':
      return 'Walking down to the base';
    case 'lodge':
      return 'Having lunch at the lodge';
    case 'leaving':
      return 'Heading home';
    case 'visiting': {
      const b = world.town.get(skier.visit?.id);
      const name = b ? b.name : 'town';
      if (skier.visit?.phase === 'walk') return `Heading to ${name}`;
      if (skier.visit?.phase === 'back') return 'Heading back to the lifts';
      return { rental: `Renting gear at ${name}`, lesson: `Taking a lesson at ${name}`, lunch: `Having lunch at ${name}`, bar: `Après at ${name}`, rink: `Skating at ${name}` }[skier.visit?.kind] || `At ${name}`;
    }
    default:
      return '';
  }
}

export function skierSummary(skier) {
  const g = skier.guest;
  return {
    name: g.name,
    level: skillName(g.skill),
    skill: g.skill,
    preference: g.preference,
    mood: skier.mood,
    energy: skier.energy,
    runs: skier.runs,
    falls: skier.falls,
    visits: g.visits,
    improved: g.skill - skier.skillAtArrival,
  };
}
