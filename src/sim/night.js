// Night skiing. Once you've researched lighting, lifts and trails can have lights put
// in. Switch night skiing on and, on winter days, the lit lifts and trails keep running
// after the day lifts close at 4 PM, until NIGHT_CLOSE. Evening guests come for a
// cheaper night ticket, some day guests stay on, and every lit lift and trail draws
// power for the evening. Pure logic on a World.

import { LIFTS_CLOSE } from './clock.js';
import { fairPrice, priceDemand } from './economy.js';
import { syncTrailClosed } from './patrol.js';

/** The lit lifts stop at 8:30 PM. */
export const NIGHT_CLOSE = 20 * 60 + 30;
/** The evening winds down 45 minutes after that. */
export const NIGHT_END = NIGHT_CLOSE + 45;
/** A fair night ticket, as a share of a fair day ticket. */
export const NIGHT_FAIR = 0.55;
export const DEFAULT_NIGHT_PRICE = 25;
/** Share of day guests who stay on for the lights (if they've the energy). */
export const STAY_ON = 0.3;

export function lightsCost(kind, length) {
  return kind === 'lift' ? Math.round((2500 + 18 * length) / 100) * 100 : Math.round((1500 + 20 * length) / 100) * 100;
}

/** Power for one evening, per lit lift or trail. */
export function lightsNightCost(kind, length) {
  return Math.round(kind === 'lift' ? 60 + 0.5 * length : 30 + 0.6 * length);
}

export function initNight(world) {
  world.night = { on: false, price: DEFAULT_NIGHT_PRICE };
  world.nightToday = false;
}

export function litLifts(world) {
  return [...world.lifts.values()].filter((l) => l.lights);
}

export function litTrails(world) {
  return [...world.trails.values()].filter((t) => t.lights);
}

/** Can night skiing run at all? A lit lift with at least one lit trail to ski. */
export function nightReady(world) {
  return litLifts(world).length > 0 && litTrails(world).length > 0;
}

/** Decide in the morning whether tonight has a night session. */
export function nightMorning(world) {
  if (!world.night) initNight(world);
  world.nightToday = !!world.night.on && !world.inSummer && nightReady(world);
  world.nightClose = NIGHT_CLOSE;
  for (const t of world.trails.values()) t.dark = false;
  for (const l of world.lifts.values()) l.dark = false;
}

/** Is this lift turning right now? */
export function liftRunning(world, lift) {
  if (lift.closed) return false;
  if (world.minutes < 9 * 60) return false;
  if (world.minutes < LIFTS_CLOSE) return true;
  return world.nightToday && !!lift.lights && world.minutes < NIGHT_CLOSE;
}

/** When the lifts stop for this guest: night guests and those staying on ski until NIGHT_CLOSE. */
export function closingFor(world, skier) {
  return world.nightToday && skier.night ? NIGHT_CLOSE : LIFTS_CLOSE;
}

/** 4 PM on a night-skiing day: the unlit trails and lifts go dark. */
export function duskSwitch(world) {
  for (const t of world.trails.values()) {
    if (!t.lights) t.dark = true;
    syncTrailClosed(t);
  }
  for (const l of world.lifts.values()) if (!l.lights) l.dark = true;
  world.revision += 1;
}

/** How many evening guests a night session draws, before the day's own randomness. */
export function nightDemand(world, dayCount) {
  const lit = litTrails(world).length;
  const coverage = Math.min(1, lit / 3);
  const fair = fairPrice(world.reputation) * NIGHT_FAIR;
  const price = world.rules.money ? priceDemand((world.night.price / fair) * fairPrice(world.reputation), world.reputation) : 1;
  return Math.round(Math.max(8, dayCount) * 0.4 * coverage * price);
}

/** The night ticket compared with what guests think is fair: for the mood on arrival. */
export function nightDeal(world) {
  const fair = fairPrice(world.reputation) * NIGHT_FAIR;
  return (fair - world.night.price) / fair;
}

/** The evening's power bill (only on nights with a session). */
export function nightPowerCost(world) {
  if (!world.nightToday) return 0;
  let n = 0;
  for (const l of litLifts(world)) n += lightsNightCost('lift', l.length);
  for (const t of litTrails(world)) n += lightsNightCost('trail', t.length);
  return n;
}
