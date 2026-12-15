// Saving and loading a whole game as plain JSON. The terrain isn't stored: it is
// regenerated from the map number and type, which always gives the same mountain.

import { loadPrices } from './prices.js';
import { World } from './world.js';
import { Rng } from './rng.js';
import { assignStaff, staffForOldSave } from './staff.js';
import { connectBuilding, refreshPaths } from './paths.js';

export const SAVE_VERSION = 4;

// Guests are the bulk of a save, so they are stored as rows in this column order.
const GUEST_FIELDS = ['id', 'name', 'skill', 'preference', 'visits', 'lastMood', 'jacket', 'pants', 'hat', 'totalRuns', 'lastDay', 'named', 'pass'];

// Runtime-only trail fields that are rebuilt on load.
const TRAIL_SKIP = new Set(['bounds', 'skiing', 'crowd']);

/** Round floats so the JSON stays small. Three decimals is far finer than anything visible. */
function round(value) {
  if (typeof value !== 'number' || Number.isInteger(value)) return value;
  return Math.round(value * 1000) / 1000;
}

function copy(obj, skip) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (!skip || !skip.has(k)) out[k] = v;
  return out;
}

/** A plain object holding everything needed to rebuild `world`. */
export function serializeWorld(world) {
  return {
    v: SAVE_VERSION,
    id: world.saveId || null,
    savedAt: Date.now(),
    seed: world.seedText,
    mapType: world.mapType,
    rules: { ...world.rules },
    resortName: world.resortName,
    hemisphere: world.hemisphere,
    state: {
      season: world.season,
      seasonStats: world.seasonStats,
      monthReports: world.monthReports || [],
      passPrice: world.passPrice,
      weather: world.weather,
      staff: world.staff,
      lessonsLeft: world.lessonsLeft,
      day: world.day,
      minutes: world.minutes,
      phase: world.phase,
      nextId: world.nextId,
      rng: world.rng.state,
      cash: world.cash,
      ticketPrice: world.ticketPrice,
      reputation: world.reputation,
      loan: world.loan,
      loanUsed: world.loanUsed,
      gameOver: world.gameOver,
      research: { done: [...world.research.done], active: world.research.active },
      milestones: [...world.milestones],
      lodge: world.lodge,
      site: { office: world.terrain.base.office, parking: world.terrain.base.parking, road: world.terrain.base.road || null, setup: world.setup || null, officeName: world.officeName || '' },
      parking: world.parking,
      buses: world.buses,
      patrol: world.patrol,
      night: world.night,
      prices: world.prices,
      nightToday: !!world.nightToday,
      avyMorning: world.avyMorning || null,
      totals: world.totals,
      ledger: world.ledger,
      stats: world.stats,
      lastSummary: world.lastSummary || null,
      events: world.events,
      eventSeq: world.eventSeq || 0,
      arrivals: world.arrivals,
    },
    lifts: [...world.lifts.values()],
    trails: [...world.trails.values()].map((t) => copy(t, TRAIL_SKIP)),
    town: [...world.town.values()],
    paths: [...world.paths.values()],
    guests: [...world.guests.values()].map((g) => GUEST_FIELDS.map((f) => g[f] ?? null)),
    skiers: [...world.skiers.values()].map((s) => ({ ...s, guest: s.guest.id })),
  };
}

/** The save as a compact JSON string. */
export function saveToJson(world) {
  return JSON.stringify(serializeWorld(world), (key, value) => round(value));
}

/** Short facts about a save for a load list, without rebuilding the world. */
export function saveSummary(data) {
  return {
    resortName: data.resortName,
    day: data.state.day,
    year: data.state.season?.year || 1,
    phase: data.state.season?.phase || 'winter',
    month: data.state.season?.month ?? 0,
    seasonDay: data.state.season?.day ?? data.state.day,
    seasons: data.v >= 2 && data.rules.seasons !== false,
    hemisphere: data.hemisphere || 'north',
    cash: data.state.cash,
    money: data.rules.money,
    mapType: data.mapType,
    seed: data.seed,
    lifts: data.lifts.length,
    trails: data.trails.length,
    stars: data.state.reputation,
    savedAt: data.savedAt,
    gameOver: data.state.gameOver,
  };
}

