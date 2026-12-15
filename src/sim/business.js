// Running the resort as a business: cash, the daily ledger, upgrades, research,
// milestones, reputation and the rescue loan. Works on a World; no rendering here.

import { LIFT_TYPES, difficultyForSlope } from './network.js';
import {
  DEFAULT_TICKET,
  GROOMING,
  LIFT_ECON,
  LIFT_TIERS,
  LOAN,
  LODGE_TIERS,
  MAX_REGRADE,
  MILESTONES,
  REGRADE_DEGREES,
  RESEARCH,
  STARTING_CASH,
  SUMMER_SPEND,
  SUMMER_UPKEEP_DAYS,
  passDemand,
  summerVisitorBase,
  WIDE_TRAIL_WIDTH,
  liftBuildCost,
  money,
  netsCost,
  regradeCost,
  snowmakingCost,
  widenCost,
} from './economy.js';
import { PASS_TICKETS, summerDemand } from './seasons.js';
import { BUILDINGS } from './town.js';
import { dailyWages } from './staff.js';
import { BUS_LINES, PARKING_TIERS, busDailyCost, lotBlocker } from './transport.js';
import { HUT_COST, avalancheProne, explodersCost } from './patrol.js';
import { buyFactor, lodgeUpgraded, priceOf } from './prices.js';
import { lightsCost, lightsNightCost, nightPowerCost } from './night.js';

export function initEconomy(world) {
  const rules = world.rules || { money: true, startCash: STARTING_CASH };
  world.cash = rules.money ? rules.startCash : 0;
  world.ticketPrice = DEFAULT_TICKET;
  world.passPrice = DEFAULT_TICKET * PASS_TICKETS;
  world.reputation = 2.5; // stars, 0..5
  world.loan = null; // {remaining, perDay}
  world.loanUsed = false;
  world.gameOver = false;
  world.research = { done: new Set(rules.unlockAll ? RESEARCH.map((r) => r.id) : []), active: null };
  world.milestones = new Set();
  world.lodge = { tier: 0, closed: false, pending: null, name: null };
  world.totals = { levelUps: 0, visitors: 0 };
  resetLedger(world);
}

export function resetLedger(world) {
  world.ledger = {
    tickets: 0,
    food: 0,
    building: 0,
    upgrades: 0,
    research: 0,
    upkeep: 0,
    grooming: 0,
    snowmaking: 0,
    wages: 0,
    townUpkeep: 0,
    buses: 0,
    town: 0,
    lessons: 0,
    lodging: 0,
    parking: 0,
    loan: 0,
    refunds: 0,
    passes: 0,
    summer: 0,
  };
}

function moneyOn(world) {
  return !world.rules || world.rules.money;
}

export function canAfford(world, amount) {
  return !moneyOn(world) || world.cash >= amount;
}

/** Spend money now. Returns false (and spends nothing) if you can't afford it. Free play spends nothing. */
export function spend(world, amount, category) {
  if (!moneyOn(world)) return true;
  if (amount > world.cash && world.rules?.broke !== 'debt') return false;
  world.cash -= amount;
  world.ledger[category] = (world.ledger[category] || 0) + amount;
  return true;
}

export function earn(world, amount, category) {
  if (!moneyOn(world)) return;
  world.cash += amount;
  world.ledger[category] = (world.ledger[category] || 0) + amount;
}

export function stars(world) {
  return Math.max(0, Math.min(5, world.reputation));
}

// ---------------------------------------------------------------- daily upkeep

/** Each mid-station adds 30% to a lift's running costs. */
export function liftUpkeep(lift) {
  return Math.round(LIFT_ECON[lift.type].upkeep * (1 + 0.3 * (lift.stops?.length || 0)));
}

export function trailGroomingCost(trail) {
  return GROOMING[trail.grooming].cost(trail.length);
}

