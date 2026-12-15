import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { buyUpgrade, startResearch, upgradeOptions } from '../src/sim/business.js';
import { FREE_STAFF, QUIT_DAYS, assignStaff, beds, fire, hire, housedIds, staffNeeds } from '../src/sim/staff.js';
import { MAP_TYPES, Terrain } from '../src/sim/terrain.js';
import { buildPath, difficultyForSlope, rateTrail, resample } from '../src/sim/network.js';

/** A small resort on seed 1: one lift from the valley and one trail back down. */
function demoWorld() {
  const w = new World(1);
  const lift = w.addLift({ x: 128, z: 128 }, { x: 60, z: 60 });
  assert.ok(lift.ok, lift.error);
  const pts = [];
  for (let k = 0; k <= 60; k++) {
    const f = k / 60;
    pts.push({ x: 60 + 72 * f + Math.sin(f * 9) * 6, z: 60 + 74 * f - Math.sin(f * 9) * 6 });
  }
  const trail = w.addTrail(pts);
  assert.ok(trail.ok, trail.error);
  return { w, lift: lift.lift, trail: trail.trail };
}

test('same seed makes the same mountain', () => {
  const a = new Terrain({ seed: 99 });
  const b = new Terrain({ seed: 99 });
  assert.equal(a.heightAt(50.5, 70.25), b.heightAt(50.5, 70.25));
  assert.equal(a.trees.length, b.trees.length);
});

test('summit is high and the valley is flat', () => {
  const t = new Terrain({ seed: 5 });
  assert.ok(t.heightAt(20, 20) > 30);
  assert.ok(t.isValley(135, 135));
});

test('difficulty follows slope thresholds', () => {
  assert.equal(difficultyForSlope(8), 0);
  assert.equal(difficultyForSlope(18), 1);
  assert.equal(difficultyForSlope(27), 2);
  assert.equal(difficultyForSlope(40), 3);
});

test('a traverse rates easier than the fall line', () => {
  // A plain 26.6° slope falling toward +z.
  const plane = { heightAt: (x, z) => 100 - 0.5 * z };
  const straight = rateTrail(buildPath(plane, resample([{ x: 0, z: 0 }, { x: 0, z: 60 }])));
  const traverse = rateTrail(buildPath(plane, resample([{ x: 0, z: 0 }, { x: 60, z: 60 }])));
  assert.equal(straight.difficulty, 2); // black
  assert.equal(traverse.difficulty, 1); // blue
  assert.ok(traverse.maxSlope < straight.maxSlope);
});

test('lift stations swap so the bottom is the low end', () => {
  const w = new World(1);
  const r = w.addLift({ x: 60, z: 60 }, { x: 128, z: 128 });
  assert.ok(r.ok);
  assert.ok(r.lift.bottom.y < r.lift.top.y);
});

test('trails must start at a lift top or another trail', () => {
  const w = new World(1);
  const r = w.addTrail([{ x: 60, z: 60 }, { x: 130, z: 130 }]);
  assert.equal(r.ok, false);
});

test('trails cannot climb', () => {
  const { w, lift } = demoWorld();
  const r = w.addTrail([{ x: lift.top.x, z: lift.top.z }, { x: 20, z: 20 }]);
  assert.equal(r.ok, false);
});

test('branches attach to their parent trail', () => {
  const { w, trail } = demoWorld();
  const mid = trail.path[Math.floor(trail.path.length / 3)];
  const r = w.addTrail([{ x: mid.x, z: mid.z }, { x: mid.x + 10, z: mid.z + 25 }, { x: 140, z: 128 }]);
  assert.ok(r.ok, r.error);
  assert.equal(r.trail.start.kind, 'trail');
  assert.equal(r.trail.start.trailId, trail.id);
  assert.ok(w.network.exits.get(trail.id).some((e) => e.kind === 'trail' && e.trailId === r.trail.id));
});

test('a full day runs: skiers ride, ski, and improve', () => {
  const { w } = demoWorld();
  while (w.phase === 'running') w.update(0.25);
  const s = w.lastSummary;
  assert.ok(s.visitors > 20, `visitors ${s.visitors}`);
  assert.ok(s.runs > s.visitors, `runs ${s.runs}`);
  assert.equal(w.skiers.size, 0);
  const improved = [...w.guests.values()].filter((g) => g.totalRuns > 0);
  assert.ok(improved.length > 0);
});

test('the gentle ground above the lodge counts as the base area', () => {
  const t = new Terrain({ seed: 1 });
  const lodge = t.base.lodge;
  assert.ok(t.isBaseArea(lodge.x - 8, lodge.z - 8));
  assert.ok(!t.isBaseArea(40, 40));
});

test('a draft trail can pause before reaching an end', () => {
  const { w, lift } = demoWorld();
  const top = lift.top;
  const draft = [{ x: top.x, z: top.z }, { x: top.x + 8, z: top.z + 10 }, { x: top.x + 14, z: top.z + 20 }];
  assert.ok(w.checkDraft(draft).ok);
  assert.equal(w.planTrail(draft).code, 'end');
  assert.equal(w.checkDraft([...draft, { x: top.x - 20, z: top.z - 20 }]).code, 'uphill');
});

test('removing a lift sends its riders walking', () => {
  const { w, lift } = demoWorld();
  while (w.minutes < 10 * 60) w.update(0.25);
  w.removeLift(lift.id);
  for (const s of w.skiers.values()) assert.notEqual(s.state, 'riding');
  for (let k = 0; k < 200; k++) w.update(0.25);
});

// ---------------------------------------------------------------- economy

test('building costs money and is refused when you cannot afford it', () => {
  const w = new World(1);
  const start = w.cash;
  const plan = w.planLift({ x: 128, z: 128 }, { x: 60, z: 60 });
  assert.ok(plan.cost > 0);
  const lift = w.addLift({ x: 128, z: 128 }, { x: 60, z: 60 });
  assert.equal(w.cash, start - plan.cost);
  w.cash = 100;
  const again = w.addLift({ x: 120, z: 132 }, { x: 70, z: 50 });
  assert.equal(again.ok, false);
  assert.equal(again.code, 'money');
  assert.equal(w.cash, 100);
  w.removeLift(lift.lift.id);
  assert.equal(w.cash, 100 + Math.round(plan.cost * 0.25));
});

test('a day of skiing sells tickets and pays the bills', () => {
  const { w } = demoWorld();
  while (w.phase === 'running') w.update(0.25);
  const f = w.lastSummary.finance;
  assert.equal(f.ledger.tickets, w.lastSummary.visitors * w.ticketPrice);
  assert.ok(f.ledger.upkeep > 0);
  assert.ok(f.reputation >= 0 && f.reputation <= 5);
});

