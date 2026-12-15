// What guests pay for everything besides the lift ticket: lunch, rentals, lessons, the
// café, the bar, the rink, a room at the inn and parking. Each has a fair price (what
// guests expect, rising with your reputation). Charge more and fewer guests buy and those
// who do grumble; charge less and more of them buy and leave happier. Pure logic.

import { LODGE_TIERS } from './economy.js';
import { BUILDINGS } from './town.js';

/** Everything with a price, in the order the Prices tab shows them. */
export const PRICE_ITEMS = {
  lunch: { name: 'Lodge lunch', step: 1, max: 80, what: 'a lunch at the lodge' },
  cafe: { name: 'Café lunch', step: 1, max: 80, building: 'cafe', what: 'a lunch at the café' },
  rental: { name: 'Ski rental', step: 5, max: 150, building: 'rental', what: 'a day of rental skis' },
  school: { name: 'Ski lesson', step: 5, max: 300, building: 'school', what: 'a lesson' },
  bar: { name: 'Après', step: 1, max: 80, building: 'bar', what: 'an evening at the bar' },
  rink: { name: 'Skating', step: 1, max: 60, building: 'rink', what: 'a skate' },
  inn: { name: 'Inn room', step: 5, max: 400, building: 'inn', what: 'a night at the inn' },
  parking: { name: 'Parking', step: 1, max: 40, what: 'parking, per car' },
};
export const PRICE_ORDER = Object.keys(PRICE_ITEMS);

/** Parking costs nothing until you charge for it; guests think about $10 a car is fair. */
const PARKING_FAIR = 10;

/** Fair prices scale with reputation: a 2.5-star resort charges list price. */
function repScale(world) {
  return 0.85 + 0.06 * (world.reputation ?? 2.5);
}

/** The price guests start out with (the list price, as at 2.5 stars). */
function listPrice(world, key) {
  if (key === 'lunch') return LODGE_TIERS[world.lodge?.tier || 0].spend;
  if (key === 'parking') return 0;
  return BUILDINGS[PRICE_ITEMS[key].building].spend;
}

export function initPrices(world) {
  world.prices = {};
  for (const key of PRICE_ORDER) world.prices[key] = listPrice(world, key);
}

/** Fill in prices missing from an older save. */
export function loadPrices(world, saved) {
  initPrices(world);
  for (const key of PRICE_ORDER) if (Number.isFinite(saved?.[key])) world.prices[key] = saved[key];
}

/** What guests think is fair for an item today. */
export function fairOf(world, key) {
  const base = key === 'parking' ? PARKING_FAIR : key === 'lunch' ? LODGE_TIERS[world.lodge?.tier || 0].spend : BUILDINGS[PRICE_ITEMS[key].building].spend;
  return Math.max(1, Math.round(base * repScale(world)));
}

export function priceOf(world, key) {
  return world.prices?.[key] ?? listPrice(world, key);
}

/** Change a price by `steps` steps. Returns the new price. */
export function stepPrice(world, key, steps) {
  const item = PRICE_ITEMS[key];
  const next = Math.max(0, Math.min(item.max, priceOf(world, key) + steps * item.step));
  world.prices[key] = next;
  return next;
}

/** Price over fair: 1 is fair, 2 is double. */
function ratio(world, key) {
  return priceOf(world, key) / fairOf(world, key);
}

/**
 * How a price scales the chance a guest buys: about 1.25× when free, 1 at fair, half at
 * 1.55× and almost nobody at double. Free play: prices don't matter.
 */
export function buyFactor(world, key) {
  if (!world.rules?.money) return 1;
  const r = ratio(world, key);
  return r <= 1 ? 1 + 0.25 * (1 - r) : Math.max(0.03, 1 - 0.9 * (r - 1));
}

/** Chance (0..1) a guest who would buy at fair price buys at today's price. */
export function buyChance(world, key, base) {
  return Math.min(1, base * buyFactor(world, key));
}

/** Mood change from paying: up to +5 for a bargain, down to −10 for a rip-off. */
export function priceMood(world, key) {
  if (!world.rules?.money) return 0;
  return Math.max(-10, Math.min(5, (1 - ratio(world, key)) * 12));
}

/** How parking fees scale the number of guests who drive up: free is a small draw. */
export function parkingDemand(world) {
  if (!world.rules?.money) return 1;
  const r = ratio(world, 'parking');
  return r <= 1 ? 1.03 - 0.05 * r : Math.max(0.5, 0.98 - 0.3 * (r - 1));
}

/** A word for how guests see a price. */
export function priceWord(world, key) {
  const r = ratio(world, key);
  return r <= 0 ? 'Free' : r < 0.8 ? 'A bargain' : r <= 1.15 ? 'Fair' : r <= 1.4 ? 'Pricey' : 'Rip-off';
}

/** A thought for a guest who paid (or didn't), or null. */
export function priceThought(world, key, bought = true) {
  const r = ratio(world, key);
  const what = PRICE_ITEMS[key].what;
  const p = `$${priceOf(world, key)}`;
  if (!bought) return `${p} for ${what}? No thanks.`;
  if (r > 1.35) return `${p} for ${what}. Ouch.`;
  if (r < 0.75 && r > 0) return `Only ${p} for ${what}!`;
  return null;
}

/** A lodge upgrade raises the lunch price in step with what the new lodge serves. */
export function lodgeUpgraded(world, fromTier, toTier) {
  if (!world.prices) return;
  const a = LODGE_TIERS[fromTier].spend;
  const b = LODGE_TIERS[toTier].spend;
  world.prices.lunch = Math.min(PRICE_ITEMS.lunch.max, Math.round((world.prices.lunch * b) / a));
}