export function dailyCosts(world) {
  let upkeep = LODGE_TIERS[world.lodge.tier].upkeep + parkingUpkeep(world);
  for (const lift of world.lifts.values()) upkeep += liftUpkeep(lift);
  let grooming = 0;
  for (const trail of world.trails.values()) grooming += trailGroomingCost(trail);
  const loan = world.loan ? Math.min(world.loan.perDay, world.loan.remaining) : 0;
  const town = townUpkeep(world);
  const wages = world.staff ? dailyWages(world) : 0;
  const buses = busDailyCost(world);
  const lights = nightPowerCost(world);
  return { upkeep, grooming, loan, town, wages, buses, lights, total: upkeep + grooming + loan + town + wages + buses + lights };
}

export function parkingUpkeep(world) {
  return PARKING_TIERS[world.parking?.tier || 0].upkeep;
}

export function townUpkeep(world) {
  let n = 0;
  for (const b of world.town?.values() || []) n += BUILDINGS[b.type].upkeep;
  return n;
}

// ---------------------------------------------------------------- locks

function hasResearch(world, id) {
  return !id || world.research.done.has(id);
}

function researchName(id) {
  return RESEARCH.find((r) => r.id === id)?.name || id;
}

function milestoneName(id) {
  return MILESTONES.find((m) => m.id === id)?.name || id;
}

export function inSummer(world) {
  return world.season?.phase === 'summer';
}

/** True when the world has seasons and it's winter (summer-only projects wait). */
function winterWithSeasons(world) {
  return world.rules?.seasons !== false && !inSummer(world);
}

const SUMMER_ONLY = 'Summer project: build it in the off-season';

export function lockReason({ research, milestone, summerOnly }, world) {
  if (summerOnly && winterWithSeasons(world)) return SUMMER_ONLY;
  if (world.rules?.unlockAll) return null;
  if (research && !hasResearch(world, research)) return `Needs research: ${researchName(research)}`;
  if (milestone && !world.milestones.has(milestone)) return `Needs milestone: ${milestoneName(milestone)}`;
  return null;
}

// ---------------------------------------------------------------- upgrades

/**
 * Upgrades available for a structure. Each option:
 * {id, label, detail, cost, upkeep (extra per day), locked (reason or null), done}
 */
export function upgradeOptions(world, target) {
  if (target.kind === 'lift') return liftOptions(world, world.lifts.get(target.id));
  if (target.kind === 'trail') return trailOptions(world, world.trails.get(target.id));
  if (target.kind === 'lodge') return lodgeOptions(world);
  if (target.kind === 'parking') return parkingOptions(world);
  return [];
}

function liftOptions(world, lift) {
  if (!lift) return [];
  const opts = [];
  const idx = LIFT_TIERS.indexOf(lift.pending || lift.type);
  const next = LIFT_TIERS[idx + 1];
  if (next) {
    const econ = LIFT_ECON[next];
    opts.push({
      id: `lift:${next}`,
      label: `Upgrade to ${LIFT_TYPES[next].name}`,
      detail: econ.blurb,
      cost: Math.round((liftBuildCost(lift.length) * econ.upgradeFactor) / 100) * 100,
      upkeep: econ.upkeep - LIFT_ECON[lift.pending || lift.type].upkeep,
      locked: lift.pending ? busyText(world) : lockReason(econ, world),
    });
  }
  if (!lift.hut) {
    opts.push({
      id: 'lift:hut',
      label: 'Build a patrol hut at the top',
      detail: 'A ski patroller stands by up here, so help reaches guests high on the mountain much sooner. Built in an afternoon; the lift stays open.',
      cost: HUT_COST,
      upkeep: 0,
      locked: null,
      instant: true,
    });
  }
  if (!lift.lights) {
    opts.push({
      id: 'lift:lights',
      label: 'Put in lights',
      detail: `Lets this lift run for night skiing. Power on night-skiing evenings: ${money(lightsNightCost('lift', lift.length))}. The lift stays open while they go in.`,
      cost: lightsCost('lift', lift.length),
      upkeep: 0,
      locked: lockReason({ research: 'lighting' }, world),
      instant: true,
    });
  }
  return opts;
}