test('upgrades close the structure until tomorrow, then apply', () => {
  const { w, lift, trail } = demoWorld();
  const opts = upgradeOptions(w, { kind: 'lift', id: lift.id });
  assert.equal(opts[0].id, 'lift:quad');
  assert.ok(buyUpgrade(w, { kind: 'lift', id: lift.id }, 'lift:quad').ok);
  assert.ok(lift.closed);
  assert.equal(lift.type, 'double');
  // The next tier needs research.
  const next = upgradeOptions(w, { kind: 'lift', id: lift.id });
  assert.ok(next[0].locked);
  assert.ok(buyUpgrade(w, { kind: 'trail', id: trail.id }, 'trail:widen').ok);
  while (w.phase === 'running') w.update(0.25);
  w.nextDay();
  assert.equal(lift.type, 'quad');
  assert.equal(lift.closed, false);
  assert.ok(trail.wide && trail.width > 5);
  assert.equal(trail.closed, false);
});

test('research unlocks upgrades and only one project runs at a time', () => {
  const { w, lift } = demoWorld();
  assert.ok(upgradeOptions(w, { kind: 'trail', id: [...w.trails.keys()][0] }).find((o) => o.id === 'trail:nets').locked);
  assert.ok(startResearch(w, 'nets').ok);
  assert.equal(startResearch(w, 'snowcats').ok, false);
  assert.equal(startResearch(w, 'gondola').ok, false);
  while (w.phase === 'running') w.update(0.25);
  w.nextDay();
  assert.ok(w.research.done.has('nets'));
  assert.ok(!upgradeOptions(w, { kind: 'trail', id: [...w.trails.keys()][0] }).find((o) => o.id === 'trail:nets').locked);
  assert.ok(lift);
});

test('regrading takes the edge off a steep trail', () => {
  const { w, trail } = demoWorld();
  w.research.done.add('earthworks');
  const before = trail.maxSlope;
  // Earthworks are a summer project.
  assert.ok(!buyUpgrade(w, { kind: 'trail', id: trail.id }, 'trail:regrade').ok);
  w._enterSummer(0);
  assert.ok(buyUpgrade(w, { kind: 'trail', id: trail.id }, 'trail:regrade').ok);
  assert.ok(!trail.closed, 'summer work does not close the trail');
  w.update(0.25);
  for (let k = 0; k < 100 && w.season.month === 0; k++) w.update(0.25);
  assert.equal(trail.regrade, 1);
  assert.ok(trail.maxSlope <= before - 2.99);
  assert.ok(trail.slopes.every((d) => d <= trail.maxSlope + 1e-9));
});

test('going broke triggers the one-time rescue loan, then game over', () => {
  const { w } = demoWorld();
  w.cash = -5000;
  while (w.phase === 'running') w.update(0.25);
  const loan = w.lastSummary.finance.loanEvent;
  assert.ok(loan && loan.amount > 0);
  assert.ok(w.cash > 0 && w.loan);
  w.nextDay();
  w.cash = -100000;
  while (w.phase === 'running') w.update(0.25);
  assert.ok(w.gameOver);
});

test('a higher ticket price draws fewer guests', () => {
  const a = demoWorld().w;
  const b = demoWorld().w;
  b.ticketPrice = 120;
  const usable = 1;
  assert.ok(b._baseDemand(usable, 1) < a._baseDemand(usable, 1));
});

// ---------------------------------------------------------------- setup options

test('every map type makes a mountain with a usable base area', () => {
  for (const type of Object.keys(MAP_TYPES)) {
    const t = new Terrain({ seed: 7, type });
    const lodge = t.base.lodge;
    assert.ok(t.isBaseArea(lodge.x - 8, lodge.z - 8), type);
    assert.ok(t.heightAt(30, 30) > t.heightAt(140, 140) + 10, type);
  }
});

test('free play builds without spending and sends no bills', () => {
  const w = new World(1, { rules: { money: false } });
  assert.ok(w.addLift({ x: 128, z: 128 }, { x: 60, z: 60 }).ok);
  assert.equal(w.cash, 0);
  while (w.phase === 'running') w.update(0.25);
  assert.equal(w.cash, 0);
  assert.ok(!w.gameOver);
});

test('rules: all unlocked, no injuries, keep going when broke', () => {
  const w = new World(1, { rules: { unlockAll: true, injuries: false, broke: 'debt' } });
  const lift = w.addLift({ x: 128, z: 128 }, { x: 60, z: 60 }).lift;
  const pts = [];
  for (let k = 0; k <= 60; k++) {
    const f = k / 60;
    pts.push({ x: 60 + 72 * f + Math.sin(f * 9) * 6, z: 60 + 74 * f - Math.sin(f * 9) * 6 });
  }
  w.addTrail(pts);
  lift.type = 'hsquad';
  // Everything is unlocked, but a gondola is still a summer project.
  assert.match(upgradeOptions(w, { kind: 'lift', id: lift.id })[0].locked, /Summer/);
  const endless = new World(1, { rules: { unlockAll: true, seasons: false } });
  const l2 = endless.addLift({ x: 128, z: 128 }, { x: 60, z: 60 }).lift;
  l2.type = 'hsquad';
  assert.equal(upgradeOptions(endless, { kind: 'lift', id: l2.id })[0].locked, null);
  w.cash = -50000;
  while (w.phase === 'running') w.update(0.25);
  assert.equal(w.lastSummary.injuries, 0);
  assert.ok(!w.gameOver && w.cash < 0 && !w.loan);
});

test('anything can be renamed', () => {
  const { w, lift, trail } = demoWorld();
  assert.equal(w.rename({ kind: 'lift', id: lift.id }, '  The   Old Double '), 'The Old Double');
  assert.equal(lift.name, 'The Old Double');
  w.rename({ kind: 'trail', id: trail.id }, 'Grandma’s Way');
  w.rename({ kind: 'lodge' }, 'Fondue Hut');
  w.rename({ kind: 'resort' }, 'Moose Mountain');
  assert.equal(trail.name, 'Grandma’s Way');
  assert.equal(w.lodge.name, 'Fondue Hut');
  assert.equal(w.resortName, 'Moose Mountain');
  assert.equal(w.rename({ kind: 'lift', id: lift.id }, '   '), null);
  const guest = [...w.guests.values()][0];
  w.rename({ kind: 'skier', id: guest.id }, 'Big Steve');
  assert.equal(guest.name, 'Big Steve');
});

// ---------------------------------------------------------------- save / load

import { saveToJson, loadWorld, saveSummary, serializeWorld } from '../src/sim/save.js';

