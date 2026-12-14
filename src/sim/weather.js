// Weather and snow: each ski day has weather (with a forecast for tomorrow), every
// winter has its own snow year, and every trail has a snow depth and a surface that
// grooming, snowmaking, skiers, sun and storms all change. Pure logic on a World.

import { Rng } from './rng.js';
import { METERS_PER_UNIT } from './terrain.js';
import { WINTER_DAYS } from './seasons.js';
import { GROOMING, snowmakingNightCost } from './economy.js';

export const WEATHER = {
  sun: { name: 'Bluebird', short: 'Sunny', demand: 1.12, snow: [0, 0], temp: -5, mood: 0.6 },
  cloud: { name: 'Cloudy', short: 'Cloudy', demand: 1, snow: [0, 3], temp: -3, mood: 0 },
  snow: { name: 'Snowing', short: 'Snow', demand: 0.95, snow: [6, 16], temp: -6, mood: 0 },
  storm: { name: 'Storm', short: 'Storm', demand: 0.7, snow: [20, 42], temp: -9, mood: -0.8, wind: true },
  thaw: { name: 'Warm spell', short: 'Warm', demand: 0.88, snow: [0, 0], temp: 4, mood: -0.2, warm: true },
};

/** Chances of each kind of day early, mid and late in the winter. */
const CLIMATE = {
  early: { sun: 0.24, cloud: 0.28, snow: 0.3, storm: 0.13, thaw: 0.05 },
  mid: { sun: 0.3, cloud: 0.24, snow: 0.27, storm: 0.14, thaw: 0.05 },
  late: { sun: 0.4, cloud: 0.2, snow: 0.15, storm: 0.06, thaw: 0.19 },
};

/** Snow years: how much it snows this winter. */
export const SNOW_YEARS = {
  thin: { name: 'Thin snow year', mult: 0.55 },
  normal: { name: 'Normal snow year', mult: 1 },
  big: { name: 'Big snow year', mult: 1.4 },
};

/** Snow luck rule: odds of [thin, normal, big] years, and how often thaws come. */
const LUCK = {
  reliable: { years: [0, 0.75, 0.25], thaw: 0.5 },
  normal: { years: [0.2, 0.6, 0.2], thaw: 1 },
  fickle: { years: [0.35, 0.35, 0.3], thaw: 1.5 },
};

/** Below this depth (cm) a trail can't open; below THIN_CM rocks show through. */
export const CLOSED_CM = 12;
export const THIN_CM = 30;
/** Snowmaking stops once a trail has this much snow. */
export const SNOWMAKING_TARGET = 100;
/** Snow guns add this much a night when it's cold enough. */
export const SNOWMAKING_CM = 12;
/** The guns need at least this cold (°C at the trail). */
export const SNOWMAKING_TEMP = -2;
/** Fresh snow counts as powder above this (cm). */
export const POWDER_CM = 10;
/** A morning with this much new snow is a powder day: crowds come. */
export const POWDER_DAY_CM = 15;
/** Lifts with their top above this share of the summit height stop for wind in a storm. */
export const WIND_HOLD_HEIGHT = 0.55;
/** Wind holds lift at noon. */
export const WIND_HOLD_UNTIL = 12 * 60;

const BANDS = 8;

export const SURFACES = {
  powder: { name: 'Powder', fall: 1, mood: 0 }, // depends on skill, see surfaceEffect
  groomed: { name: 'Corduroy', fall: 0.75, mood: 2 },
  packed: { name: 'Packed powder', fall: 0.9, mood: 0.5 },
  bumps: { name: 'Moguls', fall: 1.25, mood: -1 },
  icy: { name: 'Icy', fall: 1.6, mood: -2.5 },
  slush: { name: 'Spring slush', fall: 1.1, mood: -0.5 },
  thin: { name: 'Thin cover', fall: 1.35, mood: -2 },
};

// ---------------------------------------------------------------- setup