function trailOptions(world, trail) {
  if (!trail) return [];
  const opts = [];
  const busy = trail.pending ? (inSummer(world) ? 'Work finishes at the end of the month' : 'Closed for work until tomorrow') : null;
  if (!trail.wide) {
    const trees = world.countTreesForTrail(trail.path, WIDE_TRAIL_WIDTH);
    opts.push({
      id: 'trail:widen',
      label: 'Widen the trail',
      detail: 'More room to turn: less crowding on busy days.',
      cost: widenCost(trail.length, trees),
      upkeep: 0,
      locked: busy,
    });
  }
  if (!trail.nets) {
    opts.push({
      id: 'trail:nets',
      label: 'Add safety nets',
      detail: 'Fencing on the steep parts: far fewer injuries.',
      cost: netsCost(trail.length),
      upkeep: 0,
      locked: busy || lockReason({ research: 'nets' }, world),
    });
  }
  if (!trail.snowmaking) {
    opts.push({
      id: 'trail:snowmaking',
      label: 'Install snowmaking',
      detail: 'Snow guns cover the trail on cold nights, so it opens in thin years and lasts into spring. Each night they run costs water and power.',
      cost: snowmakingCost(trail.length),
      upkeep: 0,
      locked: busy,
    });
  }
  if (!trail.lights) {
    opts.push({
      id: 'trail:lights',
      label: 'Put in lights',
      detail: `Floodlights so this trail stays open for night skiing. Power on night-skiing evenings: ${money(lightsNightCost('trail', trail.length))}. The trail stays open while they go in.`,
      cost: lightsCost('trail', trail.length),
      upkeep: 0,
      locked: lockReason({ research: 'lighting' }, world),
      instant: true,
    });
  }
  if (!trail.exploders && avalancheProne(world, trail)) {
    opts.push({
      id: 'trail:exploders',
      label: 'Install remote exploders',
      detail: 'Gas exploders clear this trail of avalanche danger at 8:30 AM on their own, so patrol is free for everything else.',
      cost: explodersCost(trail.length),
      upkeep: 0,
      locked: lockReason({ research: 'avalanche' }, world),
      instant: true,
    });
  }
  if ((trail.regrade || 0) < MAX_REGRADE) {
    const after = difficultyForSlope(trail.rawMaxSlope - REGRADE_DEGREES * ((trail.regrade || 0) + 1));
    opts.push({
      id: 'trail:regrade',
      label: 'Regrade the steepest pitch',
      detail: `Earthworks take ${REGRADE_DEGREES}° off the steepest section${after < trail.difficulty ? ', making this an easier run' : ''}.`,
      cost: regradeCost(trail.length),
      upkeep: 0,
      locked: busy || lockReason({ research: 'earthworks', summerOnly: true }, world),
    });
  }
  return opts;
}

function lodgeOptions(world) {
  const next = LODGE_TIERS[world.lodge.tier + 1];
  if (!next) return [];
  return [
    {
      id: 'lodge:up',
      label: `Upgrade to ${next.name}`,
      detail: `${next.seats} lunch seats, guests spend more and leave happier.`,
      cost: next.cost,
      upkeep: next.upkeep - LODGE_TIERS[world.lodge.tier].upkeep,
      locked: world.lodge.pending != null ? busyText(world) : lockReason(next, world),
    },
  ];
}

