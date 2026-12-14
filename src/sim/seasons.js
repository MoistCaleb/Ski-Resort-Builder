// The calendar: a ski winter of WINTER_DAYS operating days, then a summer of
// building months. Southern Hemisphere resorts run the same year six months later.
// Pure data and small helpers; the World drives the clock.

/** Operating days in a winter. Each one stands for about a week of the real season. */
export const WINTER_DAYS = 20;
/** Building months in a summer (the rest of the year). */
export const SUMMER_MONTHS = 7;
/** A new resort opens its gates in the last PRESEASON_MONTHS months of a summer. */
export const PRESEASON_MONTHS = 3;
/** Real seconds a summer month lasts at 1× speed (scaled by the day-length rule). */
export const MONTH_SECONDS = 12;
/** New lifts built in winter cost this much more: crews, cranes and helicopters in the snow. */
export const WINTER_BUILD_PREMIUM = 1.4;
/** Season pass price, as a multiple of the day ticket, until the player changes it. */
export const PASS_TICKETS = 7;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Month (0-11) the winter opens in. */
function winterStart(hemisphere) {
  return hemisphere === 'south' ? 5 : 11;
}

/** Days into the winter each operating day falls (about 6.8 calendar days apart). */
const DAY_SPAN = 6.8;

function calendarDate(hemisphere, winterDay) {
  // A fixed, non-leap year so the dates never shift.
  const start = new Date(Date.UTC(2001, winterStart(hemisphere), 1));
  return new Date(start.getTime() + (winterDay - 1) * DAY_SPAN * 86400000);
}

/** "Mid-Dec", "Early January"... for an operating day. */
export function winterDateLabel(hemisphere, winterDay, long = false) {
  const d = calendarDate(hemisphere, winterDay);
  const part = d.getUTCDate() <= 10 ? 'Early' : d.getUTCDate() <= 20 ? 'Mid' : 'Late';
  const month = (long ? MONTHS : SHORT)[d.getUTCMonth()];
  return long ? `${part} ${month}` : `${part}-${month}`;
}

/** Month index (0-11) of summer month `i` (0-based). */
export function summerMonthIndex(hemisphere, i) {
  return (winterStart(hemisphere) + 5 + i) % 12;
}

export function summerMonthName(hemisphere, i, short = false) {
  return (short ? SHORT : MONTHS)[summerMonthIndex(hemisphere, i)];
}

/** The month the lifts open, e.g. "December". */
export function openingMonthName(hemisphere) {
  return MONTHS[winterStart(hemisphere)];
}

// Visitors through the winter, relative to a normal day. Holidays bring crowds;
// the first and last days of the season are quiet.
const NORTH_DEMAND = [0.65, 0.8, 0.9, 1, 1.45, 1.4, 0.9, 0.85, 0.9, 1, 1.1, 1.3, 1.05, 1.2, 1.25, 1, 0.95, 0.9, 0.8, 0.65];
const NORTH_HOLIDAYS = { 5: 'Christmas holidays', 6: 'Christmas holidays', 12: 'February break', 14: 'Spring break', 15: 'Spring break' };
const SOUTH_DEMAND = [0.65, 0.8, 0.9, 1, 1.05, 1.4, 1.45, 1.3, 0.95, 0.9, 1, 1.05, 1, 0.95, 1.05, 1.3, 1.25, 0.95, 0.8, 0.65];
const SOUTH_HOLIDAYS = { 6: 'Winter school holidays', 7: 'Winter school holidays', 8: 'Winter school holidays', 16: 'Spring school holidays', 17: 'Spring school holidays' };

/** {mult, holiday} for operating day `winterDay` (1-based). */
export function winterDemand(hemisphere, winterDay) {
  const south = hemisphere === 'south';
  const table = south ? SOUTH_DEMAND : NORTH_DEMAND;
  const i = Math.max(0, Math.min(table.length - 1, winterDay - 1));
  return { mult: table[i], holiday: (south ? SOUTH_HOLIDAYS : NORTH_HOLIDAYS)[winterDay] || null };
}

// Summer visitors (hikers, bikers, sightseers) by summer month: high summer is best.
const SUMMER_DEMAND = [0.5, 1, 1.4, 1.4, 0.9, 0.5, 0.25];

export function summerDemand(i) {
  return SUMMER_DEMAND[Math.max(0, Math.min(SUMMER_DEMAND.length - 1, i))];
}

// How much of the mountain is snowy through the summer months, start of each month.
// 1 = all of it (winter), 0 = bare. Snow melts upward in spring and creeps back down in fall.
const SNOW_COVER = [0.55, 0.28, 0.1, 0.06, 0.12, 0.32, 0.62];

/** Snow cover (0..1) right now, blending smoothly through each month. */
export function snowCover(world) {
  const s = world.season;
  if (!s || s.phase !== 'summer') return 1;
  const t = Math.min(1, s.clock / Math.max(1e-6, world.monthSeconds));
  const a = SNOW_COVER[s.month] ?? 0.1;
  const b = s.month + 1 < SNOW_COVER.length ? SNOW_COVER[s.month + 1] : 1;
  return a + (b - a) * t;
}