function rngOf(world) {
  const r = new Rng(0);
  r.state = world.weather.rng >>> 0;
  return r;
}

function saveRng(world, r) {
  world.weather.rng = r.state >>> 0;
}

/** How far through the winter we are (0..1). Endless winter stays in midwinter. */
function winterFraction(world) {
  if (!world.seasonsOn) return 0.45;
  return Math.min(1, (world.season.day - 1) / (WINTER_DAYS - 1));
}

function climateFor(f) {
  return f < 0.25 ? CLIMATE.early : f < 0.7 ? CLIMATE.mid : CLIMATE.late;
}

/** Spring warms up through the last part of the winter. */
function seasonTemp(f) {
  return f < 0.6 ? -1 : -1 + ((f - 0.6) / 0.4) * 6;
}

/** More snow falls high up. */
function elevFactor(world, y) {
  return 0.75 + 0.6 * Math.max(0, Math.min(1, y / world.terrain.maxHeight));
}

function bandHeight(world, i) {
  return (world.terrain.maxHeight * i) / (BANDS - 1);
}

/** Temperature (°C) at height y for a day whose mid-mountain temperature is `temp`. */
export function tempAt(world, temp, y) {
  const mid = world.terrain.maxHeight / 2;
  return temp + (mid - y) * METERS_PER_UNIT * 0.0065;
}

/** Fresh weather state for a new world. Uses its own random stream, so the rest of the game stays the same. */
export function initWeather(world) {
  world.weather = {
    rng: (world.seed ^ 0x2f6b3c1d) >>> 0 || 1,
    year: 'normal',
    bands: new Array(BANDS).fill(0),
    today: null,
    tomorrow: null,
    morningFresh: 0,
    powderDay: false,
    snowmakingNights: 0,
  };
  startWinterSnow(world);
}

function rollYear(world, r) {
  const luck = LUCK[world.rules.snowLuck] || LUCK.normal;
  const x = r.next();
  const [thin, normal] = luck.years;
  return x < thin ? 'thin' : x < thin + normal ? 'normal' : 'big';
}

function rollDay(world, r, f) {
  const luck = LUCK[world.rules.snowLuck] || LUCK.normal;
  const year = SNOW_YEARS[world.weather.year].mult;
  const c = climateFor(f);
  const odds = { ...c, snow: c.snow * Math.sqrt(year), storm: c.storm * Math.sqrt(year), thaw: c.thaw * luck.thaw };
  let total = 0;
  for (const v of Object.values(odds)) total += v;
  let x = r.next() * total;
  let type = 'cloud';
  for (const [k, v] of Object.entries(odds)) {
    x -= v;
    if (x <= 0) {
      type = k;
      break;
    }
  }
  const w = WEATHER[type];
  const snowfall = w.snow[1] ? Math.round((w.snow[0] + r.next() * (w.snow[1] - w.snow[0])) * year) : 0;
  const temp = Math.round((w.temp + seasonTemp(f) + (r.next() - 0.5) * 4) * 10) / 10;
  return { type, snowfall, temp };
}

/** A new winter: snow year, early-season snowpack and the first forecast, then its first morning. */
export function startWinterSnow(world) {
  prepareWinter(world);
  morning(world);
}

/** Roll the coming winter (at the end of summer, so opening day can announce it). */
export function prepareWinter(world) {
  const W = world.weather;
  const r = rngOf(world);
  W.year = world.seasonsOn ? rollYear(world, r) : 'normal';
  const mult = SNOW_YEARS[W.year].mult;
  W.morningFresh = 0;
  const start = (world.seasonsOn ? 45 + r.next() * 25 : 80) * mult;
  for (let i = 0; i < BANDS; i++) W.bands[i] = Math.round(start * elevFactor(world, bandHeight(world, i)));
  const f = winterFraction(world);
  W.today = rollDay(world, r, f);
  W.tomorrow = rollDay(world, r, Math.min(1, f + 1 / WINTER_DAYS));
  saveRng(world, r);
  for (const trail of world.trails.values()) {
    trail.made = 0;
    trail.fresh = 0;
    trail.traffic = 0;
    trail.surface = trail.grooming > 0 ? 'groomed' : 'packed';
  }
}