function parkingOptions(world) {
  const P = world.parking;
  const next = PARKING_TIERS[P.tier + 1];
  if (!next) return [];
  const blocked = lotBlocker(world, P.tier + 1);
  return [
    {
      id: 'parking:up',
      label: `Upgrade to a ${next.name.toLowerCase()}`,
      detail: `${next.spaces} spaces (${PARKING_TIERS[P.tier].spaces} now). ${next.blurb}`,
      cost: next.cost,
      upkeep: next.upkeep - PARKING_TIERS[P.tier].upkeep,
      locked: P.pending != null ? busyText(world) : lockReason(next, world) || (blocked ? `${blocked}. Move it first.` : null),
      keepsOpen: true,
    },
  ];
}

/** Buy a bus line: a one-off setup cost, then a daily contract on ski days. */
export function buyBusLine(world, id) {
  const line = BUS_LINES[id];
  if (!line) return { ok: false, error: 'No such bus line.' };
  if (world.buses[id]) return { ok: false, error: 'You already run this line.' };
  const locked = lockReason(line, world);
  if (locked) return { ok: false, error: locked };
  if (!spend(world, line.cost, 'building')) return { ok: false, error: `You need ${money(line.cost)} for this.` };
  world.buses[id] = { on: true };
  world.revision += 1;
  return { ok: true };
}

export function setBusLine(world, id, on) {
  if (!world.buses[id]) return;
  world.buses[id].on = on;
  world.revision += 1;
}

export function busLineLock(world, id) {
  return lockReason(BUS_LINES[id], world);
}

function busyText(world) {
  return inSummer(world) ? 'Being upgraded this month' : 'Already upgrading overnight';
}

/**
 * Buy an upgrade. In winter the structure closes now and reopens upgraded tomorrow morning;
 * in summer the work simply finishes at the end of the month.
 */
export function buyUpgrade(world, target, optionId) {
  const opt = upgradeOptions(world, target).find((o) => o.id === optionId);
  if (!opt) return { ok: false, error: 'That upgrade isn’t available.' };
  if (opt.locked) return { ok: false, error: opt.locked };
  if (!spend(world, opt.cost, 'upgrades')) return { ok: false, error: `You need ${money(opt.cost)} for this.` };
  const where = target.kind === 'lodge' ? world.lodge.name || 'The lodge' : null;
  const summer = inSummer(world);

  // Small additions go in at once, without closing anything.
  if (opt.instant) {
    const thing = target.kind === 'lift' ? world.lifts.get(target.id) : world.trails.get(target.id);
    const what = optionId.split(':')[1];
    if (what === 'hut') thing.hut = true;
    if (what === 'lights') thing.lights = true;
    if (what === 'exploders') thing.exploders = true;
    thing.buildCost = (thing.buildCost || 0) + opt.cost;
    if (what === 'hut') world.restation?.();
    world.revision += 1;
    return { ok: true, instant: true };
  }

  if (target.kind === 'lift') {
    const lift = world.lifts.get(target.id);
    lift.pending = optionId.split(':')[1];
    lift.buildCost = (lift.buildCost || 0) + opt.cost;
    if (!summer) {
      world.closeLift(lift);
      world.notify(`${lift.name} is closed for the rest of the day while it’s upgraded.`);
    }
  } else if (target.kind === 'trail') {
    const trail = world.trails.get(target.id);
    trail.pending = optionId.split(':')[1];
    trail.buildCost = (trail.buildCost || 0) + opt.cost;
    if (!summer) {
      trail.closed = true;
      world.notify(`${trail.name} is closed for the rest of the day for work.`);
    }
  } else if (target.kind === 'parking') {
    world.parking.pending = world.parking.tier + 1;
  } else if (target.kind === 'lodge') {
    world.lodge.pending = world.lodge.tier + 1;
    if (!summer) {
      world.lodge.closed = true;
      world.notify(`${where} is closed for the rest of the day while it’s upgraded.`);
    }
  }
  world.revision += 1;
  return { ok: true };
}