test('a saved game loads back to the same resort, mid-day', () => {
  const { w } = demoWorld();
  for (let k = 0; k < 900; k++) w.update(0.25);
  w.rename({ kind: 'resort' }, 'Mount Test');
  const json = saveToJson(w);
  const back = loadWorld(json);
  assert.equal(back.resortName, 'Mount Test');
  assert.equal(back.day, w.day);
  assert.ok(Math.abs(back.minutes - w.minutes) < 0.01);
  assert.equal(back.lifts.size, w.lifts.size);
  assert.equal(back.trails.size, w.trails.size);
  assert.equal(back.skiers.size, w.skiers.size);
  assert.equal(back.guests.size, w.guests.size);
  assert.ok(Math.abs(back.cash - w.cash) < 0.01);
  assert.equal(back.rng.state, w.rng.state);
  for (const s of back.skiers.values()) assert.equal(s.guest, back.guests.get(s.id));
  // Same trees cleared.
  const cleared = (x) => x.terrain.trees.filter((t) => t.cleared).length;
  assert.equal(cleared(back), cleared(w));
  // It keeps running and finishes the day.
  for (let k = 0; k < 4000 && back.phase === 'running'; k++) back.update(0.25);
  assert.equal(back.phase, 'summary');
  back.nextDay();
  assert.equal(back.day, w.day + 1);
  const sum = saveSummary(JSON.parse(json));
  assert.equal(sum.resortName, 'Mount Test');
  assert.equal(sum.lifts, 1);
});

test('loading rejects things that are not saves', () => {
  assert.throws(() => loadWorld('{"hello":1}'));
  assert.throws(() => loadWorld('not json'));
});

test('the guest book forgets the oldest guests but keeps renamed ones', () => {
  const { w } = demoWorld();
  for (let k = 0; k < 30; k++) w.guests.set(1000 + k, { id: 1000 + k, name: 'G', lastDay: k, lastMood: 50, visits: 1 });
  w.rename({ kind: 'skier', id: 1000 }, 'Keeper');
  w._forgetOldGuests(5);
  assert.equal(w.guests.size, 5);
  assert.ok(w.guests.has(1000), 'renamed guest kept');
  assert.ok(w.guests.has(1029) && !w.guests.has(1001), 'most recent kept');
});

// ---------------------------------------------------------------- seasons

import { WINTER_DAYS, SUMMER_MONTHS, PRESEASON_MONTHS, winterDemand, winterDateLabel, summerMonthName } from '../src/sim/seasons.js';

function runDay(w) {
  for (let k = 0; k < 6000 && w.phase === 'running'; k++) w.update(0.25);
}

test('a new resort starts in late summer and opens in winter', () => {
  const w = new World(3, { start: 'preseason' });
  assert.equal(w.season.phase, 'summer');
  assert.equal(w.monthsToOpening, PRESEASON_MONTHS);
  assert.equal(w.monthName, 'September');
  assert.equal(w.skiers.size, 0);
  const cash = w.cash;
  for (let k = 0; k < 2000 && w.phase === 'running'; k++) w.update(0.25);
  assert.equal(w.lastSummary.type, 'preseason');
  assert.equal(w.season.year, 1);
  // No lifts: no summer visitors, just the warming hut's upkeep.
  assert.equal(w.cash, cash - 3 * 200);
  w.nextDay();
  assert.equal(w.season.phase, 'winter');
  assert.equal(w.season.day, 1);
  assert.equal(w.day, 1);
});

test('a winter runs WINTER_DAYS days, then summer, passes and a new year', () => {
  const { w } = demoWorld();
  for (let d = 1; d < WINTER_DAYS; d++) {
    runDay(w);
    assert.ok(!w.lastSummary.seasonEnd);
    w.nextDay();
  }
  runDay(w);
  const last = w.lastSummary;
  assert.ok(last.seasonEnd && last.season.days === WINTER_DAYS);
  assert.ok(last.season.visitors > 0);
  assert.ok(w.milestones.has('first_season'));
  w.nextDay();
  assert.equal(w.season.phase, 'summer');
  assert.equal(w.skiers.size, 0);
  assert.equal(w.speed, 0, 'summer starts paused');
  w.speed = 1;
  // Summer: the lift earns a little and costs a little each month.
  const before = w.cash;
  for (let k = 0; k < 200 && w.season.month === 0; k++) w.update(0.25);
  const june = w.monthReports.at(-1);
  assert.ok(june.costs > 0 && june.income > 0);
  assert.equal(Math.round(w.cash - before), june.income - june.costs);
  w.skipSummer();
  assert.equal(w.lastSummary.type, 'preseason');
  assert.equal(w.season.year, 2);
  assert.ok(w.lastSummary.passes.sold > 0, 'happy guests buy season passes');
  const holders = [...w.guests.values()].filter((g) => g.pass).length;
  assert.equal(holders, w.lastSummary.passes.sold);
  w.nextDay();
  assert.equal(w.season.phase, 'winter');
  assert.equal(w.day, WINTER_DAYS + 1);
  runDay(w);
  assert.ok(w.stats.passVisits > 0, 'pass holders come back');
});

test('the summer pause can be turned off', () => {
  const { w } = demoWorld();
  w.rules.pauseSummer = false;
  w.season.day = WINTER_DAYS;
  runDay(w);
  assert.ok(w.lastSummary.seasonEnd);
  w.speed = 2;
  w.nextDay();
  assert.equal(w.season.phase, 'summer');
  assert.equal(w.speed, 2);
});

test('holidays bring crowds, and winter construction costs more', () => {
  assert.equal(winterDemand('north', 5).holiday, 'Christmas holidays');
  assert.ok(winterDemand('north', 5).mult > winterDemand('north', 1).mult);
  assert.equal(winterDateLabel('north', 1), 'Early-Dec');
  assert.equal(summerMonthName('north', 0), 'May');
  assert.equal(summerMonthName('south', 0), 'November');
  const winter = new World(1);
  const summer = new World(1, { start: 'preseason' });
  const a = winter.planLift({ x: 128, z: 128 }, { x: 60, z: 60 });
  const b = summer.planLift({ x: 128, z: 128 }, { x: 60, z: 60 });
  assert.ok(a.cost > b.cost && a.winterPremium);
  const endless = new World(1, { rules: { seasons: false } });
  assert.equal(endless.planLift({ x: 128, z: 128 }, { x: 60, z: 60 }).cost, b.cost);
});

test('endless winter never ends', () => {
  const w = new World(1, { rules: { seasons: false }, start: 'preseason' });
  assert.equal(w.season.phase, 'winter');
  w.season.day = WINTER_DAYS;
  runDay(w);
  assert.ok(!w.lastSummary.seasonEnd);
  w.nextDay();
  assert.equal(w.season.phase, 'winter');
});

test('a summer save loads back in summer', () => {
  const w = new World(5, { start: 'preseason' });
  w.update(0.25);
  const back = loadWorld(saveToJson(w));
  assert.equal(back.season.phase, 'summer');
  assert.equal(back.monthName, w.monthName);
  assert.ok(Math.abs(back.season.clock - w.season.clock) < 0.01);
  for (let k = 0; k < 2000 && back.phase === 'running'; k++) back.update(0.25);
  assert.equal(back.lastSummary.type, 'preseason');
});

// ---------------------------------------------------------------- lift stops

import { extensionCost, liftBuildCost, snowmakingNightCost } from '../src/sim/economy.js';
import { SNOWMAKING_CM, WIND_HOLD_HEIGHT, WIND_HOLD_UNTIL, surfaceEffect, trailDepth, trailSurface, weatherDemand } from '../src/sim/weather.js';

