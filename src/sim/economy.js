// Money, upgrades, research and milestones: all the tunable numbers in one place.

export const STARTING_CASH = 60000;
export const DEFAULT_TICKET = 45;
export const REMOVE_REFUND = 0.25; // share of build cost returned when you remove something

// ---------------------------------------------------------------- lifts

/** Lift tiers in upgrade order. Specs used by the simulation live in network.js LIFT_TYPES. */
export const LIFT_TIERS = ['double', 'quad', 'hsquad', 'gondola'];

export const LIFT_ECON = {
  double: { upkeep: 300 },
  quad: { upkeep: 450, upgradeFactor: 0.7, blurb: 'Four seats per chair: twice the riders, shorter lines.' },
  hsquad: {
    upkeep: 700,
    upgradeFactor: 0.9,
    research: 'grips',
    blurb: 'Detachable chairs slow down to load, then race up the hill.',
  },
  gondola: {
    upkeep: 1200,
    upgradeFactor: 1.6,
    research: 'gondola',
    summerOnly: true,
    blurb: 'Enclosed 8-person cabins: fast, warm, and the guests love it.',
  },
};

/** Cost of a new double chair. Length in world units. */
export function liftBuildCost(length) {
  return Math.round((8000 + 60 * length) / 100) * 100;
}

/** Mid-stations a lift can have (so at most three sections). */
export const MAX_STOPS = 2;
/** What building a lift of each tier costs, relative to a double chair. */
const TIER_BUILD = { double: 1, quad: 1.5, hsquad: 2.2, gondola: 3.6 };

/**
 * Extending a lift with another stop costs more than building that length new:
 * the old station is rebuilt as a mid-station and the whole line is re-cabled.
 */
export function extensionCost(addedLength, type) {
  return Math.round((liftBuildCost(addedLength) * 1.35 * (TIER_BUILD[type] || 1) + 3000) / 100) * 100;
}

// ---------------------------------------------------------------- trails

export const TREE_CLEAR_COST = 60;

export function trailBuildCost(length, treesCleared) {
  return Math.round((35 * length + TREE_CLEAR_COST * treesCleared) / 50) * 50;
}

export const GROOMING = [
  { name: 'None', short: 'None', fallMult: 1.25, runMood: -1, cost: () => 0 },
  { name: 'Occasional', short: 'Some', fallMult: 1, runMood: 0, cost: (len) => Math.round(60 + 0.5 * len) },
  {
    name: 'Nightly',
    short: 'Nightly',
    fallMult: 0.7,
    runMood: 2,
    research: 'snowcats',
    cost: (len) => Math.round(150 + 1.5 * len),
  },
];

/** Snow guns and pipes along a trail. */
export function snowmakingCost(length) {
  return Math.round((4000 + 45 * length) / 50) * 50;
}

/** Water and power for one night of snowmaking on a trail. */
export function snowmakingNightCost(length) {
  return Math.round(120 + 3 * length);
}

export const WIDE_TRAIL_WIDTH = 6.6;
export const REGRADE_DEGREES = 3; // per level
export const MAX_REGRADE = 2;

export function widenCost(length, treesCleared) {
  return Math.round((30 * length + TREE_CLEAR_COST * treesCleared) / 50) * 50;
}

export function netsCost(length) {
  return Math.round((2000 + 25 * length) / 50) * 50;
}

export function regradeCost(length) {
  return Math.round((70 * length) / 50) * 50;
}

// ---------------------------------------------------------------- lodge

export const LODGE_TIERS = [
  { name: 'Warming hut', seats: 15, spend: 8, upkeep: 80, mood: 0 },
  { name: 'Lodge', seats: 40, spend: 16, upkeep: 220, mood: 3, cost: 15000 },
  { name: 'Grand lodge', seats: 100, spend: 24, upkeep: 500, mood: 6, cost: 45000, milestone: 'guests_100', summerOnly: true },
];