/** Grooming is an operating choice, not construction: it changes right away. */
export function setGrooming(world, trail, level) {
  const g = GROOMING[level];
  if (!g) return { ok: false };
  const locked = lockReason(g, world);
  if (locked) return { ok: false, error: locked };
  trail.grooming = level;
  world.revision += 1;
  return { ok: true };
}

export function groomingLock(world, level) {
  return lockReason(GROOMING[level], world);
}

/** Finish construction overnight (or at the end of a summer month). */
function applyOvernight(world) {
  for (const lift of world.lifts.values()) {
    if (lift.pending) {
      lift.type = lift.pending;
      lift.pending = null;
      const spec = LIFT_TYPES[lift.type];
      lift.rideSeconds = lift.cableLength / spec.speed;
      lift.capacityPerHour = Math.round((3600 * spec.speed * spec.seats) / spec.chairSpacing);
      world.notify(`${lift.name} reopens as a ${spec.name}!`, 'good');
    }
    lift.closed = false;
    lift.extending = false;
  }
  for (const trail of world.trails.values()) {
    if (trail.pending === 'widen') {
      trail.wide = true;
      trail.width = WIDE_TRAIL_WIDTH;
      trail.bounds = null;
    } else if (trail.pending === 'nets') {
      trail.nets = true;
    } else if (trail.pending === 'snowmaking') {
      trail.snowmaking = true;
      trail.snowOn = true;
    } else if (trail.pending === 'regrade') {
      trail.regrade = (trail.regrade || 0) + 1;
      world.applyRegrade(trail);
    }
    if (trail.pending) world.notify(`${trail.name} reopens, improved.`, 'good');
    trail.pending = null;
    trail.closed = false;
  }
  if (world.lodge.pending != null) {
    lodgeUpgraded(world, world.lodge.tier, world.lodge.pending);
    world.lodge.tier = world.lodge.pending;
    world.lodge.pending = null;
    world.notify(world.lodge.name ? `${world.lodge.name} reopens as a ${LODGE_TIERS[world.lodge.tier].name.toLowerCase()}!` : `Your ${LODGE_TIERS[world.lodge.tier].name.toLowerCase()} is open!`, 'good');
  }
  world.lodge.closed = false;
  if (world.parking?.pending != null) {
    world.parking.tier = world.parking.pending;
    world.parking.pending = null;
    world.refreshPaths?.();
    world.notify(`Your ${PARKING_TIERS[world.parking.tier].name.toLowerCase()} is open: ${PARKING_TIERS[world.parking.tier].spaces} spaces.`, 'good');
  }
  world.refreshTrees();
}

// ---------------------------------------------------------------- research

export function researchList(world) {
  const active = world.research.active;
  return RESEARCH.map((r) => {
    let status = 'available';
    let locked = null;
    if (world.research.done.has(r.id)) status = 'done';
    else if (active && active.id === r.id) status = 'active';
    else {
      const missing = (r.requires || []).find((id) => !world.research.done.has(id));
      if (missing && !world.rules?.unlockAll) locked = `Needs research: ${researchName(missing)}`;
      else if (r.milestone && !world.milestones.has(r.milestone) && !world.rules?.unlockAll) locked = `Needs milestone: ${milestoneName(r.milestone)}`;
      else if (active) locked = 'Another project is in progress';
    }
    return { ...r, status, locked, daysLeft: status === 'active' ? active.daysLeft : r.days };
  });
}

export function startResearch(world, id) {
  const r = researchList(world).find((x) => x.id === id);
  if (!r || r.status !== 'available') return { ok: false, error: 'That project isn’t available.' };
  if (r.locked) return { ok: false, error: r.locked };
  if (!spend(world, r.cost, 'research')) return { ok: false, error: `You need ${money(r.cost)} to start this.` };
  world.research.active = { id, daysLeft: r.days };
  return { ok: true };
}

function advanceResearch(world) {
  const active = world.research.active;
  if (!active) return null;
  active.daysLeft -= 1;
  if (active.daysLeft > 0) return null;
  world.research.done.add(active.id);
  world.research.active = null;
  return RESEARCH.find((r) => r.id === active.id);
}