test('a lift can get another stop: the old top becomes a mid-station', () => {
  const { w, lift, trail } = demoWorld();
  w._enterSummer(0); // no skiers, normal prices
  const oldTop = { ...lift.top };
  const plan = w.planExtension(lift.id, { x: 36, z: 36 });
  assert.ok(plan.ok, plan.error);
  assert.ok(plan.cost > liftBuildCost(plan.added), 'an extra stop costs more than a new lift');
  assert.equal(plan.cost, extensionCost(plan.added, 'double'));
  const cash = w.cash;
  assert.ok(w.extendLift(lift.id, { x: 36, z: 36 }).ok);
  assert.equal(w.cash, cash - plan.cost);
  assert.equal(lift.stops.length, 1);
  assert.ok(Math.hypot(lift.stops[0].x - oldTop.x, lift.stops[0].z - oldTop.z) < 0.01);
  assert.ok(lift.top.y > oldTop.y);
  assert.equal(trail.start.stop, 0, 'the old trail now starts at the mid-station');
  assert.equal(w.liftStopOptions(lift.id, 0)[0].trailId, trail.id);
  assert.equal(w.liftTopOptions(lift.id).length, 0);
  // Too close to the line's end, or below a flat valley bottom, is refused.
  assert.equal(w.planExtension(lift.id, { x: lift.top.x + 1, z: lift.top.z + 1 }).code, 'near');
});

test('skiers ride to the top or get off at the mid-station, and board there', () => {
  const { w, lift } = demoWorld();
  hire(w, 'operator'); // a mid-station needs its own operator
  assert.ok(w.extendLift(lift.id, { x: 36, z: 36 }).ok);
  assert.ok(lift.closed, 'building in winter closes the lift for the day');
  // A short run from the new top down to the mid-station.
  const top = lift.top;
  const mid = lift.stops[0];
  const pts = [];
  for (let k = 0; k <= 30; k++) {
    const f = k / 30;
    pts.push({ x: top.x + (mid.x - top.x) * f + Math.sin(f * 6) * 3, z: top.z + (mid.z - top.z) * f - Math.sin(f * 6) * 3 });
  }
  const upper = w.addTrail(pts);
  assert.ok(upper.ok, upper.error);
  assert.equal(upper.trail.start.kind, 'lift');
  assert.equal(upper.trail.start.stop ?? null, null);
  assert.equal(upper.trail.end.stop, 0);
  runDay(w);
  w.nextDay();
  let toTop = 0;
  let toMid = 0;
  let boardedMid = 0;
  for (let k = 0; k < 6000 && w.phase === 'running'; k++) {
    w.update(0.25);
    for (const s of w.skiers.values()) {
      if (s.state !== 'riding' || s._counted) continue;
      s._counted = true;
      if (s.exitStop === 1) toTop++;
      if (s.exitStop === 0) toMid++;
      if (s.boardStop === 0) boardedMid++;
    }
    for (const s of w.skiers.values()) if (s.state !== 'riding') s._counted = false;
  }
  assert.ok(toTop > 0 && toMid > 0, `riders split between stations (${toTop} top, ${toMid} mid)`);
  assert.ok(boardedMid > 0, 'skiers board at the mid-station');
  const { saveToJson: save, loadWorld: load } = { saveToJson, loadWorld };
  const back = load(save(w));
  assert.equal(back.lifts.get(lift.id).stops.length, 1);
});

// ---------------------------------------------------------------- weather and snow

/** Make tomorrow's weather whatever a test needs. */
function forceTomorrow(w, type, snowfall, temp) {
  w.weather.tomorrow = { type, snowfall, temp };
}

test('a storm night brings a powder day: fresh snow, more guests, powder lovers happy', () => {
  const { w, trail } = demoWorld();
  runDay(w);
  forceTomorrow(w, 'snow', 40, -7);
  const before = trailDepth(w, trail);
  w.nextDay();
  assert.ok(w.weather.powderDay);
  assert.ok(trailDepth(w, trail) > before + 15);
  assert.equal(trailSurface(w, trail), 'powder');
  const expert = { guest: { skill: 4, preference: 'powder' } };
  const beginner = { guest: { skill: 1, preference: 'groomers' } };
  assert.ok(surfaceEffect('powder', expert).mood > 3);
  assert.ok(surfaceEffect('powder', beginner).mood < 0);
  assert.ok(weatherDemand(w) > 1.1);
  // Skiers track it out through the day.
  runDay(w);
  assert.ok(trail.fresh < 10);
});

test('storms put high lifts on wind hold until noon', () => {
  const { w, lift: low } = demoWorld();
  const res = w.addLift({ x: 60, z: 60 }, { x: 26, z: 26 });
  assert.ok(res.ok, res.error);
  const lift = res.lift;
  hire(w, 'operator');
  assert.ok(lift.top.y > w.terrain.maxHeight * WIND_HOLD_HEIGHT);
  assert.ok(low.top.y < w.terrain.maxHeight * WIND_HOLD_HEIGHT);
  runDay(w);
  forceTomorrow(w, 'storm', 30, -9);
  w.nextDay();
  assert.ok(lift.windHold && lift.closed, 'the high lift waits out the wind');
  assert.ok(!low.windHold && !low.closed, 'the low lift runs');
  for (let k = 0; k < 6000 && w.minutes < WIND_HOLD_UNTIL + 5; k++) w.update(0.25);
  assert.equal(lift.closed, false);
  assert.equal(lift.windHold, false);
});

test('thin snow closes trails; snowmaking opens them on cold nights, for a price', () => {
  const { w, trail } = demoWorld();
  w.weather.bands.fill(5);
  runDay(w);
  forceTomorrow(w, 'sun', 0, -8);
  w.nextDay();
  assert.ok(trail.snowClosed && trail.closed, 'no snow, no skiing');
  // Install snowmaking (finishes overnight), then let the guns run.
  w.cash = 100000;
  hire(w, 'snowmaker');
  const res = buyUpgrade(w, { kind: 'trail', id: trail.id }, 'trail:snowmaking');
  assert.ok(res.ok, res.error);
  runDay(w);
  forceTomorrow(w, 'sun', 0, -8);
  w.nextDay();
  assert.ok(trail.snowmaking);
  assert.equal(trail.made, SNOWMAKING_CM);
  assert.equal(w.ledger.snowmaking, snowmakingNightCost(trail.length));
  assert.ok(!trail.snowClosed && !trail.closed, 'open on made snow');
  // Too warm for the guns: nothing made, nothing spent.
  runDay(w);
  forceTomorrow(w, 'thaw', 0, 6);
  w.nextDay();
  assert.equal(w.ledger.snowmaking, 0);
  // Turned off: they don't run.
  trail.snowOn = false;
  runDay(w);
  forceTomorrow(w, 'sun', 0, -8);
  w.nextDay();
  assert.equal(w.ledger.snowmaking, 0);
});