// ---------------------------------------------------------------- snow depth

/** Natural snow depth (cm) at height y. */
export function naturalDepth(world, y) {
  const b = world.weather.bands;
  const t = Math.max(0, Math.min(BANDS - 1, (y / world.terrain.maxHeight) * (BANDS - 1)));
  const i = Math.min(BANDS - 2, Math.floor(t));
  return Math.max(0, b[i] + (b[i + 1] - b[i]) * (t - i));
}

/** The height a trail's snow is judged at: near its bottom, where it runs out first. */
export function trailSnowY(trail) {
  if (trail.snowY != null) return trail.snowY;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of trail.path) {
    lo = Math.min(lo, p.y);
    hi = Math.max(hi, p.y);
  }
  trail.snowY = lo + 0.25 * (hi - lo);
  return trail.snowY;
}

export function trailDepth(world, trail) {
  return Math.round(naturalDepth(world, trailSnowY(trail)) + (trail.made || 0));
}

/** Today's temperature at a trail. */
export function trailTemp(world, trail) {
  return tempAt(world, world.weather.today?.temp ?? -4, trailSnowY(trail));
}

/** Snow falls everywhere, more of it higher up. */
function addSnow(world, cm) {
  if (cm <= 0) return;
  const W = world.weather;
  for (let i = 0; i < BANDS; i++) W.bands[i] += cm * elevFactor(world, bandHeight(world, i));
  for (const trail of world.trails.values()) {
    const add = cm * elevFactor(world, trailSnowY(trail));
    trail.fresh = Math.min(60, (trail.fresh || 0) + add);
    if (add >= 5 && trail.surface === 'icy') trail.surface = 'packed'; // new snow covers the ice
  }
}

/** A day's melt and settling. Made snow is denser and melts slower. */
function melt(world, day) {
  const W = world.weather;
  const sunny = day.type === 'sun' && winterFraction(world) > 0.6;
  const rate = (y) => {
    const t = tempAt(world, day.temp, y);
    return Math.max(0, t) * 3 + (sunny ? 1 : 0) + (day.type === 'thaw' && t > 2 ? 3 : 0);
  };
  for (let i = 0; i < BANDS; i++) W.bands[i] = Math.max(0, W.bands[i] * 0.99 - rate(bandHeight(world, i)));
  for (const trail of world.trails.values()) {
    const r = rate(trailSnowY(trail));
    if (trail.made) trail.made = Math.max(0, trail.made * 0.99 - r * 0.5);
    // Sun and wind crust the leftover fresh snow.
    trail.fresh = (trail.fresh || 0) * (day.snowfall ? 0.6 : 0.3);
    if (r > 0 && trail.surface !== 'groomed') trail.warmed = true;
  }
}

// ---------------------------------------------------------------- night and morning

/** Is this trail groomed tonight? Occasional grooming is every other night. */
function groomedTonight(world, trail) {
  if (trail.grooming === 2) return true;
  if (trail.grooming === 1) return (world.day + trail.id) % 2 === 0;
  return false;
}

/**
 * Between two ski days: the rest of today's snow, the day's melt, grooming, snowmaking,
 * then tomorrow's weather arrives (with its overnight snow) and a new forecast is made.
 */