// ---------------------------------------------------------------- milestones

/** Check milestones; returns the ones newly reached. */
export function checkMilestones(world, summary) {
  const reached = [];
  const hit = (id, cond) => {
    if (cond && !world.milestones.has(id)) {
      world.milestones.add(id);
      reached.push(MILESTONES.find((m) => m.id === id));
    }
  };
  hit('first_lift', world.lifts.size > 0);
  hit('first_trail', world.trails.size > 0);
  const levels = new Set([...world.trails.values()].map((t) => t.difficulty));
  hit('all_levels', levels.size === 4);
  hit('levelups_25', world.totals.levelUps >= 25);
  hit('stars_4', world.reputation >= 4);
  hit('first_season', (world.season?.completed || 0) >= 1);
  hit('passes_50', (world.season?.passesSold || 0) >= 50);
  hit('thin_year', (world.weather?.thinWinters || 0) >= 1);
  if (summary) {
    hit('profit_5k', summary.profit >= 5000);
    hit('guests_100', summary.visitors >= 100);
    hit('powder_day', summary.visitors >= 100 && !!world.weather?.powderDay);
  }
  return reached;
}

// ---------------------------------------------------------------- end of day

/** Pay the day's bills, update reputation, research and milestones. Returns a finance report. */
export function closeBooks(world) {
  const s = world.stats;
  const costs = moneyOn(world) ? dailyCosts(world) : { upkeep: 0, grooming: 0, loan: 0, town: 0, wages: 0, buses: 0, lights: 0, total: 0 };
  world.cash -= costs.total;
  world.ledger.upkeep += costs.upkeep;
  world.ledger.grooming += costs.grooming;
  world.ledger.townUpkeep += costs.town;
  world.ledger.wages += costs.wages;
  world.ledger.buses = (world.ledger.buses || 0) + costs.buses;
  world.ledger.lights = (world.ledger.lights || 0) + costs.lights;
  world.ledger.loan += costs.loan;
  if (world.loan) {
    world.loan.remaining -= costs.loan;
    if (world.loan.remaining <= 0.5) world.loan = null;
  }

  const L = world.ledger;
  const earned = L.tickets + L.food + L.town + L.lessons + L.lodging + (L.parking || 0);
  const running = L.upkeep + L.grooming + L.snowmaking + L.wages + L.townUpkeep + (L.buses || 0) + (L.lights || 0);
  const income = earned + L.refunds;
  const spending = L.building + L.upgrades + L.research + running + L.loan;
  const operating = earned - running;

  // Reputation follows the day's average mood (a happy 70 is about 3.5 stars).
  const before = world.reputation;
  if (s.moodCount) {
    const target = (s.moodSum / s.moodCount / 100) * 5;
    world.reputation = Math.max(0, Math.min(5, world.reputation * 0.65 + target * 0.35));
  }
  // An avalanche on an open trail makes the news.
  if (s.slides) world.reputation = Math.max(0, world.reputation - 0.3 * s.slides);

  world.totals.levelUps += s.levelUps;
  world.totals.visitors += s.visitors;

  const finishedResearch = advanceResearch(world);

  const loanEvent = checkBroke(world);

  const report = {
    ledger: { ...L },
    income,
    spending,
    operating,
    profit: income - spending,
    cash: world.cash,
    reputationBefore: before,
    reputation: world.reputation,
    finishedResearch,
    loanEvent,
    gameOver: world.gameOver,
  };
  report.milestones = checkMilestones(world, { profit: operating, visitors: s.visitors });
  return report;
}