test('a thaw then a freeze leaves ungroomed trails icy; grooming fixes it', () => {
  const { w, trail } = demoWorld();
  trail.grooming = 0;
  runDay(w);
  w.weather.today = { type: 'thaw', snowfall: 0, temp: 6 };
  forceTomorrow(w, 'sun', 0, -9);
  trail.warmed = true;
  w.nextDay();
  assert.equal(trailSurface(w, trail), 'icy');
  trail.grooming = 2;
  runDay(w);
  forceTomorrow(w, 'cloud', 0, -4);
  w.nextDay();
  assert.equal(trailSurface(w, trail), 'groomed');
});

test('weather and snow survive a save', () => {
  const { w, trail } = demoWorld();
  runDay(w);
  forceTomorrow(w, 'snow', 20, -6);
  w.nextDay();
  const back = loadWorld(saveToJson(w));
  assert.deepEqual(back.weather.bands.map(Math.round), w.weather.bands.map(Math.round));
  assert.equal(back.weather.today.type, 'snow');
  assert.equal(back.weather.year, w.weather.year);
  assert.equal(Math.round(back.trails.get(trail.id).fresh), Math.round(trail.fresh));
});

test('each winter has its own snow year, and the reliable rule never deals a thin one', () => {
  const years = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const w = new World(seed, { rules: { snowLuck: 'reliable' } });
    years.add(w.weather.year);
    assert.notEqual(w.weather.year, 'thin');
  }
  assert.ok(years.size >= 2);
});

// ---------------------------------------------------------------- staff and town

import { BUILDINGS, checkSpot } from '../src/sim/town.js';

/** The first spot in the valley where a building of `type` fits. */
function findSpot(w, type) {
  for (let u = 0; u < 60; u += 2) {
    for (let v = -50; v <= 50; v += 3) {
      const d = w.terrain.size * 0.72 + u * Math.SQRT1_2;
      const p = { x: d + v * Math.SQRT1_2, z: d - v * Math.SQRT1_2 };
      const plan = w.planBuilding(type, p);
      if (plan.ok) return p;
    }
  }
  return null;
}

/** Draw walking paths from the base area to a building's door, in stretches. */
function linkByPath(w, b) {
  const pts = suggestRoute(w, b).reverse(); // from the base area out to the door
  for (let i = 1; i < pts.length; i++) {
    const from = pts[i - 1];
    const to = pts[i];
    const n = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 30);
    for (let k = 1; k <= n; k++) {
      const a = { x: from.x + ((to.x - from.x) * (k - 1)) / n, z: from.z + ((to.z - from.z) * (k - 1)) / n };
      const e = { x: from.x + ((to.x - from.x) * k) / n, z: from.z + ((to.z - from.z) * k) / n };
      const res = w.addPath(a, e);
      assert.ok(res.ok, res.error);
    }
  }
}

test('the first two staff need no beds; the third means everyone does', () => {
  const { w } = demoWorld();
  assert.equal(w.staff.list.length, FREE_STAFF);
  assert.equal(housedIds(w).size, FREE_STAFF);
  hire(w, 'service');
  assert.equal(housedIds(w).size, 0, 'no beds yet, nobody is housed');
  w.cash = 100000;
  const spot = findSpot(w, 'cabin');
  assert.ok(spot, 'there is room for a cabin in the valley');
  const res = w.addBuilding('cabin', spot);
  assert.ok(res.ok, res.error);
  assert.equal(beds(w), 0, 'a cabin with no path to it houses nobody');
  linkByPath(w, res.building);
  assert.equal(beds(w), BUILDINGS.cabin.beds);
  assert.equal(housedIds(w).size, 3);
});

test('staff without a bed quit after a few ski days', () => {
  const { w } = demoWorld();
  hire(w, 'operator');
  const before = w.staff.list.length;
  for (let d = 0; d <= QUIT_DAYS; d++) {
    runDay(w);
    if (d < QUIT_DAYS) w.nextDay();
  }
  assert.equal(w.lastSummary.staff.quit.length, before, 'everyone walked out');
  assert.equal(w.staff.list.length, 0);
});

test('a lift without an operator stays shut; a new hire opens it at once', () => {
  const { w, lift } = demoWorld();
  fire(w, 'operator');
  assert.ok(lift.noStaff && lift.closed);
  hire(w, 'operator');
  assert.ok(!lift.noStaff && !lift.closed);
  assert.equal(staffNeeds(w).operator, 1);
});

test('town buildings go on flat valley land, beside the road and apart', () => {
  const { w } = demoWorld();
  w.cash = 1e6;
  const lodge = w.terrain.base.lodge;
  assert.equal(w.planBuilding('cabin', { x: lodge.x, z: lodge.z }).ok, false, 'not in the base area');
  assert.equal(w.planBuilding('cabin', { x: 60, z: 60 }).ok, false, 'not on the mountain');
  const road = w.terrain.size * 0.85;
  assert.equal(w.planBuilding('cabin', { x: road, z: road }).ok, false, 'not on the road');
  const spot = findSpot(w, 'cabin');
  assert.ok(w.addBuilding('cabin', spot).ok);
  assert.equal(w.planBuilding('cabin', spot).ok, false, 'not on top of another building');
  // Summer-only projects wait for summer.
  assert.match(w.planBuilding('rink', findSpot(w, 'cabin')).error, /Summer/);
});

test('guests rent gear, take lessons, have après, and pay for it', () => {
  const { w } = demoWorld();
  w.cash = 1e6;
  for (const type of ['dorm', 'rental', 'school', 'bar']) {
    const res = w.addBuilding(type, findSpot(w, type));
    assert.ok(res.ok, `${type}: ${res.error}`);
    connectBuilding(w, res.building);
  }
  hire(w, 'service');
  hire(w, 'service');
  hire(w, 'instructor');
  hire(w, 'instructor');
  assert.ok(w.crew.lessons >= 16);
  runDay(w);
  w.nextDay();
  runDay(w);
  const L = w.lastSummary.finance.ledger;
  assert.ok(L.town > 0, 'rentals and après');
  assert.ok(L.lessons > 0, 'lessons');
  assert.ok(L.wages > 0, 'staff were paid');
  assert.ok(L.townUpkeep > 0);
});

test('too few groomers leave trails ungroomed', () => {
  const { w, trail } = demoWorld();
  trail.grooming = 2;
  fire(w, 'groomer');
  runDay(w);
  w.nextDay();
  assert.equal(w.weather.shortCrew.ungroomed, 1);
  assert.notEqual(trail.surface, 'groomed');
});

test('staff and town survive a save; old saves get a crew', () => {
  const { w } = demoWorld();
  w.cash = 1e6;
  w.addBuilding('cabin', findSpot(w, 'cabin'));
  hire(w, 'service');
  w.rename({ kind: 'staff', id: w.staff.list[0].id }, 'Big Sal');
  const back = loadWorld(saveToJson(w));
  assert.equal(back.town.size, 1);
  assert.equal(back.staff.list.length, 3);
  assert.equal(back.staff.list[0].name, 'Big Sal');
  const old = serializeWorld(w);
  delete old.state.staff;
  delete old.town;
  old.v = 3;
  const migrated = loadWorld(JSON.parse(JSON.stringify(old)));
  assert.ok(migrated.staff.list.some((p) => p.role === 'operator'));
});