export function weatherOvernight(world) {
  const W = world.weather;
  const r = rngOf(world);
  const today = W.today;
  // Snow that fell through the day lands now; then the day's melt.
  addSnow(world, today.snowfall * 0.4);
  melt(world, today);

  const next = W.tomorrow;
  W.today = next;
  W.tomorrow = rollDay(world, r, Math.min(1, winterFraction(world) + 1 / WINTER_DAYS));
  saveRng(world, r);

  // Grooming and snowmaking run tonight, as far as the night crew stretches:
  // nightly trails get the cats first.
  let snowmaking = 0;
  let gunsRan = 0;
  let groomLeft = world.crew ? world.crew.groom : Infinity;
  let gunsLeft = world.crew ? world.crew.snow : Infinity;
  let ungroomed = 0;
  let unmade = 0;
  const order = [...world.trails.values()].sort((a, b) => b.grooming - a.grooming || a.id - b.id);
  for (const trail of order) {
    const warm = trail.warmed;
    trail.warmed = false;
    let groom = groomedTonight(world, trail);
    if (groom && trail.length > groomLeft) {
      groom = false;
      ungroomed += 1;
    } else if (groom) groomLeft -= trail.length;
    if (groom) {
      trail.surface = 'groomed';
      trail.traffic = 0;
      trail.fresh = 0; // the cats pack the leftover snow down
    } else if (warm && tempAt(world, next.temp, trailSnowY(trail)) < -1) {
      trail.surface = 'icy'; // a thaw, then a hard freeze
    } else if ((trail.traffic || 0) > 70) {
      trail.surface = 'bumps';
    }
    if (trail.snowmaking && trail.snowOn !== false) {
      const cold = tempAt(world, next.temp, trailSnowY(trail)) <= SNOWMAKING_TEMP;
      if (cold && trailDepth(world, trail) < SNOWMAKING_TARGET && gunsLeft <= 0) unmade += 1;
      else if (cold && trailDepth(world, trail) < SNOWMAKING_TARGET) {
        gunsLeft -= 1;
        const cost = snowmakingNightCost(trail.length);
        if (world.payFor(cost, 'snowmaking')) {
          trail.made = (trail.made || 0) + SNOWMAKING_CM;
          snowmaking += cost;
          gunsRan += 1;
          if (trail.surface !== 'groomed') trail.surface = 'packed';
        }
      }
    }
  }
  W.snowmakingNights += gunsRan ? 1 : 0;
  W.lastSnowmaking = { trails: gunsRan, cost: snowmaking };
  W.shortCrew = { ungroomed, unmade };

  // Tomorrow's weather: most of its snow falls overnight.
  W.morningFresh = Math.round(next.snowfall * 0.6);
  addSnow(world, next.snowfall * 0.6);
  morning(world);
}

/** Set up the morning: powder day, trails with too little snow, wind holds. */
export function morning(world) {
  const W = world.weather;
  world.revision += 1; // closures and snow lines change the look
  const mid = naturalDepth(world, world.terrain.maxHeight / 2);
  W.powderDay = W.morningFresh >= POWDER_DAY_CM;
  W.midDepth = Math.round(mid);
  for (const trail of world.trails.values()) {
    trail.snowClosed = trailDepth(world, trail) < CLOSED_CM;
    if (trail.snowClosed) trail.closed = true;
  }
  const storm = WEATHER[W.today.type].wind;
  for (const lift of world.lifts.values()) {
    if (lift.windHold) lift.closed = !!lift.noStaff;
    lift.windHold = false;
    if (storm && !lift.closed && lift.top.y > world.terrain.maxHeight * WIND_HOLD_HEIGHT) {
      lift.windHold = true;
      lift.closed = true;
    }
  }
}

/** Noon: the wind drops and held lifts start turning. */
export function releaseWindHolds(world) {
  let n = 0;
  for (const lift of world.lifts.values()) {
    if (!lift.windHold) continue;
    lift.windHold = false;
    lift.closed = !!lift.noStaff;
    n += 1;
  }
  if (n) world.notify(n === 1 ? 'The wind has dropped: the lift on wind hold is running again.' : `The wind has dropped: ${n} lifts are running again.`, 'good');
}

// ---------------------------------------------------------------- on the trail

/** A skier finished a run: the snow gets tracked out and packed down. */
export function trackRun(trail) {
  trail.traffic = (trail.traffic || 0) + 1;
  trail.fresh = (trail.fresh || 0) * (1 - 0.04 * (4.4 / (trail.width || 4.4)));
  if (trail.surface === 'groomed' && trail.traffic > 25) trail.surface = 'packed';
}