// ---------------------------------------------------------------- research

export const RESEARCH = [
  { id: 'snowcats', name: 'Snowcat fleet', cost: 12000, days: 1, unlocks: 'Nightly grooming' },
  { id: 'nets', name: 'Safety netting', cost: 8000, days: 1, unlocks: 'Safety nets on trails' },
  { id: 'grips', name: 'Detachable grips', cost: 20000, days: 2, unlocks: 'High-speed quad lifts' },
  { id: 'earthworks', name: 'Earthworks', cost: 18000, days: 2, unlocks: 'Trail regrading' },
  { id: 'avalanche', name: 'Avalanche control systems', cost: 14000, days: 2, unlocks: 'Remote exploders on steep trails' },
  { id: 'lighting', name: 'Night lighting', cost: 12000, days: 1, unlocks: 'Lights on lifts and trails, and night skiing' },
  { id: 'transit', name: 'Bus contracts', cost: 8000, days: 1, unlocks: 'Bus lines (tap the parking lot)' },
  { id: 'garage', name: 'Parking structures', cost: 15000, days: 2, unlocks: 'The parking garage' },
  {
    id: 'gondola',
    name: 'Gondola cabins',
    cost: 45000,
    days: 3,
    unlocks: 'Gondola lifts',
    requires: ['grips'],
    milestone: 'stars_4',
  },
];

// ---------------------------------------------------------------- milestones

export const MILESTONES = [
  { id: 'first_lift', name: 'Open your first lift' },
  { id: 'first_trail', name: 'Open your first trail' },
  { id: 'all_levels', name: 'Offer green, blue, black and double black runs' },
  { id: 'profit_5k', name: 'Make $5,000 profit in one day' },
  { id: 'guests_100', name: 'Host 100 guests in one day', unlocks: 'Grand lodge' },
  { id: 'stars_4', name: 'Reach a 4-star reputation', unlocks: 'Gondola cabins research' },
  { id: 'levelups_25', name: 'Help 25 guests level up' },
  { id: 'first_season', name: 'Finish your first winter' },
  { id: 'passes_50', name: 'Sell 50 season passes' },
  { id: 'thin_year', name: 'Make it through a thin snow year' },
  { id: 'powder_day', name: 'Host 100 guests on a powder day' },
];

// ---------------------------------------------------------------- summer

/** A summer month's running costs, as a multiple of one winter day's upkeep (lifts and lodge idle). */
export const SUMMER_UPKEEP_DAYS = 2.5;
/** What a summer visitor (hiker, biker, sightseer) spends on lift rides and snacks. */
export const SUMMER_SPEND = 12;

/** Summer visitors in a month, before the month's own busy-ness. */
export function summerVisitorBase(lifts, gondolas, stars) {
  if (!lifts) return 0;
  return (30 + 55 * lifts + 90 * gondolas) * reputationDemand(stars);
}

// ---------------------------------------------------------------- season passes

/** How the pass price scales how many guests buy one. Fair pass price = 7 fair tickets. */
export function passDemand(price, stars) {
  const fair = fairPrice(stars) * 7;
  return Math.min(1.4, Math.max(0.05, 1.7 - price / fair));
}

// ---------------------------------------------------------------- loan

export const LOAN = { cushion: 25000, interest: 0.15, days: 20 };

// ---------------------------------------------------------------- demand

/** Price guests consider fair at a given reputation (0..5 stars). */
export function fairPrice(stars) {
  return 30 + 8 * stars;
}

/** How a ticket price scales the number of visitors. */
export function priceDemand(price, stars) {
  const fair = fairPrice(stars);
  return Math.min(1.35, Math.max(0.2, 1.5 - (0.5 * price) / fair));
}

/** How reputation scales the number of visitors. */
export function reputationDemand(stars) {
  return 0.6 + 0.2 * stars;
}

export function money(n) {
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
}