// ---------------------------------------------------------------- parking and buses

import { doorOf, roadPoints } from '../src/sim/town.js';
import { connectBuilding, inHub, pathAt, suggestRoute } from '../src/sim/paths.js';
import { PARKING_TIERS, busPose, busStop, lotRect, lotReserve, parkingCapacity } from '../src/sim/transport.js';
import { buyBusLine } from '../src/sim/business.js';

test('a full parking lot turns late drivers around', () => {
  const { w } = demoWorld();
  w.rules.guests = 6; // far more guests than the gravel lot holds
  w.nextDay();
  const cap = parkingCapacity(w);
  assert.equal(cap, PARKING_TIERS[0].spaces * 2.5);
  runDay(w);
  const s = w.lastSummary;
  assert.ok(s.parkingFull > 0, 'some guests turned around');
  assert.equal(s.cars, cap);
  assert.ok(s.visitors <= cap + s.innGuests + s.byBus);
});

test('the lot expands overnight, unless something is in the way', () => {
  const { w } = demoWorld();
  w.cash = 100000;
  let opt = upgradeOptions(w, { kind: 'parking' })[0];
  assert.equal(opt.locked, null);
  assert.ok(buyUpgrade(w, { kind: 'parking' }, opt.id).ok);
  runDay(w);
  w.nextDay();
  assert.equal(w.parking.tier, 1);
  assert.equal(parkingCapacity(w), PARKING_TIERS[1].spaces * 2.5);
  // A lift station where the big lot would go blocks it.
  const r = lotRect(w.terrain, 2);
  const v = (r.v0 + 1) ;
  const u = (r.u0 + r.u1) / 2;
  const p = { x: (u + v) * Math.SQRT1_2, z: (u - v) * Math.SQRT1_2 };
  const lift = w.addLift(p, { x: 60, z: 40 });
  assert.ok(lift.ok, lift.error);
  w.rules.unlockAll = true;
  opt = upgradeOptions(w, { kind: 'parking' })[0];
  assert.match(opt.locked, /where the lot would go/);
});

test('town buildings leave room for the lot to grow', () => {
  const { w } = demoWorld();
  const r = lotReserve(w.terrain);
  const u = r.u1 + 2;
  const p = { x: (u + r.v0 + 3) * Math.SQRT1_2, z: (u - r.v0 - 3) * Math.SQRT1_2 };
  const plan = w.planBuilding('cabin', p);
  assert.equal(plan.ok, false);
});

test('bus lines need research, bring riders who need no parking, and cost a daily fee', () => {
  const { w } = demoWorld();
  w.cash = 100000;
  assert.equal(buyBusLine(w, 'shuttle').ok, false);
  w.research.done.add('transit');
  assert.ok(buyBusLine(w, 'shuttle').ok);
  w.rules.guests = 6;
  w.nextDay();
  const busGuests = w.arrivals.filter((a) => a.by === 'bus');
  assert.ok(busGuests.length > 0 && busGuests.length <= 60);
  runDay(w);
  const s = w.lastSummary;
  assert.ok(s.byBus > 0);
  assert.equal(s.finance.ledger.buses, 250);
  // The bus is on the road in the morning and gone at night.
  assert.ok(busPose(w.terrain, 0, 8 * 60 + 25));
  assert.equal(busPose(w.terrain, 0, 20 * 60), null);
  const stop = busStop(w.terrain);
  assert.ok(w.terrain.isBaseArea(stop.x, stop.z) || w.terrain.isValley(stop.x, stop.z));
});

test('parking and buses survive a save; old saves get a paved lot', () => {
  const { w } = demoWorld();
  w.research.done.add('transit');
  w.cash = 100000;
  buyBusLine(w, 'shuttle');
  w.parking.tier = 2;
  const back = loadWorld(saveToJson(w));
  assert.equal(back.parking.tier, 2);
  assert.equal(back.buses.shuttle.on, true);
  const data = serializeWorld(w);
  delete data.state.parking;
  delete data.state.buses;
  const old = loadWorld(data);
  assert.equal(old.parking.tier, 1);
  assert.deepEqual(old.buses, {});
});

// ---------------------------------------------------------------- site and paths

test('town buildings open only once a path links them to the base area', () => {
  const { w } = demoWorld();
  w.cash = 1e6;
  const bar = w.addBuilding('bar', findSpot(w, 'bar')).building;
  assert.equal(bar.connected, false);
  hire(w, 'service');
  linkByPath(w, bar);
  assert.equal(bar.connected, true);
  const route = w.pathRoutes.get(bar.id);
  assert.ok(route.length >= 2);
  assert.ok(inHub(w, route[0].x, route[0].z), 'the route starts in the base area');
  // Paths can't run through a building.
  const door = doorOf(bar);
  const c = toUVt(bar);
  const through = w.planPath({ x: door.x, z: door.z }, { x: c.x, z: c.z });
  assert.equal(through.ok, false);
  // Removing a stretch cuts it off again.
  const hit = pathAt(w, door, 3);
  w.removePath(hit.path.id);
  assert.equal(bar.connected, false);
});

function toUVt(b) {
  return { x: b.x, z: b.z };
}

test('guests walk the path to a building and back', () => {
  const { w } = demoWorld();
  w.cash = 1e6;
  const bar = w.addBuilding('bar', findSpot(w, 'bar')).building;
  hire(w, 'service');
  linkByPath(w, bar);
  let onPath = 0;
  let visits = 0;
  w.minutes = 14 * 60;
  for (let k = 0; k < 6000 && w.phase === 'running'; k++) {
    w.update(0.25);
    for (const s of w.skiers.values()) {
      if (s.state !== 'visiting' || s.visit?.phase !== 'walk') continue;
      visits++;
      if (pathAt(w, s, 1.5) || inHub(w, s.x, s.z)) onPath++;
    }
  }
  assert.ok(visits > 0, 'someone went for après');
  assert.ok(onPath / visits > 0.9, `walked on the path (${onPath}/${visits})`);
});