/** Bankruptcy and the one-time rescue loan. Returns the loan event, if one happened. */
function checkBroke(world) {
  const broke = world.rules?.broke || 'loan';
  if (!moneyOn(world) || world.cash >= 0 || broke === 'debt') return null;
  if (broke === 'loan' && !world.loanUsed) {
    const amount = Math.round((-world.cash + LOAN.cushion) / 1000) * 1000;
    const owed = Math.round(amount * (1 + LOAN.interest));
    world.cash += amount;
    world.loan = { remaining: owed, perDay: Math.ceil(owed / LOAN.days) };
    world.loanUsed = true;
    return { amount, owed, perDay: world.loan.perDay, days: LOAN.days };
  }
  world.gameOver = true;
  return null;
}

// ---------------------------------------------------------------- summer

/** A summer month's running costs: lifts and the lodge sit idle but still need looking after. */
export function monthlyCosts(world) {
  let daily = LODGE_TIERS[world.lodge.tier].upkeep;
  for (const lift of world.lifts.values()) daily += liftUpkeep(lift);
  daily += townUpkeep(world) + parkingUpkeep(world);
  return Math.round(daily * SUMMER_UPKEEP_DAYS);
}

/** Summer guests at the inn: hikers and families fill some rooms. */
export function summerLodging(world, i) {
  let rooms = 0;
  for (const b of world.town?.values() || []) if (b.type === 'inn') rooms += BUILDINGS.inn.rooms;
  // Summer rooms go for a little less than winter ones.
  const rate = Math.round(priceOf(world, 'inn') * 0.78);
  return Math.round(rooms * 6 * 0.5 * summerDemand(i) * (0.6 + 0.1 * world.reputation) * Math.min(1.25, buyFactor(world, 'inn'))) * rate;
}

/** Hikers, bikers and sightseers expected in summer month `i`. */
export function summerVisitors(world, i) {
  const lifts = [...world.lifts.values()];
  const gondolas = lifts.filter((l) => l.type === 'gondola').length;
  const base = summerVisitorBase(lifts.length, gondolas, world.reputation);
  return Math.round(base * summerDemand(i) * (world.rules?.guests || 1));
}

/** Close a summer month's books: summer visitors, upkeep, research, finished projects. */
export function closeMonth(world, i) {
  const visitors = summerVisitors(world, i);
  const lodging = moneyOn(world) ? summerLodging(world, i) : 0;
  const income = moneyOn(world) ? visitors * SUMMER_SPEND + lodging : 0;
  const costs = moneyOn(world) ? monthlyCosts(world) : 0;
  earn(world, income, 'summer');
  world.cash -= costs;
  world.ledger.upkeep += costs;
  const finishedResearch = advanceResearch(world);
  applyOvernight(world);
  const loanEvent = checkBroke(world);
  const report = { visitors, income, costs, cash: world.cash, finishedResearch, loanEvent, gameOver: world.gameOver, ledger: { ...world.ledger } };
  resetLedger(world);
  return report;
}

// ---------------------------------------------------------------- season passes

/**
 * Sell season passes on opening day. Happy returning guests buy them; a fair price sells more.
 * Pass holders don't buy day tickets and come back more often. Returns {sold, price, revenue}.
 */
export function sellPasses(world, rng) {
  const price = world.passPrice;
  const year = world.season?.year || 1;
  const demand = moneyOn(world) ? passDemand(price, world.reputation) : 1;
  let sold = 0;
  for (const g of world.guests.values()) {
    g.pass = false;
    if (!g.visits || g.lastMood === null || g.lastMood < 50) continue;
    const keen = 0.06 + ((g.lastMood - 50) / 50) * 0.4 + Math.min(0.15, g.visits * 0.03);
    if (rng.chance(Math.min(0.85, keen * demand))) {
      g.pass = year;
      sold++;
    }
  }
  const revenue = moneyOn(world) ? sold * price : 0;
  earn(world, revenue, 'passes');
  return { sold, price, revenue };
}

export function startNewDay(world) {
  applyOvernight(world);
  resetLedger(world);
}

export { applyOvernight };