/** What a trail is like to ski right now. */
export function trailSurface(world, trail) {
  if (!world.weather || world.inSummer) return 'packed';
  if (trailDepth(world, trail) < THIN_CM) return 'thin';
  if ((trail.fresh || 0) >= POWDER_CM) return 'powder';
  if (trail.surface === 'icy') return 'icy';
  if (world.weather.today?.temp != null && world.minutes > 12 * 60 && trailTemp(world, trail) > 1) return 'slush';
  return trail.surface || 'packed';
}

/**
 * How a surface feels to a skier: {mood, fall, appeal, thought}. Powder is the best day
 * of the year for good skiers and hard work for beginners; moguls suit experts.
 */
export function surfaceEffect(surface, skier) {
  const skill = skier.guest.skill;
  const pref = skier.guest.preference;
  const s = SURFACES[surface] || SURFACES.packed;
  let { mood, fall } = s;
  let appeal = 1;
  if (surface === 'powder') {
    if (skill >= 3) [mood, fall, appeal] = [4, 0.9, 1.5];
    else if (skill >= 2) [mood, fall, appeal] = [1.5, 1.1, 1.15];
    else [mood, fall, appeal] = [-1.5, 1.4, 0.6];
    if (pref === 'powder') [mood, appeal] = [mood + 2, appeal * 1.4];
  } else if (surface === 'groomed') {
    appeal = 1.15;
    if (pref === 'groomers' || pref === 'cruising') [mood, appeal] = [mood + 1.5, 1.35];
  } else if (surface === 'bumps') {
    if (skill >= 3.5) [mood, appeal] = [1, 1.1];
    else appeal = skill < 2 ? 0.55 : 0.8;
  } else if (surface === 'icy') appeal = 0.6;
  else if (surface === 'thin') appeal = 0.6;
  else if (surface === 'slush') appeal = 0.9;
  return { mood, fall, appeal };
}

// ---------------------------------------------------------------- reading it

/**
 * How much of the mountain looks snowy in winter (0..1, the same scale as the summer
 * snow cover): in a thin year, or late in spring, the bottom goes bare.
 */
export function winterCover(world) {
  if (!world.weather) return 1;
  const H = world.terrain.maxHeight;
  let y = 0;
  while (y < H && naturalDepth(world, y) < CLOSED_CM) y += H / 40;
  if (y <= 0) return 1;
  return Math.max(0, Math.min(1, (1.05 - y / H) / 1.05));
}

/** How grey and snowy the sky is for a kind of weather. */
export const WEATHER_LOOK = {
  sun: { overcast: 0, snow: 0, wind: 0 },
  cloud: { overcast: 0.5, snow: 0, wind: 0 },
  snow: { overcast: 0.7, snow: 0.6, wind: 0.2 },
  storm: { overcast: 1, snow: 1, wind: 1 },
  thaw: { overcast: 0.25, snow: 0, wind: 0 },
};

/** Crowd multiplier from today's weather. */
export function weatherDemand(world) {
  const W = world.weather;
  if (!W?.today) return 1;
  return WEATHER[W.today.type].demand * (W.powderDay ? 1.25 : 1);
}

/** Per-run mood from the weather itself: bluebird days are lovely, storms are cold. */
export function weatherMood(world) {
  const t = world.weather?.today;
  return t ? WEATHER[t.type].mood : 0;
}

/** One line for a forecast, e.g. "Storm, 30 cm of snow". */
export function forecastText(day) {
  if (!day) return '';
  const w = WEATHER[day.type];
  if (day.snowfall) return `${w.name}, ${day.snowfall} cm of snow`;
  return `${w.name}, ${Math.round(day.temp)}°C`;
}

/** How grooming works now, for the trail card. */
export function groomingNote(level) {
  return ['Moguls build up', 'Every other night', 'Every night'][level] ?? GROOMING[level]?.name;
}