test('a new game places the ticket office, then the parking lot, then the road; all are saved', () => {
  const w = new World(4, { setup: true });
  assert.equal(w.setup.step, 'office');
  const lodge = w.terrain.base.lodge;
  assert.equal(w.placeOffice({ x: lodge.x, z: lodge.z }).ok, false, 'not on the lodge');
  assert.equal(w.placeOffice({ x: 40, z: 40 }).ok, false, 'not up the mountain');
  const o = w.terrain.base.office;
  assert.ok(w.placeOffice({ x: o.x + 2, z: o.z - 2 }).ok);
  assert.equal(w.setup.step, 'parking');
  assert.equal(w.planParking({ x: 40, z: 40 }).ok, false);
  const P = w.terrain.base.parking;
  const spot = { x: P.x + 3, z: P.z - 3 };
  assert.ok(w.placeParking(spot).ok, w.planParking(spot).error);
  assert.equal(w.setup.step, 'road');
  // Lay the road by hand: away down the valley, then across to the side edge.
  const S = w.terrain.size;
  const pts = [];
  const gate = w.terrain.base.parking;
  const legs = [
    { x: gate.x + 22, z: gate.z + 22 },
    { x: S - 2, z: gate.z + 30 },
  ];
  assert.equal(w.planRoad(pts, { x: 40, z: 40 }).ok, false, 'not up the mountain');
  for (const p of legs) {
    const plan = w.planRoad(pts, p);
    assert.ok(plan.ok, plan.error);
    pts.push(plan.b);
  }
  assert.equal(w.planRoad(pts.slice(0, 1), legs[1]).done, true, 'a tap by the edge finishes the road');
  assert.ok(w.placeRoad(pts).ok);
  assert.equal(w.setup, null);
  const road = roadPoints(w.terrain);
  const end = road[road.length - 1];
  assert.ok(Math.abs(end.x - (S - 0.5)) < 0.01, 'the road runs out on the edge');
  const back = loadWorld(saveToJson(w));
  assert.equal(Math.round(back.terrain.base.parking.x), Math.round(w.terrain.base.parking.x));
  assert.equal(Math.round(back.terrain.base.office.z), Math.round(w.terrain.base.office.z));
  assert.deepEqual(roadPoints(back.terrain).at(-1), end);
  // Guests stop at the ticket office on the way in.
  w.addLift({ x: 128, z: 128 }, { x: 60, z: 60 });
  w.speed = 1;
  let atOffice = 0;
  for (let k = 0; k < 400; k++) {
    w.update(0.25);
    for (const s of w.skiers.values()) if (s.toOffice) atOffice++;
  }
  assert.ok(atOffice > 0);
});

test('old saves get paths to their buildings', () => {
  const { w } = demoWorld();
  w.cash = 1e6;
  const cabin = w.addBuilding('cabin', findSpot(w, 'cabin')).building;
  const data = serializeWorld(w);
  delete data.paths;
  const back = loadWorld(data);
  assert.equal(back.town.get(cabin.id).connected, true);
  assert.ok(back.paths.size >= 1);
});

// ---------------------------------------------------------------- patrol, avalanches, night skiing

import { AMBULANCE_MINUTES, EXPLODERS_AT, avalancheProne, patrolMorning, reportInjury, slide, openUncontrolled } from '../src/sim/patrol.js';
import { NIGHT_CLOSE } from '../src/sim/night.js';

/** Run the clock until `minutes` (or the day ends). */
function runUntil(w, minutes) {
  for (let k = 0; k < 8000 && w.phase === 'running' && w.minutes < minutes; k++) w.update(0.25);
}

/** Hurt the first guest seen skiing, and return them. */
function hurtSomeone(w) {
  for (let k = 0; k < 4000; k++) {
    w.update(0.25);
    const s = [...w.skiers.values()].find((x) => x.state === 'skiing' && x.y > 15);
    if (s) {
      w.stats.injuries += 1;
      reportInjury(w, s);
      return s;
    }
  }
  throw new Error('nobody skiing');
}

test('ski patrol reaches injured guests quickly; with no patrol an ambulance takes far longer', () => {
  const { w } = demoWorld();
  w.rules.injuries = false; // only the injury this test makes
  w.cash = 1e6;
  assert.ok(hire(w, 'patrol').ok);
  const s = hurtSomeone(w);
  const at = w.minutes;
  assert.equal(w.patrol.incidents.length, 1);
  runUntil(w, at + 60);
  assert.ok(!w.skiers.has(s.id), 'taken down');
  assert.equal(w.stats.responseCount, 1);
  const fast = w.stats.responseSum;
  assert.ok(fast < 15, `patrol took ${fast} min`);

  const other = demoWorld().w;
  other.rules.injuries = false;
  const s2 = hurtSomeone(other);
  assert.equal(other.patrol.units.length, 0);
  runUntil(other, other.minutes + AMBULANCE_MINUTES + 5);
  assert.ok(!other.skiers.has(s2.id));
  assert.ok(other.stats.responseSum >= AMBULANCE_MINUTES - 1);
  assert.ok(s2.mood < s.mood, 'waiting longer leaves them unhappier');
});

test('a patrol hut at the top of a lift gets help to the mountain sooner', () => {
  const time = (hut) => {
    const { w, lift } = demoWorld();
    w.rules.injuries = false;
    w.cash = 1e6;
    hire(w, 'patrol');
    if (hut) assert.ok(buyUpgrade(w, { kind: 'lift', id: lift.id }, 'lift:hut').ok);
    assert.equal(w.patrol.units[0].post.kind, hut ? 'hut' : 'base');
    hurtSomeone(w);
    runUntil(w, w.minutes + 40);
    return w.stats.responseSum;
  };
  assert.ok(time(true) < time(false));
});

test('after a big snowfall steep trails close until patrol or exploders clear them', () => {
  const { w, trail } = demoWorld();
  w.cash = 1e6;
  trail.maxSlope = 36; // make it avalanche terrain
  assert.ok(avalancheProne(w, trail));
  hire(w, 'patrol');
  runDay(w);
  w.weather.tomorrow = { type: 'snow', snowfall: 40, temp: -8 };
  w.nextDay();
  assert.equal(trail.avy, 'closed');
  assert.ok(trail.closed);
  runUntil(w, 11 * 60);
  assert.equal(trail.avy, null, 'patrol cleared it');
  assert.ok(!trail.closed);
  assert.ok(w.stats.avyCleared >= 1);

  // With exploders, it opens at 8:30 without patrol.
  w.research.done.add('avalanche');
  assert.ok(buyUpgrade(w, { kind: 'trail', id: trail.id }, 'trail:exploders').ok);
  fire(w, 'patrol');
  runDay(w);
  w.weather.tomorrow = { type: 'snow', snowfall: 40, temp: -8 };
  w.nextDay();
  assert.equal(trail.avy, 'closed');
  runUntil(w, EXPLODERS_AT + 1);
  assert.equal(trail.avy, null);
});

test('opening a trail without control risks a slide that hurts reputation', () => {
  const { w, trail } = demoWorld();
  trail.maxSlope = 36;
  runDay(w);
  w.weather.tomorrow = { type: 'snow', snowfall: 40, temp: -8 };
  w.nextDay();
  assert.ok(openUncontrolled(w, trail).ok);
  assert.ok(!trail.closed, 'open, at your own risk');
  runUntil(w, 12 * 60);
  slide(w, trail);
  assert.equal(trail.avy, 'slid');
  assert.ok(trail.closed);
  const before = w.reputation;
  runDay(w);
  assert.ok(w.reputation < before + 0.2);
  assert.equal(w.stats.slides, 1);
});