/** Rebuild a World from `data` (an object from serializeWorld, or its JSON). Throws if it can't. */
export function loadWorld(data) {
  if (typeof data === 'string') data = JSON.parse(data);
  if (!data || typeof data !== 'object' || !data.state) throw new Error('This is not a saved game.');
  if (data.v > SAVE_VERSION) throw new Error('This save is from a newer version of the game.');

  // Version 1 saves came before seasons: they carry on as endless winter.
  const rules = data.v < 2 ? { ...data.rules, seasons: false } : data.rules;
  const world = new World(data.seed, { mapType: data.mapType, rules, resortName: data.resortName, hemisphere: data.hemisphere });
  const s = data.state;

  // Where the ticket office and parking lot were placed (older saves keep the defaults).
  if (s.site) {
    if (s.site.office) world.terrain.base.office = { ...s.site.office };
    if (s.site.parking) world.terrain.base.parking = { ...s.site.parking };
    world.terrain.base.road = s.site.road ? s.site.road.map((p) => ({ ...p })) : null;
    world._road = null;
    world.terrain._busRoad = null;
    world.setup = s.site.setup || null;
    world.officeName = s.site.officeName || '';
  }
  world.lifts = new Map(data.lifts.map((l) => [l.id, { ...l }]));
  world.trails = new Map(data.trails.map((t) => [t.id, { ...t, skiing: 0, crowd: 0 }]));
  world.town = new Map((data.town || []).map((b) => [b.id, { ...b }]));
  world.paths = new Map((data.paths || []).map((p) => [p.id, { ...p, a: { ...p.a }, b: { ...p.b } }]));
  world.guests = new Map();
  for (const row of data.guests) {
    const g = {};
    GUEST_FIELDS.forEach((f, i) => {
      if (row[i] !== null && row[i] !== undefined) g[f] = row[i];
    });
    if (g.lastMood === undefined) g.lastMood = null;
    world.guests.set(g.id, g);
  }

  // Rebuild trees and lookup tables before the clock and arrivals come back,
  // so the rebuild doesn't invite extra guests.
  world.arrivals = null;
  world._restoreTrees();
  world._recomputeNetwork();

  world.day = s.day;
  world.minutes = s.minutes;
  world.phase = s.phase === 'summary' && s.lastSummary ? 'summary' : 'running';
  world.nextId = s.nextId;
  world.rng = new Rng(0);
  world.rng.state = s.rng >>> 0;
  world.cash = s.cash;
  world.ticketPrice = s.ticketPrice;
  if (s.passPrice) world.passPrice = s.passPrice;
  if (s.season) world.season = { ...world.season, ...s.season };
  else world.season.day = s.day;
  if (s.seasonStats) world.seasonStats = { ...world.seasonStats, ...s.seasonStats };
  world.monthReports = s.monthReports || [];
  // Saves from before the weather keep the fresh snowpack the new world started with.
  if (s.weather) world.weather = { ...world.weather, ...s.weather, bands: [...s.weather.bands] };
  world.reputation = s.reputation;
  world.loan = s.loan;
  world.loanUsed = s.loanUsed;
  world.gameOver = s.gameOver;
  world.research = { done: new Set(s.research.done), active: s.research.active };
  world.milestones = new Set(s.milestones);
  world.lodge = { ...world.lodge, ...s.lodge };
  // Saves from before parking mattered get a paved lot, so busy resorts aren't suddenly cut short.
  world.parking = s.parking ? { ...world.parking, ...s.parking } : { ...world.parking, tier: 1 };
  world.buses = s.buses ? JSON.parse(JSON.stringify(s.buses)) : {};
  if (s.patrol) world.patrol = JSON.parse(JSON.stringify(s.patrol));
  if (s.night) world.night = { ...world.night, ...s.night };
  loadPrices(world, s.prices);
  world.nightToday = !!s.nightToday;
  world.nightClose = 20 * 60 + 30;
  world.avyMorning = s.avyMorning || null;
  world.totals = { ...world.totals, ...s.totals };
  world.ledger = { ...world.ledger, ...s.ledger };
  world.stats = { ...world.stats, ...s.stats };
  world.lastSummary = s.lastSummary || undefined;
  world.events = s.events || [];
  world.eventSeq = s.eventSeq || 0;
  world.arrivals = (s.arrivals || []).filter((a) => world.guests.has(a.guestId));

  world.skiers = new Map();
  for (const raw of data.skiers) {
    const guest = world.guests.get(raw.guest);
    if (!guest) continue;
    world.skiers.set(raw.id, { ...raw, guest });
  }
  // A lift's chairs and line must only name skiers that still exist.
  for (const lift of world.lifts.values()) {
    lift.queue = (lift.queue || []).filter((id) => world.skiers.has(id));
    lift.chairs = (lift.chairs || []).map((c) => c.filter((id) => world.skiers.has(id)));
  }
  // Saves from before walking paths: link every building to the base area.
  if (!data.paths) for (const b of world.town.values()) connectBuilding(world, b);
  refreshPaths(world);
  // Saves from before staff: hire a crew for what's built, with time to build beds.
  if (s.staff) world.staff = { ...s.staff, list: s.staff.list.map((p) => ({ ...p })) };
  else staffForOldSave(world);
  const lessons = s.lessonsLeft;
  // Incidents must name skiers that still exist.
  world.patrol.incidents = world.patrol.incidents.filter((i) => world.skiers.has(i.skierId));
  assignStaff(world, { midday: true });
  if (lessons != null) world.lessonsLeft = lessons;
  world.saveId = data.id || null;
  world.revision += 1;
  return world;
}