test('night skiing: lit lifts and trails run into the evening for night-ticket guests', () => {
  const { w, lift, trail } = demoWorld();
  w.cash = 1e6;
  w.research.done.add('lighting');
  for (const [kind, id] of [['lift', lift.id], ['trail', trail.id]]) {
    assert.ok(buyUpgrade(w, { kind, id }, `${kind}:lights`).ok);
  }
  w.night.on = true;
  runDay(w);
  w.nextDay();
  assert.ok(w.nightToday);
  const cash = w.cash;
  runUntil(w, 18 * 60);
  assert.equal(w.phase, 'running', 'the day carries on past 4 PM');
  assert.ok(w.liftOpen(lift));
  assert.ok([...w.skiers.values()].some((s) => s.night && (s.state === 'skiing' || s.state === 'riding' || s.state === 'queue')));
  runDay(w);
  assert.ok(w.minutes >= NIGHT_CLOSE, 'the evening ends after the lights go off');
  assert.ok(w.stats.nightVisitors > 0);
  assert.ok(w.lastSummary.finance.ledger.lights > 0, 'the lights cost power');
  assert.ok(cash > 0);
});

test('unlit trails close at dusk on a night-skiing day', () => {
  const { w, lift, trail } = demoWorld();
  w.research.done.add('lighting');
  w.cash = 1e6;
  buyUpgrade(w, { kind: 'lift', id: lift.id }, 'lift:lights');
  const pts = trail.path.map((p) => ({ x: p.x, z: p.z }));
  const lit = w.addTrail(pts.map((p) => ({ x: p.x + 3, z: p.z - 3 }))).trail;
  buyUpgrade(w, { kind: 'trail', id: lit.id }, 'trail:lights');
  w.night.on = true;
  runDay(w);
  w.nextDay();
  runUntil(w, 16 * 60 + 5);
  assert.ok(trail.closed && trail.dark);
  assert.ok(!lit.closed);
});

test('a game saved mid-rescue picks up where it left off', () => {
  const { w, lift } = demoWorld();
  w.rules.injuries = false;
  w.cash = 1e6;
  w.night.on = true;
  hire(w, 'patrol');
  buyUpgrade(w, { kind: 'lift', id: lift.id }, 'lift:hut');
  const s = hurtSomeone(w);
  for (let k = 0; k < 8; k++) w.update(0.25);
  const back = loadWorld(saveToJson(w));
  assert.equal(back.patrol.incidents.length, 1);
  assert.equal(back.patrol.units.length, 1);
  assert.ok(back.lifts.get(lift.id).hut);
  assert.equal(back.night.on, true);
  runUntil(back, back.minutes + 40);
  assert.ok(!back.skiers.has(s.id));
  assert.equal(back.stats.responseCount, 1);
});

// ---------------------------------------------------------------- prices and moving

import { buyFactor, fairOf, priceMood, stepPrice } from '../src/sim/prices.js';

test('every price has a fair value; dear prices put guests off, cheap ones cheer them', () => {
  const { w } = demoWorld();
  for (const key of Object.keys(w.prices)) assert.ok(fairOf(w, key) > 0, key);
  w.prices.bar = fairOf(w, 'bar');
  assert.equal(buyFactor(w, 'bar'), 1);
  assert.equal(priceMood(w, 'bar'), 0);
  w.prices.bar = fairOf(w, 'bar') * 2;
  assert.ok(buyFactor(w, 'bar') < 0.2);
  assert.ok(priceMood(w, 'bar') < 0);
  w.prices.bar = 0;
  assert.ok(buyFactor(w, 'bar') > 1);
  assert.ok(priceMood(w, 'bar') > 0);
  assert.equal(stepPrice(w, 'bar', -5), 0, 'never below free');
  // Free play: prices don't matter.
  const free = new World(1, { rules: { money: false } });
  free.prices.bar = 999;
  assert.equal(buyFactor(free, 'bar'), 1);
});

test('lunch prices change how many guests buy it, and prices survive a save', () => {
  const cheap = demoWorld().w;
  const dear = demoWorld().w;
  cheap.prices.lunch = 4;
  dear.prices.lunch = 30;
  runDay(cheap);
  runDay(dear);
  const lc = cheap.lastSummary?.stats?.lunches ?? cheap.stats.lunches;
  const ld = dear.lastSummary?.stats?.lunches ?? dear.stats.lunches;
  assert.ok(lc > ld, `cheap ${lc} vs dear ${ld}`);
  assert.ok((dear.stats.skippedLunch || 0) > (cheap.stats.skippedLunch || 0));
  dear.prices.parking = 12;
  const back = loadWorld(saveToJson(dear));
  assert.equal(back.prices.lunch, 30);
  assert.equal(back.prices.parking, 12);
});

test('a parking fee is paid once per car', () => {
  const { w } = demoWorld();
  w.prices.parking = 10;
  runDay(w);
  const L = w.lastSummary.finance.ledger;
  const cars = Math.ceil(w.stats.cars / 2.5);
  assert.ok(L.parking > 0);
  assert.equal(L.parking, cars * 10);
});

test('a lodge upgrade raises the lunch price with it', () => {
  const { w } = demoWorld();
  w.cash = 1e6;
  w.prices.lunch = 10; // a little over the warming hut's 8
  const res = buyUpgrade(w, { kind: 'lodge' }, upgradeOptions(w, { kind: 'lodge' })[0].id);
  assert.ok(res.ok, res.error);
  runDay(w);
  w.nextDay();
  assert.equal(w.lodge.tier, 1);
  assert.equal(w.prices.lunch, 20);
});

test('a town building can be moved, for a fee', () => {
  const { w } = demoWorld();
  w.cash = 1e6;
  const bar = w.addBuilding('bar', findSpot(w, 'bar')).building;
  linkByPath(w, bar);
  assert.equal(bar.connected, true);
  const from = { x: bar.x, z: bar.z };
  assert.equal(w.planMove(bar.id, from).ok, false, 'already there');
  // Find somewhere else it fits.
  let to = null;
  for (let u = 0; u < 60 && !to; u += 2) {
    for (let v = -50; v <= 50 && !to; v += 3) {
      const d = w.terrain.size * 0.72 + u * Math.SQRT1_2;
      const p = { x: d + v * Math.SQRT1_2, z: d - v * Math.SQRT1_2 };
      if (Math.hypot(p.x - from.x, p.z - from.z) > 15 && w.planMove(bar.id, p).ok) to = p;
    }
  }
  assert.ok(to, 'room to move it');
  const cash = w.cash;
  const plan = w.planMove(bar.id, to);
  const res = w.moveBuilding(bar.id, to);
  assert.ok(res.ok, res.error);
  assert.equal(w.cash, cash - plan.cost);
  assert.ok(plan.cost >= BUILDINGS.bar.cost * 0.25);
  assert.ok(Math.hypot(bar.x - from.x, bar.z - from.z) > 10);
  assert.equal(w.town.size, 1);
  // A nearby building's spot no longer blocks itself.
  assert.ok(checkSpot(w, 'bar', bar.x, bar.z, bar.id).ok);
});
