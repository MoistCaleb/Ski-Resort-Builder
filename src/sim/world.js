// The whole simulation: terrain, lifts, trails, skiers, and the day clock.
// No rendering code here. The view reads this state each frame.

import { Terrain } from './terrain.js';
import { Rng, hashString } from './rng.js';
import {
  LIFT_TYPES,
  SNAP,
  TRAIL_WIDTH,
  buildPath,
  cablePoint,
  closestOnPath,
  difficultyForSlope,
  localSlopes,
  planLift,
  rateTrail,
  resample,
  smooth,
} from './network.js';
import { makeGuest, skillLevelIndex } from './guests.js';
import { chooseExit, updateSkier, placeAtBase, wrapUpVisit } from './skier.js';
import {
  LIFT_ECON,
  MAX_STOPS,
  REMOVE_REFUND,
  extensionCost,
  fairPrice,
  liftBuildCost,
  money,
  priceDemand,
  reputationDemand,
  trailBuildCost,
  TREE_CLEAR_COST,
} from './economy.js';
import { checkMilestones, closeBooks, closeMonth, earn, initEconomy, lockReason, sellPasses, spend, startNewDay } from './business.js';
import {
  MONTH_SECONDS,
  PRESEASON_MONTHS,
  SUMMER_MONTHS,
  WINTER_BUILD_PREMIUM,
  WINTER_DAYS,
  summerMonthName,
  winterDemand,
} from './seasons.js';
import { cleanName, normalizeRules } from './rules.js';
import { assignStaff, initStaff, staffDayEnd } from './staff.js';
import { BUILDINGS, checkSpot, doorOf, moveFee, distToPolyline, openBuildings, roadPoints, treeUnderBuilding } from './town.js';
import { checkRoad, defaultOffice, officeRect, planOffice, planParking, planRoadLeg, suggestedRoad } from './site.js';
import { planPath, refreshPaths } from './paths.js';
import { initPatrol, patrolMorning, syncPatrol, updatePatrol } from './patrol.js';
import { buyFactor, initPrices, parkingDemand, priceMood, priceOf, priceWord } from './prices.js';
import { NIGHT_CLOSE, NIGHT_END, STAY_ON, closingFor, duskSwitch, initNight, liftRunning, nightDeal, nightDemand, nightMorning } from './night.js';
import { BUS_LINES, BUS_ORDER, GUESTS_PER_CAR, busArrivals, busDemand, busRiders, busRunning, inRect, lotRect, parkingCapacity } from './transport.js';
import {
  CLOSED_CM,
  WIND_HOLD_UNTIL,
  initWeather,
  morning as snowMorning,
  prepareWinter,
  releaseWindHolds,
  trailDepth,
  weatherDemand,
  weatherOvernight,
} from './weather.js';

import { DAY_END, DAY_START, LIFTS_CLOSE, LIFTS_OPEN, MINUTES_PER_SECOND } from './clock.js';

export { DAY_END, DAY_START, LIFTS_CLOSE, LIFTS_OPEN, MINUTES_PER_SECOND };

/** Guests remembered between days (renamed guests are always kept). */
export const MAX_GUESTS = 2500;

export class World {
  /**
   * @param {number|string} seed map number (text is hashed)
   * @param {object} [options] {mapType, rules, resortName, start}
   *   start: 'winter' (default) opens on a ski day; 'preseason' starts in the last months
   *   of summer so there is time to build before opening day (only with seasons on).
   */
  constructor(seed = Date.now() % 1e9, options = {}) {
    this.seedText = String(seed);
    this.seed = typeof seed === 'string' && !/^\d+$/.test(seed) ? hashString(seed) : Number(seed) >>> 0;
    this.rules = normalizeRules(options.rules);
    this.mapType = options.mapType || 'classic';
    this.resortName = cleanName(options.resortName) || 'Your resort';
    this.minutesPerSecond = MINUTES_PER_SECOND / this.rules.dayLength;
    this.monthSeconds = MONTH_SECONDS * this.rules.dayLength;
    this.hemisphere = options.hemisphere === 'south' ? 'south' : 'north';
    // phase: 'winter' (ski days) or 'summer' (building months).
    // day: operating day of this winter; month: summer month (0-based); clock: seconds into it.
    // started: the first winter has begun; completed: winters finished.
    this.season = { phase: 'winter', year: 1, day: 1, month: 0, clock: 0, started: true, completed: 0, passesSold: 0 };
    this.terrain = new Terrain({ seed: this.seed, type: this.mapType });
    this.terrain.base.office = defaultOffice(this.terrain);
    // A new game from the title screen starts by placing the ticket office, then the lot.
    this.setup = options.setup ? { step: 'office' } : null;
    this.rng = new Rng(this.seed ^ 0x5bd1e995);
    this.nextId = 1;
    this.lifts = new Map();
    this.trails = new Map();
    this.skiers = new Map();
    this.guests = new Map();
    this.town = new Map(); // town buildings by id
    this.paths = new Map(); // walking paths by id
    this.pathRoutes = new Map();
    this.parking = { tier: 0, pending: null, name: '' };
    this.buses = {}; // bus lines bought: id -> {on}
    this.day = 1;
    this.minutes = DAY_START;
    this.speed = 1;
    this.phase = 'running'; // 'running' | 'summary'
    this.revision = 0; // bumps whenever lifts/trails change, so views can rebuild
    this.events = []; // short messages for the UI
    initEconomy(this);
    initPatrol(this);
    initNight(this);
    initPrices(this);
    initStaff(this);
    initWeather(this);
    this._resetSeasonStats();
    this._clearTrees();
    this._recomputeNetwork();
    assignStaff(this);
    this._startDay();
    if (options.start === 'preseason' && this.rules.seasons) {
      this.season.started = false;
      this._enterSummer(SUMMER_MONTHS - PRESEASON_MONTHS);
    }
  }

  // ---------------------------------------------------------------- seasons

  get seasonsOn() {
    return this.rules.seasons !== false;
  }

  get inSummer() {
    return this.season.phase === 'summer';
  }

  /** Name of the current summer month, e.g. "July". */
  get monthName() {
    return summerMonthName(this.hemisphere, this.season.month);
  }

  /** Summer months left before opening day, counting this one. */
  get monthsToOpening() {
    return SUMMER_MONTHS - this.season.month;
  }

  /** Today's crowd multiplier and holiday name (winter only, with seasons on). */
  get todayDemand() {
    if (!this.seasonsOn) return { mult: 1, holiday: null };
    return winterDemand(this.hemisphere, this.season.day);
  }

  _resetSeasonStats() {
    this.seasonStats = {
      days: 0,
      visitors: 0,
      bestDay: 0,
      tickets: 0,
      food: 0,
      passes: 0,
      passesSold: 0,
      costs: 0,
      injuries: 0,
      levelUps: 0,
      moodSum: 0,
      moodCount: 0,
      reputationStart: this.reputation,
    };
  }

  /** Close the lifts and send everyone home for the summer. */
  _enterSummer(month = 0) {
    this.skiers.clear();
    this.arrivals = [];
    for (const lift of this.lifts.values()) this._resetLiftRuntime(lift);
    // Anything still being upgraded at the end of winter is finished over the spring.
    startNewDay(this);
    this.season.phase = 'summer';
    this.season.month = month;
    this.season.clock = 0;
    this.minutes = 13 * 60;
    this.phase = 'running';
    this._recomputeNetwork();
  }

  _stepSummer(dt) {
    this.season.clock += dt;
    if (this.season.clock >= this.monthSeconds) this._endMonth();
  }

  /** A summer month is over: books, finished projects, then the next month or opening day. */
  _endMonth({ quiet = false } = {}) {
    const s = this.season;
    const name = this.monthName;
    const report = closeMonth(this, s.month);
    this.monthReports = [...(this.monthReports || []).slice(-(SUMMER_MONTHS - 1)), { month: s.month, name, ...report }];
    if (report.finishedResearch) this.notify(`Research done: ${report.finishedResearch.name}.`, 'good');
    if (!quiet && this.rules.money) {
      const parts = [];
      if (report.income) parts.push(`+${money(report.income)} from ${report.visitors} summer visitors`);
      if (report.costs) parts.push(`−${money(report.costs)} upkeep`);
      if (parts.length) this.notify(`${name}: ${parts.join(', ')}.`, 'month');
    }
    this._checkMilestones();
    if (report.gameOver || report.loanEvent) {
      // Stop the clock and show what happened.
      this.phase = 'summary';
      this.lastSummary = { type: 'month', day: this.day, monthName: name, finance: { ...report, milestones: [] } };
      s.clock = 0;
      if (report.gameOver) return;
      s.month += 1;
      if (s.month >= SUMMER_MONTHS) this._preseason();
      return;
    }
    s.month += 1;
    s.clock = 0;
    if (s.month >= SUMMER_MONTHS) this._preseason();
  }

  /** The end of summer: sell season passes, then wait for the player to open the lifts. */
  _preseason() {
    const s = this.season;
    s.month = SUMMER_MONTHS - 1;
    s.clock = this.monthSeconds;
    const nextYear = s.started ? s.year + 1 : s.year;
    s.year = nextYear;
    const passes = sellPasses(this, this.rng);
    prepareWinter(this);
    s.passesSold = passes.sold;
    this._resetSeasonStats();
    this.seasonStats.passes = passes.revenue;
    this.seasonStats.passesSold = passes.sold;
    this._checkMilestones();
    const loan = this.lastSummary?.type === 'month' ? this.lastSummary.finance.loanEvent : null;
    this.phase = 'summary';
    this.lastSummary = { type: 'preseason', day: this.day, year: s.year, passes, loanEvent: loan, cash: this.cash };
  }

  /** Skip the rest of the summer: every month's books are still kept. */
  skipSummer() {
    if (!this.inSummer || this.phase !== 'running') return;
    let income = 0;
    let costs = 0;
    while (this.inSummer && this.phase === 'running') {
      this._endMonth({ quiet: true });
      const r = this.monthReports[this.monthReports.length - 1];
      income += r.income;
      costs += r.costs;
    }
    if (this.rules.money && (income || costs)) {
      this.notify(`Rest of the summer: +${money(income)} from summer visitors, −${money(costs)} upkeep.`, 'month');
    }
  }

  /** Opening day: the first ski day of a new winter. */
  _startWinter() {
    const s = this.season;
    if (s.started) this.day += 1;
    s.started = true;
    s.phase = 'winter';
    s.day = 1;
    s.clock = 0;
    this.skiers.clear();
    startNewDay(this);
    assignStaff(this);
    snowMorning(this);
    nightMorning(this);
    patrolMorning(this);
    for (const lift of this.lifts.values()) this._resetLiftRuntime(lift);
    this._recomputeNetwork();
    this._startDay();
    this._snowNews();
  }

  /** Morning news about the snow: powder days and trails without enough cover. */
  _snowNews() {
    const W = this.weather;
    if (W.powderDay) this.notify(`Powder day! ${W.morningFresh} cm of fresh snow overnight.`, 'good');
    const shut = [...this.trails.values()].filter((t) => t.snowClosed).length;
    if (shut) this.notify(`${shut} trail${shut === 1 ? ' is' : 's are'} closed: not enough snow.`, 'good');
    const held = [...this.lifts.values()].filter((l) => l.windHold).length;
    if (held) this.notify(`High winds: ${held} lift${held === 1 ? ' is' : 's are'} on wind hold until noon.`, 'good');
  }

  /** Pay for something from the running budget (snowmaking). False if you can't afford it. */
  payFor(amount, category) {
    return spend(this, amount, category);
  }

  // ---------------------------------------------------------------- clock

  /** Is the mountain running (day lifts, or the lit ones on a night-skiing evening)? */
  get liftsOpen() {
    return this.minutes >= LIFTS_OPEN && this.minutes < (this.nightToday ? NIGHT_CLOSE : LIFTS_CLOSE);
  }

  /** Is this lift turning and boarding now? */
  liftOpen(lift) {
    return liftRunning(this, lift);
  }

  /** When the evening ends: later on a night-skiing day. */
  get dayEnd() {
    return this.nightToday ? NIGHT_END : DAY_END;
  }

  /** Patrol huts moved: restation the patrol. */
  restation() {
    syncPatrol(this);
  }

  /** Advance the simulation by `realDt` real seconds (scaled by speed). */
  update(realDt) {
    if (this.phase !== 'running' || this.speed === 0) return;
    if (this.inSummer) {
      this._stepSummer(Math.min(realDt, 0.25) * this.speed);
      return;
    }
    let remaining = Math.min(realDt, 0.25) * this.speed;
    while (remaining > 1e-6) {
      const dt = Math.min(0.1, remaining);
      remaining -= dt;
      this._step(dt);
      if (this.phase !== 'running') break;
    }
  }

  _step(dt) {
    const prevMinutes = this.minutes;
    this.minutes += dt * this.minutesPerSecond;
    const dMin = this.minutes - prevMinutes;

    // Arrivals.
    while (this.arrivals.length && this.arrivals[0].time <= this.minutes) {
      const a = this.arrivals.shift();
      this._spawn(a.guestId, a.by, a.line, a.night);
    }

    for (const lift of this.lifts.values()) this._updateLift(lift, dt);
    this._updateCrowding();
    for (const skier of this.skiers.values()) updateSkier(this, skier, dt, dMin);
    updatePatrol(this, dMin, prevMinutes);
    for (const [id, skier] of this.skiers) if (skier.state === 'gone') this._removeSkier(id);

    if (prevMinutes < WIND_HOLD_UNTIL && this.minutes >= WIND_HOLD_UNTIL) releaseWindHolds(this);
    if (prevMinutes < LIFTS_CLOSE && this.minutes >= LIFTS_CLOSE) {
      if (this.nightToday) {
        duskSwitch(this);
        this.notify('The day lifts are closed. The lit lifts and trails stay open for night skiing until 8:30 PM.');
      } else this.notify('Lifts are closed for the day. Skiers are heading home.');
    }
    if (this.nightToday && prevMinutes < NIGHT_CLOSE && this.minutes >= NIGHT_CLOSE) {
      this.notify('Night skiing is over. The last skiers are heading home.');
    }
    const dayEnd = this.dayEnd;
    if (this.minutes >= dayEnd && !this.arrivals.length && this.skiers.size) {
      // Once everyone is off the mountain, guests lingering in town or walking to
      // their cars don't hold up the evening.
      let onHill = false;
      for (const sk of this.skiers.values()) if (sk.state !== 'visiting' && sk.state !== 'leaving') onHill = true;
      if (!onHill) this._sendEveryoneHome();
    }
    if ((this.minutes >= dayEnd && this.skiers.size === 0 && !this.arrivals.length) || this.minutes >= dayEnd + 135) {
      this._endDay();
    }
  }

  /** Skiers per 100 square units of each trail; above CROWDED (skier.js) it feels busy. */
  _updateCrowding() {
    for (const t of this.trails.values()) t.skiing = 0;
    for (const s of this.skiers.values()) {
      if (s.state !== 'skiing' && s.state !== 'fallen') continue;
      const t = this.trails.get(s.trailId);
      if (t) t.skiing += 1;
    }
    for (const t of this.trails.values()) t.crowd = (t.skiing * 100) / Math.max(40, t.length * t.width);
  }

  /** kind: 'info' (log only), 'good' or 'milestone' (worth a toast). */
  notify(text, kind = 'info') {
    this.eventSeq = (this.eventSeq || 0) + 1;
    this.events.push({ seq: this.eventSeq, text, kind, minutes: this.minutes, day: this.day });
    if (this.events.length > 30) this.events.shift();
  }

  // ---------------------------------------------------------------- days

  _startDay() {
    this.minutes = DAY_START;
    this.phase = 'running';
    this.stats = {
      visitors: 0,
      newGuests: 0,
      returning: 0,
      runs: 0,
      falls: 0,
      injuries: 0,
      levelUps: 0,
      moodSum: 0,
      moodCount: 0,
      longestWait: 0,
      hiked: 0,
      noLiftLeft: 0,
      cars: 0,
      byBus: 0,
      parkingFull: 0,
    };
    this.arrivals = this._planArrivals();
  }

  _planArrivals() {
    const rng = this.rng;
    const usable = this.baseLifts().filter((l) => this.liftHasRuns(l)).length;
    const trails = this.trails.size;
    let count = usable === 0 ? 6 : this._baseDemand(usable, trails);
    count = Math.round(count * rng.range(0.85, 1.15));
    // Overnight guests at the inn ski too, on top of the day crowd. They walk over from town.
    const inn = usable ? this.innGuests() : 0;
    this.stats.innGuests = inn;
    const riders = usable ? busRiders(this, count) : 0;
    count += inn;

    // Returning guests first: happier guests are more likely to come back.
    const returning = [];
    for (const g of this.guests.values()) {
      if (g.lastMood === null) continue;
      const p = g.pass ? 0.55 + 0.35 * (g.lastMood / 100) : 0.15 + 0.6 * (g.lastMood / 100);
      if (rng.chance(p)) returning.push(g.id);
      if (returning.length >= count * 0.7) break;
    }
    const list = [...returning];
    while (list.length < count) {
      const g = makeGuest(rng, this.nextId++, this.rules.skillMix);
      this.guests.set(g.id, g);
      list.push(g.id);
    }
    // How each guest gets here: the inn's guests walk, some take the bus, the rest drive.
    const modes = list.map((_, i) => (i < inn ? 'inn' : i < inn + riders ? 'bus' : 'car'));
    for (let i = modes.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [modes[i], modes[j]] = [modes[j], modes[i]];
    }
    // A night session brings evening guests on their own tickets, mostly new faces.
    const night = this.nightToday && usable ? Math.round(nightDemand(this, count) * rng.range(0.85, 1.15)) : 0;
    this.stats.nightPlanned = night;
    const today = new Set(list);
    const evening = [];
    for (const g of this.guests.values()) {
      if (evening.length >= night * 0.4) break;
      if (g.lastMood !== null && !today.has(g.id) && rng.chance(0.08 + 0.2 * (g.lastMood / 100))) evening.push(g.id);
    }
    while (evening.length < night) {
      const g = makeGuest(rng, this.nextId++, this.rules.skillMix);
      this.guests.set(g.id, g);
      evening.push(g.id);
    }
    const seats = Object.fromEntries(busRunning(this).map((id) => [id, BUS_LINES[id].seats]));
    const pickLine = () => {
      let total = 0;
      for (const id in seats) total += seats[id];
      let r = rng.next() * total;
      for (const id in seats) {
        r -= seats[id];
        if (r <= 0 && seats[id] > 0) {
          seats[id] -= 1;
          return id;
        }
      }
      return Object.keys(seats)[0];
    };
    return list
      .map((guestId, i) => {
        const by = modes[i];
        if (by === 'bus') {
          const line = pickLine();
          const trips = busArrivals(BUS_ORDER.indexOf(line));
          const trip = trips[Math.min(trips.length - 1, Math.floor(Math.pow(rng.next(), 1.4) * trips.length))];
          return { guestId, by, line, time: trip + rng.range(0.3, 3) };
        }
        // Arrival times between 8:15 and 12:00, weighted toward the morning.
        const span = by === 'inn' ? 120 : 225;
        return { guestId, by, time: 8 * 60 + 15 + Math.pow(rng.next(), 1.6) * span };
      })
      .concat(evening.map((guestId) => ({ guestId, by: 'car', night: true, time: 15 * 60 + 45 + Math.pow(rng.next(), 1.3) * 150 })))
      .sort((a, b) => a.time - b.time);
  }

  /** How many guests the resort draws: size of the mountain × reputation × ticket price. */
  _baseDemand(usable, trails) {
    const size = Math.min(260, 18 + 26 * usable + 5 * trails);
    const price = this.rules.money ? priceDemand(this.ticketPrice, this.reputation) : 1;
    const bus = 1 + busDemand(this);
    const parking = parkingDemand(this);
    const season = this.todayDemand.mult * weatherDemand(this) * (openBuildings(this, 'rink').length ? 1 + BUILDINGS.rink.demand : 1) * bus;
    return Math.round(Math.min(480 * bus, size * this.rules.guests * reputationDemand(this.reputation) * price * parking * season));
  }

  /** End-of-evening sweep: finish town visits and count everyone's day. */
  _sendEveryoneHome() {
    for (const [id, sk] of this.skiers) {
      if (sk.state === 'visiting') wrapUpVisit(this, sk);
      this._removeSkier(id);
    }
  }

  _endDay() {
    this.phase = 'summary';
    const s = this.stats;
    // Overnight guests at the inn pay for their rooms.
    if (s.innGuests) earn(this, s.innGuests * priceOf(this, 'inn'), 'lodging');
    const staff = staffDayEnd(this);
    const finance = closeBooks(this);
    const ss = this.seasonStats;
    ss.days += 1;
    ss.visitors += s.visitors;
    ss.bestDay = Math.max(ss.bestDay, s.visitors);
    ss.tickets += finance.ledger.tickets;
    ss.food += finance.ledger.food;
    ss.costs += finance.ledger.upkeep + finance.ledger.grooming + (finance.ledger.snowmaking || 0) + (finance.ledger.wages || 0);
    ss.town = (ss.town || 0) + (finance.ledger.town || 0) + (finance.ledger.lessons || 0) + (finance.ledger.lodging || 0);
    ss.injuries += s.injuries;
    ss.levelUps += s.levelUps;
    ss.moodSum += s.moodSum;
    ss.moodCount += s.moodCount;

    const seasonEnd = this.seasonsOn && this.season.day >= WINTER_DAYS && !this.gameOver;
    if (seasonEnd) {
      this.season.completed += 1;
      if (this.weather.year === 'thin') this.weather.thinWinters = (this.weather.thinWinters || 0) + 1;
      const more = checkMilestones(this);
      finance.milestones.push(...more);
    }
    for (const m of finance.milestones) this.notify(`Milestone reached: ${m.name}!`, 'milestone');
    this.lastSummary = {
      type: 'day',
      day: this.day,
      seasonDay: this.season.day,
      ...s,
      avgMood: s.moodCount ? Math.round(s.moodSum / s.moodCount) : null,
      finance,
      seasonEnd,
      season: seasonEnd ? { ...ss, year: this.season.year, reputation: this.reputation } : null,
      tomorrow: this.seasonsOn && !seasonEnd ? winterDemand(this.hemisphere, this.season.day + 1) : null,
      staff: { quit: staff.quit.map((p) => ({ name: p.name, role: p.role })), unhoused: staff.unhoused.length },
      weather: {
        today: this.weather.today,
        forecast: seasonEnd ? null : this.weather.tomorrow,
        year: this.weather.year,
        midDepth: this.weather.midDepth,
        powderDay: this.weather.powderDay,
        snowmaking: this.weather.lastSnowmaking || null,
      },
    };
  }

  /** Called by the UI after the day summary. */
  nextDay() {
    if (this.gameOver) return;
    const last = this.lastSummary;
    if (last?.type === 'month') {
      // A summer month that stopped the clock (a rescue loan): carry on with the summer.
      if (this.inSummer) this.phase = 'running';
      return;
    }
    if (last?.type === 'preseason') return this._startWinter();
    if (last?.seasonEnd) {
      // Summer starts paused (unless that rule is off), like a new resort.
      if (this.rules.pauseSummer !== false) this.speed = 0;
      return this._enterSummer(0);
    }
    this.season.day += 1;
    this.day += 1;
    this.skiers.clear();
    this._forgetOldGuests();
    startNewDay(this);
    assignStaff(this);
    weatherOvernight(this);
    nightMorning(this);
    patrolMorning(this);
    for (const lift of this.lifts.values()) this._resetLiftRuntime(lift);
    this._recomputeNetwork();
    this._startDay();
    this._snowNews();
  }

  // ---------------------------------------------------------------- skiers

  _spawn(guestId, by = 'car', line = null, night = false) {
    const guest = this.guests.get(guestId);
    if (!guest) return;
    const rng = this.rng;
    if (by === 'car') {
      // A full lot turns drivers around. Regulars remember it.
      if (this.stats.cars >= parkingCapacity(this)) {
        if (!this.stats.parkingFull) this.notify('The parking lot is full. Late arrivals are turning around.', 'good');
        this.stats.parkingFull += 1;
        if (!guest.visits && !guest.named) this.guests.delete(guest.id);
        else if (guest.lastMood != null) guest.lastMood = Math.max(0, guest.lastMood - 8);
        return;
      }
      this.stats.cars += 1;
      // Each car pays the parking fee once: a new car pulls in every few guests.
      const fee = priceOf(this, 'parking');
      if (fee && Math.ceil(this.stats.cars / GUESTS_PER_CAR) > Math.ceil((this.stats.cars - 1) / GUESTS_PER_CAR)) earn(this, fee, 'parking');
    } else if (by === 'bus') {
      this.stats.byBus += 1;
    }
    const skier = {
      id: guest.id,
      guest,
      state: 'arriving',
      skillAtArrival: guest.skill,
      mood: guest.lastMood === null ? rng.range(62, 78) : 55 + (guest.lastMood - 50) * 0.3,
      energy: rng.range(75, 100),
      lane: rng.range(-1, 1),
      carvePhase: rng.range(0, Math.PI * 2),
      runs: 0,
      falls: 0,
      hadLunch: false,
      waitMinutes: 0,
      thoughts: [],
      x: 0,
      y: 0,
      z: 0,
      heading: 0,
      pose: 'walk',
      speed: 0,
    };
    if (night) {
      // An evening guest: a night ticket (pass holders ski nights free), dinner already eaten.
      skier.night = true;
      skier.hadLunch = true;
      skier.energy = rng.range(85, 100);
      this.stats.nightVisitors = (this.stats.nightVisitors || 0) + 1;
      if (guest.pass) skier.paid = 0;
      else {
        earn(this, this.night.price, 'tickets');
        skier.paid = this.night.price;
        const deal = this.rules.money ? nightDeal(this) : 0;
        skier.mood += Math.max(-15, Math.min(8, deal * 25));
        skier.thoughts.push(deal > 0.2 ? 'Cheap night ticket. Skiing under the lights!' : 'Night skiing under the lights.');
      }
    } else if (guest.pass) {
      // Season pass holders already paid; they just love being here.
      skier.paid = 0;
      skier.mood += 3;
      this.stats.passVisits = (this.stats.passVisits || 0) + 1;
    } else {
      // Everyone else buys a lift ticket. A good deal cheers them up; a steep price stings.
      earn(this, this.ticketPrice, 'tickets');
      const fair = fairPrice(this.reputation);
      const deal = this.rules.money ? (fair - this.ticketPrice) / fair : 0;
      skier.mood += Math.max(-15, Math.min(8, deal * 25));
      skier.paid = this.ticketPrice;
      if (deal < -0.25) skier.thoughts.push(`${money(this.ticketPrice)} for a lift ticket? Pricey.`);
      else if (deal > 0.2) skier.thoughts.push('What a bargain of a lift ticket!');
    }
    // Drivers notice what parking costs.
    if (by === 'car') {
      skier.mood += priceMood(this, 'parking') * 0.5;
      if (priceOf(this, 'parking') && priceWord(this, 'parking') === 'Rip-off') skier.thoughts.push(`${money(priceOf(this, 'parking'))} to park? Really?`);
    }
    // Some day guests stay on for the lights.
    if (!night && this.nightToday && rng.chance(STAY_ON)) skier.night = true;
    skier.arrivedBy = by;
    if (line) skier.busLine = line;
    guest.visits += 1;
    guest.lastDay = this.day;
    if (guest.visits === 1) this.stats.newGuests += 1;
    else this.stats.returning += 1;
    this.stats.visitors += 1;
    placeAtBase(this, skier);
    this.skiers.set(skier.id, skier);
  }

  /** Keep the guest book from growing forever: forget the guests who haven't come back in longest. */
  _forgetOldGuests(limit = MAX_GUESTS) {
    if (this.guests.size <= limit) return;
    const old = [...this.guests.values()].filter((g) => !g.named).sort((a, b) => (a.lastDay || 0) - (b.lastDay || 0));
    for (const g of old.slice(0, this.guests.size - limit)) this.guests.delete(g.id);
  }

  _removeSkier(id) {
    const skier = this.skiers.get(id);
    if (!skier) return;
    const g = skier.guest;
    g.lastMood = skier.mood;
    g.totalRuns += skier.runs;
    this.stats.moodSum += skier.mood;
    this.stats.moodCount += 1;
    if (skillLevelIndex(g.skill) > skillLevelIndex(skier.skillAtArrival)) this.stats.levelUps += 1;
    this.skiers.delete(id);
  }

  // ---------------------------------------------------------------- lifts

  planLift(a, b) {
    const plan = planLift(this.terrain, a, b);
    if (plan.ok) {
      for (const end of [plan.lift.bottom, plan.lift.top]) {
        if (inRect(lotRect(this.terrain, this.parking.tier, 0.5), end.x, end.z)) return { ok: false, error: 'That’s the parking lot. Put the station beside it.' };
        if (inRect(officeRect(this.terrain.base.office, 1), end.x, end.z)) return { ok: false, error: 'That’s the ticket office. Put the station beside it.' };
      }
      plan.cost = liftBuildCost(plan.lift.length);
      if (this.seasonsOn && !this.inSummer) {
        plan.winterPremium = true;
        plan.cost = Math.round((plan.cost * WINTER_BUILD_PREMIUM) / 100) * 100;
      }
      plan.upkeep = LIFT_ECON[plan.lift.type].upkeep;
    }
    return plan;
  }

  addLift(a, b) {
    const plan = this.planLift(a, b);
    if (!plan.ok) return plan;
    if (!spend(this, plan.cost, 'building')) {
      return { ok: false, code: 'money', error: `You need ${money(plan.cost)} to build this lift.` };
    }
    const id = this.nextId++;
    const lift = { id, name: `Lift ${this._countName(this.lifts)}`, ...plan.lift, stops: [], buildCost: plan.cost, closed: false, pending: null };
    this._resetLiftRuntime(lift);
    this.lifts.set(id, lift);
    this._clearTrees();
    this._recomputeNetwork();
    this._checkMilestones();
    return { ok: true, lift };
  }

  /** Close a lift for the rest of the day: no more boarding, the line walks away. */
  closeLift(lift) {
    lift.closed = true;
    lift.windHold = false;
    this._sendQueuesAway(lift);
  }

  /** Everyone waiting at any station of this lift gives up. */
  _sendQueuesAway(lift) {
    for (const q of [lift.queue, ...(lift.stops || []).map((st) => st.queue)]) {
      for (const sid of q) {
        const skier = this.skiers.get(sid);
        if (skier) skier.liftClosed = true;
      }
      q.length = 0;
    }
  }

  // ---------------------------------------------------------------- site setup

  planOffice(p) {
    return planOffice(this, p);
  }

  /** Put the ticket office down (setup step one). */
  placeOffice(p) {
    const plan = planOffice(this, p);
    if (!plan.ok) return plan;
    this.terrain.base.office = { x: plan.x, z: plan.z, y: plan.y };
    if (this.setup) this.setup.step = 'parking';
    this.revision += 1;
    return plan;
  }

  planParking(p) {
    return planParking(this, p);
  }

  /** Put the parking lot down (setup step two); the road out comes next. */
  placeParking(p) {
    const plan = planParking(this, p);
    if (!plan.ok) return plan;
    this.terrain.base.parking = { x: plan.x, z: plan.z, y: plan.y };
    this.terrain.base.road = null;
    this._roadChanged();
    if (this.setup) this.setup.step = 'road';
    else refreshPaths(this);
    this.revision += 1;
    return plan;
  }

  /** The next stretch of the access road, after the waypoints `pts` laid so far. */
  planRoad(pts, p) {
    return planRoadLeg(this, pts, p);
  }

  /**
   * Lay the access road (setup step three): waypoints from the lot's gate out to the
   * map edge, or null for the road the game suggests. That finishes the base.
   */
  placeRoad(pts) {
    const check = pts ? checkRoad(this, pts) : suggestedRoad(this);
    if (!check.ok) return check;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    this.terrain.base.road = pts ? pts.map((p) => ({ x: r3(p.x), z: r3(p.z) })) : null;
    this.setup = null;
    this._roadChanged();
    refreshPaths(this);
    this.revision += 1;
    return { ok: true, road: check.road };
  }

  _roadChanged() {
    this.terrain._busRoad = null;
    this._road = null;
    this._restoreTrees();
  }

  // ---------------------------------------------------------------- paths

  planPath(a, b) {
    return planPath(this, a, b);
  }

  addPath(a, b) {
    const plan = planPath(this, a, b);
    if (!plan.ok) return plan;
    if (!spend(this, plan.cost, 'building')) return { ok: false, code: 'money', error: `You need ${money(plan.cost)} for this.` };
    const id = this.nextId++;
    const path = { id, a: { x: plan.a.x, z: plan.a.z }, b: { x: plan.b.x, z: plan.b.z }, length: plan.length, buildCost: plan.cost };
    this.paths.set(id, path);
    this.refreshPaths();
    return { ok: true, path };
  }

  removePath(id) {
    const path = this.paths.get(id);
    if (!path) return;
    earn(this, Math.round((path.buildCost || 0) * REMOVE_REFUND), 'refunds');
    this.paths.delete(id);
    this.refreshPaths();
  }

  /** Recheck which buildings a path links up, and restaff (beds and shops may change). */
  refreshPaths() {
    refreshPaths(this);
    assignStaff(this, { midday: true });
    this.revision += 1;
  }

  // ---------------------------------------------------------------- town

  /** Plan a town building at a tapped point: {ok, error?, x, z, cost, trees, locked?}. */
  planBuilding(type, p) {
    const spec = BUILDINGS[type];
    if (!spec) return { ok: false, error: 'Unknown building.' };
    const locked = lockReason(spec, this);
    if (locked) return { ok: false, code: 'locked', error: locked };
    const spot = checkSpot(this, type, p.x, p.z);
    if (!spot.ok) return spot;
    let cost = spec.cost + spot.trees * TREE_CLEAR_COST;
    const winterPremium = this.seasonsOn && !this.inSummer;
    if (winterPremium) cost = Math.round((cost * WINTER_BUILD_PREMIUM) / 100) * 100;
    return { ...spot, type, cost, winterPremium };
  }

  addBuilding(type, p) {
    const plan = this.planBuilding(type, p);
    if (!plan.ok) return plan;
    if (!spend(this, plan.cost, 'building')) return { ok: false, code: 'money', error: `You need ${money(plan.cost)} for this.` };
    const spec = BUILDINGS[type];
    const same = [...this.town.values()].filter((b) => b.type === type).length;
    const id = this.nextId++;
    const b = { id, type, name: same ? `${spec.name} ${same + 1}` : spec.name, x: plan.x, z: plan.z, y: plan.y, buildCost: plan.cost, staffed: true };
    this.town.set(id, b);
    this._road = null;
    this._clearTrees();
    refreshPaths(this);
    assignStaff(this, { midday: true });
    this.revision += 1;
    this._checkMilestones();
    return { ok: true, building: b };
  }

  removeBuilding(id) {
    const b = this.town.get(id);
    if (!b) return;
    earn(this, Math.round((b.buildCost || 0) * REMOVE_REFUND), 'refunds');
    this.town.delete(id);
    for (const s of this.skiers.values()) {
      if (s.state === 'visiting' && s.visit?.id === id) {
        s.state = 'base';
        s.pose = 'walk';
      }
    }
    this._restoreTrees();
    refreshPaths(this);
    assignStaff(this, { midday: true });
    this.revision += 1;
  }

  /** Plan moving a building to point p: {ok, error?, x, z, cost, trees}. */
  planMove(id, p) {
    const b = this.town.get(id);
    if (!b) return { ok: false, error: 'No building.' };
    const spot = checkSpot(this, b.type, p.x, p.z, id);
    if (!spot.ok) return spot;
    if (Math.hypot(spot.x - b.x, spot.z - b.z) < 0.5) return { ...spot, ok: false, same: true, error: 'It’s already here.' };
    return { ...spot, cost: moveFee(this, b) + spot.trees * TREE_CLEAR_COST };
  }

  /** Pick a building up and set it down at p. Guests inside head back to the base. */
  moveBuilding(id, p) {
    const plan = this.planMove(id, p);
    if (!plan.ok) return plan;
    if (!spend(this, plan.cost, 'building')) return { ok: false, code: 'money', error: `You need ${money(plan.cost)} to move it.` };
    const b = this.town.get(id);
    for (const s of this.skiers.values()) {
      if (s.state === 'visiting' && s.visit?.id === id) {
        if (s.visit.phase === 'inside') {
          // Out the old door before the building goes.
          const door = doorOf(b);
          s.x = door.x;
          s.z = door.z;
        }
        s.state = 'base';
        s.pose = 'walk';
        s.visit = null;
        s.route = null;
        s.target = null;
      }
    }
    Object.assign(b, { x: plan.x, z: plan.z, y: plan.y });
    this._road = null;
    this._restoreTrees();
    this._clearTrees();
    refreshPaths(this);
    assignStaff(this, { midday: true });
    this.revision += 1;
    return { ok: true, building: b, cost: plan.cost };
  }

  /** Overnight guests at the inn tonight: more when the resort is popular and busy. */
  innGuests() {
    let rooms = 0;
    for (const b of openBuildings(this, 'inn')) rooms += BUILDINGS.inn.rooms;
    if (!rooms) return 0;
    const occ = Math.min(1, (0.35 + 0.1 * this.reputation) * this.todayDemand.mult * buyFactor(this, 'inn'));
    return Math.round(rooms * occ);
  }

  // ---------------------------------------------------------------- lift stops

  /** Ground point at distance d along a lift line from its bottom station. */
  _linePoint(lift, d) {
    const x = lift.bottom.x + lift.dirX * d;
    const z = lift.bottom.z + lift.dirZ * d;
    return { x, z, y: this.terrain.heightAt(x, z) };
  }

  /**
   * Plan another stop on a lift: tap a point beyond its top (or below its bottom) along the
   * lift line. The old end station becomes a mid-station. Returns {ok, error?, cost, ...}.
   */
  planExtension(liftId, p) {
    const lift = this.lifts.get(liftId);
    if (!lift) return { ok: false, error: 'That lift is gone.' };
    const stops = lift.stops || [];
    if (stops.length >= MAX_STOPS) return { ok: false, code: 'max', error: `${lift.name} already has ${MAX_STOPS} mid-stations.` };
    const t = (p.x - lift.bottom.x) * lift.dirX + (p.z - lift.bottom.z) * lift.dirZ;
    let up;
    if (t > lift.length + 6) up = true;
    else if (t < -6) up = false;
    else return { ok: false, code: 'near', error: 'Tap further up or down the lift line for the new station.' };
    const end = { x: lift.bottom.x + lift.dirX * t, z: lift.bottom.z + lift.dirZ * t };
    if (!this.terrain.inBounds(end.x, end.z, 2)) return { ok: false, code: 'bounds', error: 'The new station must be inside the map.' };
    end.y = this.terrain.heightAt(end.x, end.z);
    if (up && end.y < lift.top.y + 3) return { ok: false, code: 'height', error: 'The new top station needs to be higher than the old one.', end };
    if (!up && end.y > lift.bottom.y - 1) return { ok: false, code: 'height', error: 'The new bottom station needs to be lower than the old one.', end };
    const shift = up ? 0 : -t;
    const oldEnd = up ? lift.length : shift;
    const stationDs = [...stops.map((st) => st.d + shift), oldEnd].sort((a, b) => a - b);
    const plan = planLift(this.terrain, up ? lift.bottom : end, up ? end : lift.top, lift.type, stationDs);
    if (!plan.ok) return { ...plan, end };
    const added = up ? t - lift.length : -t;
    let cost = extensionCost(added, lift.type);
    const winterPremium = this.seasonsOn && !this.inSummer;
    if (winterPremium) cost = Math.round((cost * WINTER_BUILD_PREMIUM) / 100) * 100;
    return { ok: true, liftId, up, end, added, stationDs, geometry: plan.lift, cost, winterPremium, upkeep: Math.round(LIFT_ECON[lift.type].upkeep * 0.3) };
  }

  /** Build the planned extra stop. In winter the lift closes for the rest of the day. */
  extendLift(liftId, p) {
    const ext = this.planExtension(liftId, p);
    if (!ext.ok) return ext;
    if (!spend(this, ext.cost, 'building')) {
      return { ok: false, code: 'money', error: `You need ${money(ext.cost)} for this.` };
    }
    const lift = this.lifts.get(liftId);
    const n = lift.stops.length;
    const winter = !this.inSummer;
    if (winter) this.closeLift(lift);
    // Anyone riding gets off at their station now; the cable is being re-strung.
    for (const chair of lift.chairs) {
      for (const sid of chair) {
        const sk = this.skiers.get(sid);
        if (!sk) continue;
        sk.arrivedAtTop = true;
        // Old numbering: stops 0..n-1, top n. Going up, the old top becomes stop n;
        // going down, every station moves one index up.
        const exit = Math.min(sk.exitStop ?? n, n);
        sk.arriveStop = ext.up ? exit : exit + 1;
      }
    }
    // Trails keep their stations: the old end becomes a mid-station.
    for (const trail of this.trails.values()) {
      for (const key of ['start', 'end']) {
        const a = trail[key];
        if (a.kind !== 'lift' || a.liftId !== lift.id) continue;
        if (a.stop != null) {
          if (!ext.up) a.stop += 1;
        } else if (key === 'start' && ext.up) a.stop = n;
        else if (key === 'end' && !ext.up) a.stop = 0;
      }
    }
    const geom = ext.geometry;
    Object.assign(lift, geom, { type: lift.type });
    lift.stops = ext.stationDs.map((d) => ({ d, ...this._linePoint(lift, d), queue: [] }));
    lift.buildCost = (lift.buildCost || 0) + ext.cost;
    this._resetLiftRuntime(lift);
    if (winter) {
      lift.closed = true;
      lift.extending = true;
    }
    this._clearTrees();
    this._recomputeNetwork();
    this.notify(
      winter ? `${lift.name} is closed for the rest of the day while crews add the new station.` : `${lift.name} has a new station.`,
      winter ? 'info' : 'good',
    );
    return { ok: true, lift };
  }

  /** Does any station of this lift lead to a trail? */
  liftHasRuns(lift) {
    if (this.liftTopOptions(lift.id).length) return true;
    return (lift.stops || []).some((_, k) => this.liftStopOptions(lift.id, k).length);
  }

  /** Trails a skier can start on at mid-station k. */
  liftStopOptions(liftId, k) {
    return this.network?.liftStops.get(liftId)?.[k] || [];
  }

  /** Trails from exit k of a lift: a mid-station, or the top when k is past the last stop. */
  exitOptions(lift, k) {
    const n = (lift.stops || []).length;
    return k >= n ? this.liftTopOptions(lift.id) : this.liftStopOptions(lift.id, k);
  }

  /** Where exit k of a lift is: a mid-station or the top. */
  exitPoint(lift, k) {
    const n = (lift.stops || []).length;
    return k >= n ? lift.top : lift.stops[k];
  }

  /** Rename a lift, trail, the lodge, a guest or the resort. Returns the name used, or null. */
  rename(target, text) {
    const name = cleanName(text);
    if (!name) return null;
    if (target.kind === 'resort') this.resortName = name;
    else if (target.kind === 'lodge') this.lodge.name = name;
    else if (target.kind === 'lift' && this.lifts.has(target.id)) this.lifts.get(target.id).name = name;
    else if (target.kind === 'trail' && this.trails.has(target.id)) this.trails.get(target.id).name = name;
    else if (target.kind === 'skier' && this.guests.has(target.id)) Object.assign(this.guests.get(target.id), { name, named: true });
    else if (target.kind === 'building' && this.town.has(target.id)) this.town.get(target.id).name = name;
    else if (target.kind === 'parking') this.parking.name = name;
    else if (target.kind === 'office') this.officeName = name;
    else if (target.kind === 'staff' && this.staff.list.some((p) => p.id === target.id)) this.staff.list.find((p) => p.id === target.id).name = name;
    else return null;
    return name;
  }

  /** A guest spent money in town (shops, lessons, the bar, the rink). */
  earnTown(amount, category) {
    earn(this, amount, category);
  }

  /** A guest bought lunch. */
  cashFood(amount) {
    this.stats.lunches = (this.stats.lunches || 0) + 1;
    earn(this, amount, 'food');
  }

  _checkMilestones() {
    for (const m of checkMilestones(this)) this.notify(`Milestone reached: ${m.name}!`, 'milestone');
  }

  _resetLiftRuntime(lift) {
    const spec = LIFT_TYPES[lift.type];
    const loop = lift.length * 2;
    const count = Math.max(2, Math.floor(loop / spec.chairSpacing));
    lift.loop = loop;
    lift.chairSpacing = loop / count;
    lift.phase = 0;
    lift.chairs = Array.from({ length: count }, () => []);
    lift.queue = [];
    if (!lift.stops) lift.stops = [];
    for (const st of lift.stops) st.queue = [];
  }

  _countName(map) {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const i = map.size;
    return i < 26 ? letters[i] : `${i + 1}`;
  }

  /** Chair k: position along the loop (0..loop) and whether it is going up. */
  chairInfo(lift, k) {
    const p = (lift.phase + k * lift.chairSpacing) % lift.loop;
    const up = p < lift.length;
    const f = up ? p / lift.length : (lift.loop - p) / lift.length;
    return { p, up, f };
  }

  /** World position of chair k (for rendering and riders). */
  chairPosition(lift, k) {
    const { up, f } = this.chairInfo(lift, k);
    const c = cablePoint(lift, f);
    const half = LIFT_TYPES[lift.type].gauge / 2;
    const side = up ? half : -half;
    // Perpendicular to the lift line.
    const px = -lift.dirZ * side;
    const pz = lift.dirX * side;
    return { x: c.x + px, y: c.y - 1.1, z: c.z + pz, up, heading: Math.atan2(lift.dirX, lift.dirZ) + (up ? 0 : Math.PI) };
  }

  _updateLift(lift, dt) {
    const spec = LIFT_TYPES[lift.type];
    const stops = lift.stops || [];
    const open = this.liftOpen(lift);
    const before = lift.phase;
    lift.phase = (lift.phase + spec.speed * dt) % lift.loop;
    for (let k = 0; k < lift.chairs.length; k++) {
      const p0 = (before + k * lift.chairSpacing) % lift.loop;
      const p1 = (lift.phase + k * lift.chairSpacing) % lift.loop;
      const wrapped = p1 < p0; // passed the bottom station
      // Mid-stations on the way up: riders for this stop get off, then the line boards.
      if (!wrapped) {
        for (let i = 0; i < stops.length; i++) {
          const st = stops[i];
          if (!(p0 < st.d && p1 >= st.d && p1 < lift.length)) continue;
          const stay = [];
          for (const sid of lift.chairs[k]) {
            const skier = this.skiers.get(sid);
            if (!skier) continue;
            if (skier.exitStop === i) {
              skier.arrivedAtTop = true;
              skier.arriveStop = i;
            } else stay.push(sid);
          }
          lift.chairs[k] = stay;
          if (open && st.queue.length && stay.length < spec.seats) this._board(lift, k, st.queue.splice(0, spec.seats - stay.length), i);
        }
      }
      const crossedTop = p0 < lift.length && p1 >= lift.length;
      if (crossedTop) {
        for (const sid of lift.chairs[k]) {
          const skier = this.skiers.get(sid);
          if (skier) {
            skier.arrivedAtTop = true;
            skier.arriveStop = stops.length;
          }
        }
        lift.chairs[k] = [];
      }
      // A tired operator (no bed in town) misses some chairs.
      if (wrapped && open && lift.queue.length && !(lift.slow && this.rng.next() < 0.25)) this._board(lift, k, lift.queue.splice(0, spec.seats), -1);
    }
    // Skiers still in line when the lift closes give up and walk down.
    if (!open && this.minutes >= LIFTS_CLOSE) this._sendQueuesAway(lift);
  }

  /** Riders get on chair k at station `from` (-1 = bottom) and choose where to get off. */
  _board(lift, k, riders, from) {
    const chair = lift.chairs[k];
    for (const sid of riders) {
      const skier = this.skiers.get(sid);
      if (!skier) continue;
      const taken = new Set(chair.map((id) => this.skiers.get(id)?.seat));
      let seat = 0;
      while (taken.has(seat)) seat++;
      skier.state = 'riding';
      skier.liftId = lift.id;
      skier.chair = k;
      skier.seat = seat;
      skier.exitStop = chooseExit(this, skier, lift, from);
      chair.push(sid);
    }
  }

  /** Lifts whose bottom station is in the valley, reachable on foot from the base. */
  baseLifts() {
    return [...this.lifts.values()].filter((l) => this.terrain.isBaseArea(l.bottom.x, l.bottom.z));
  }

  /** Trails a skier can start on at the top of a lift: [{trailId, s}]. */
  liftTopOptions(liftId) {
    return this.network?.liftTop.get(liftId) || [];
  }

  // ---------------------------------------------------------------- trails

  /**
   * Check a drawn trail. `raw` is a list of {x, z} world points, top to bottom.
   * Returns {ok, error?, trail?, path?, rating?}.
   */
  planTrail(raw) {
    const terrain = this.terrain;
    if (raw.length < 2) return { ok: false, code: 'short', error: 'Draw a longer trail.' };
    const first = raw[0];
    const last = raw[raw.length - 1];

    const start = this._snapStart(first);
    if (!start) return { ok: false, code: 'start', error: "Start your trail at a lift's top station or on another trail." };
    const end = this._snapEnd(last, start);
    if (!end) {
      return { ok: false, code: 'end', error: 'End your trail at a lift, another trail, or the base area in the valley.' };
    }

    // Replace the finger's first and last points with the snapped connection points.
    const middle = raw.filter(
      (p) => Math.hypot(p.x - start.x, p.z - start.z) > 1.2 && Math.hypot(p.x - end.x, p.z - end.z) > 1.2,
    );
    const pts = resample(smooth(resample([start, ...middle, end], 1), 3), 1);
    const path = buildPath(terrain, pts);
    const rating = rateTrail(path);
    if (rating.length < 8) return { ok: false, code: 'short', error: 'This trail is too short.' };

    // Trails must go downhill (small bumps are fine).
    let lowest = path[0].y;
    for (const p of path) {
      if (p.y > lowest + 0.9) {
        return { ok: false, code: 'uphill', error: "Trails can't go uphill. Draw downhill from the start.", path, rating };
      }
      lowest = Math.min(lowest, p.y);
    }
    if (!path.every((p) => terrain.inBounds(p.x, p.z, 1))) {
      return { ok: false, code: 'bounds', error: 'Keep the trail inside the map.', path, rating };
    }
    const trees = this.countTreesForTrail(path, TRAIL_WIDTH);
    return { ok: true, path, rating, start: start.attach, end: end.attach, trees, cost: trailBuildCost(rating.length, trees) };
  }

  /**
   * Check a trail that is still being drawn (it doesn't need a valid end yet).
   * Returns {ok, code?, error?}.
   */
  checkDraft(raw) {
    if (raw.length < 2) return { ok: true };
    const start = this._snapStart(raw[0]);
    if (!start) return { ok: false, code: 'start', error: "Start your trail at a lift's top station or on another trail." };
    const pts = resample(smooth(resample([start, ...raw.slice(1)], 1), 3), 1);
    const path = buildPath(this.terrain, pts);
    let lowest = path[0].y;
    for (const p of path) {
      if (p.y > lowest + 0.9) return { ok: false, code: 'uphill', error: "Trails can't go uphill. That last bit was undone." };
      lowest = Math.min(lowest, p.y);
    }
    if (!path.every((p) => this.terrain.inBounds(p.x, p.z, 1))) {
      return { ok: false, code: 'bounds', error: 'Keep the trail inside the map. That last bit was undone.' };
    }
    return { ok: true };
  }

  addTrail(raw) {
    const plan = this.planTrail(raw);
    if (!plan.ok) return plan;
    if (!spend(this, plan.cost, 'building')) {
      return { ok: false, code: 'money', error: `You need ${money(plan.cost)} to build this trail.` };
    }
    const id = this.nextId++;
    const trail = {
      id,
      name: this._trailName(),
      path: plan.path,
      slopes: localSlopes(plan.path),
      start: plan.start,
      end: plan.end,
      ...plan.rating,
      rawMaxSlope: plan.rating.maxSlope,
      rawSlopes: localSlopes(plan.path),
      width: TRAIL_WIDTH,
      grooming: 1,
      made: 0,
      fresh: 0,
      traffic: 0,
      surface: 'groomed',
      snowmaking: false,
      wide: false,
      nets: false,
      regrade: 0,
      closed: false,
      pending: null,
      buildCost: plan.cost,
      skiing: 0,
      crowd: 0,
    };
    this.trails.set(id, trail);
    // A new trail in winter opens only if there's snow on it.
    if (!this.inSummer && trailDepth(this, trail) < CLOSED_CM) {
      trail.snowClosed = true;
      trail.closed = true;
    }
    this._clearTrees();
    this._recomputeNetwork();
    this._checkMilestones();
    return { ok: true, trail };
  }

  /** Earthworks take the edge off the steepest pitches, which can make a trail easier. */
  applyRegrade(trail) {
    const cap = trail.rawMaxSlope - 3 * trail.regrade;
    trail.maxSlope = Math.min(trail.rawMaxSlope, cap);
    trail.slopes = trail.rawSlopes.map((d) => Math.min(d, cap));
    trail.difficulty = difficultyForSlope(trail.maxSlope);
  }

  /** Trees still standing that a trail of this width along `path` would clear. */
  countTreesForTrail(path, width) {
    const clear = width / 2 + 1.3;
    const b = boundsOf(path);
    let n = 0;
    for (const tree of this.terrain.trees) {
      if (tree.cleared) continue;
      if (tree.x < b.minX - clear || tree.x > b.maxX + clear || tree.z < b.minZ - clear || tree.z > b.maxZ + clear) continue;
      if (closestOnPath(path, tree.x, tree.z).dist < clear) n++;
    }
    return n;
  }

  /** Called after overnight work that might clear more trees (wider trails). */
  refreshTrees() {
    this._clearTrees();
    this.revision += 1;
  }

  _trailName() {
    const a = ['Powder', 'Pine', 'Fox', 'Bluebird', 'Summit', 'Elk', 'Cedar', 'Raven', 'Glacier', 'Aspen', 'Ptarmigan', 'Comet', 'Lynx', 'Marmot', 'Silver', 'Hidden', 'Lucky', 'Sunny', 'Frosty', 'Lazy'];
    const b = ['Run', 'Way', 'Glade', 'Chute', 'Bowl', 'Trail', 'Ridge', 'Alley', 'Line', 'Express', 'Meadow', 'Drop'];
    const used = new Set([...this.trails.values()].map((t) => t.name));
    for (let k = 0; k < 40; k++) {
      const n = `${this.rng.pick(a)} ${this.rng.pick(b)}`;
      if (!used.has(n)) return n;
    }
    return `Trail ${this.trails.size + 1}`;
  }

  _snapStart(p) {
    let best = null;
    for (const lift of this.lifts.values()) {
      const d = Math.hypot(p.x - lift.top.x, p.z - lift.top.z);
      if (d < SNAP.lift && (!best || d < best.d)) {
        best = { d, x: lift.top.x, z: lift.top.z, attach: { kind: 'lift', liftId: lift.id } };
      }
      (lift.stops || []).forEach((st, k) => {
        const ds = Math.hypot(p.x - st.x, p.z - st.z);
        if (ds < SNAP.lift && (!best || ds < best.d)) best = { d: ds, x: st.x, z: st.z, attach: { kind: 'lift', liftId: lift.id, stop: k } };
      });
    }
    if (best) return best;
    for (const trail of this.trails.values()) {
      const c = closestOnPath(trail.path, p.x, p.z);
      if (c.dist < SNAP.trail && c.s < trail.length - 2 && (!best || c.dist < best.d)) {
        best = { d: c.dist, x: c.x, z: c.z, attach: { kind: 'trail', trailId: trail.id, s: c.s } };
      }
    }
    return best;
  }

  _snapEnd(p, start) {
    let best = null;
    for (const lift of this.lifts.values()) {
      const d = Math.hypot(p.x - lift.bottom.x, p.z - lift.bottom.z);
      if (d < SNAP.lift && (!best || d < best.d)) {
        best = { d, x: lift.bottom.x, z: lift.bottom.z, attach: { kind: 'lift', liftId: lift.id } };
      }
      (lift.stops || []).forEach((st, k) => {
        const ds = Math.hypot(p.x - st.x, p.z - st.z);
        if (ds < SNAP.lift && (!best || ds < best.d)) best = { d: ds, x: st.x, z: st.z, attach: { kind: 'lift', liftId: lift.id, stop: k } };
      });
    }
    if (best) return best;
    for (const trail of this.trails.values()) {
      const c = closestOnPath(trail.path, p.x, p.z);
      if (c.dist >= SNAP.trail) continue;
      // Merging back into the trail you branched from must be further down it.
      if (start.attach.kind === 'trail' && start.attach.trailId === trail.id && c.s <= start.attach.s + 4) continue;
      if (!best || c.dist < best.d) {
        best = { d: c.dist, x: c.x, z: c.z, attach: { kind: 'trail', trailId: trail.id, s: c.s } };
      }
    }
    if (best) return best;
    if (this.terrain.isBaseArea(p.x, p.z)) return { d: 0, x: p.x, z: p.z, attach: { kind: 'base' } };
    return null;
  }

  // ---------------------------------------------------------------- removal

  removeLift(id) {
    const lift = this.lifts.get(id);
    if (!lift) return;
    earn(this, Math.round((lift.buildCost || 0) * REMOVE_REFUND), 'refunds');
    this.lifts.delete(id);
    for (const trail of this.trails.values()) {
      if (trail.start.kind === 'lift' && trail.start.liftId === id) trail.start = { kind: 'none' };
      if (trail.end.kind === 'lift' && trail.end.liftId === id) trail.end = this._fallbackEnd(trail);
    }
    for (const skier of this.skiers.values()) {
      if (skier.liftId === id && (skier.state === 'riding' || skier.state === 'queue' || skier.state === 'walking')) {
        skier.state = 'hiking';
        skier.target = null;
      }
    }
    this._restoreTrees();
    this._recomputeNetwork();
  }

  removeTrail(id) {
    const trail = this.trails.get(id);
    if (!trail) return;
    earn(this, Math.round((trail.buildCost || 0) * REMOVE_REFUND), 'refunds');
    this.trails.delete(id);
    for (const t of this.trails.values()) {
      if (t.start.kind === 'trail' && t.start.trailId === id) t.start = { kind: 'none' };
      if (t.end.kind === 'trail' && t.end.trailId === id) t.end = this._fallbackEnd(t);
    }
    for (const skier of this.skiers.values()) {
      if (skier.trailId === id && skier.state === 'skiing') {
        skier.state = 'hiking';
        skier.target = null;
      }
    }
    this._restoreTrees();
    this._recomputeNetwork();
  }

  _fallbackEnd(trail) {
    const last = trail.path[trail.path.length - 1];
    return this.terrain.isBaseArea(last.x, last.z) ? { kind: 'base' } : { kind: 'none' };
  }

  // ---------------------------------------------------------------- network

  /** Rebuild the lookup tables skiers use to find their way around. */
  _recomputeNetwork() {
    const liftTop = new Map();
    const liftStops = new Map();
    const exits = new Map();
    // Trails reachable from a station: those that start there, or pass right by it.
    const fromStation = (lift, point, stop) => {
      const options = [];
      for (const trail of this.trails.values()) {
        const st = trail.start;
        if (st.kind === 'lift' && st.liftId === lift.id) {
          if ((st.stop ?? null) === stop) options.push({ trailId: trail.id, s: 0 });
          continue;
        }
        const c = closestOnPath(trail.path, point.x, point.z);
        if (c.dist < SNAP.lift && c.s < trail.length - 4) options.push({ trailId: trail.id, s: c.s });
      }
      return options;
    };
    for (const lift of this.lifts.values()) {
      liftTop.set(lift.id, fromStation(lift, lift.top, null));
      liftStops.set(lift.id, (lift.stops || []).map((st, k) => fromStation(lift, st, k)));
    }
    for (const trail of this.trails.values()) {
      const list = [];
      for (const other of this.trails.values()) {
        if (other.start.kind === 'trail' && other.start.trailId === trail.id) {
          list.push({ s: other.start.s, kind: 'trail', trailId: other.id });
        }
      }
      for (const lift of this.lifts.values()) {
        const endsHere = (stop) => trail.end.kind === 'lift' && trail.end.liftId === lift.id && (trail.end.stop ?? null) === stop;
        if (!endsHere(null)) {
          const c = closestOnPath(trail.path, lift.bottom.x, lift.bottom.z);
          if (c.dist < SNAP.lift && c.s < trail.length - 3) list.push({ s: c.s, kind: 'lift', liftId: lift.id });
        }
        (lift.stops || []).forEach((st, k) => {
          if (endsHere(k)) return;
          const c = closestOnPath(trail.path, st.x, st.z);
          if (c.dist < SNAP.lift && c.s < trail.length - 3) list.push({ s: c.s, kind: 'lift', liftId: lift.id, stop: k });
        });
      }
      list.sort((a, b) => a.s - b.s);
      exits.set(trail.id, list);
    }
    this.network = { liftTop, liftStops, exits };
    this.revision += 1;
    if (this.arrivals) this._topUpArrivals();
  }

  /** Word spreads when you build: more guests show up later the same morning. */
  _topUpArrivals() {
    if (this.phase !== 'running' || this.minutes > 11 * 60) return;
    const usable = this.baseLifts().filter((l) => this.liftHasRuns(l)).length;
    if (!usable) return;
    const target = this._baseDemand(usable, this.trails.size);
    const fraction = (11 * 60 - this.minutes) / (11 * 60 - DAY_START);
    const expected = this.stats.visitors + this.arrivals.length;
    const extra = Math.round((target - expected) * fraction);
    for (let k = 0; k < extra; k++) {
      const g = makeGuest(this.rng, this.nextId++, this.rules.skillMix);
      this.guests.set(g.id, g);
      this.arrivals.push({ guestId: g.id, time: this.minutes + 2 + this.rng.next() * (11 * 60 - this.minutes) });
    }
    this.arrivals.sort((a, b) => a.time - b.time);
  }

  // ---------------------------------------------------------------- trees

  _clearTrees() {
    for (const tree of this.terrain.trees) {
      if (tree.cleared) continue;
      if (this._treeBlocked(tree)) tree.cleared = true;
    }
  }

  _restoreTrees() {
    // Prototype: trees grow back instantly when what cleared them is removed.
    for (const tree of this.terrain.trees) tree.cleared = this._treeBlocked(tree);
  }

  _treeBlocked(tree) {
    for (const trail of this.trails.values()) {
      const trailClear = (trail.width || TRAIL_WIDTH) / 2 + 1.3;
      const b = trail.bounds || (trail.bounds = boundsOf(trail.path));
      if (tree.x < b.minX - trailClear || tree.x > b.maxX + trailClear || tree.z < b.minZ - trailClear || tree.z > b.maxZ + trailClear) continue;
      if (closestOnPath(trail.path, tree.x, tree.z).dist < trailClear) return true;
    }
    for (const lift of this.lifts.values()) {
      const dx = tree.x - lift.bottom.x;
      const dz = tree.z - lift.bottom.z;
      const along = dx * lift.dirX + dz * lift.dirZ;
      const across = Math.abs(-dx * lift.dirZ + dz * lift.dirX);
      if (along > -4 && along < lift.length + 4 && across < 2.6) return true;
    }
    const lodge = this.terrain.base.lodge;
    if (Math.hypot(tree.x - lodge.x, tree.z - lodge.z) < 14) return true;
    // The access road clears a strip through the trees (once it's been laid).
    if (!this.setup) {
      const road = this._road || (this._road = roadPoints(this.terrain));
      const rb = this._roadBounds?.road === road ? this._roadBounds : (this._roadBounds = { road, ...boundsOf(road) });
      if (tree.x > rb.minX - 4 && tree.x < rb.maxX + 4 && tree.z > rb.minZ - 4 && tree.z < rb.maxZ + 4 && distToPolyline(road, tree.x, tree.z) < 3.4) return true;
    }
    return treeUnderBuilding(this, tree);
  }

  // ---------------------------------------------------------------- queries

  skiersOnTrail(trailId) {
    let n = 0;
    for (const s of this.skiers.values()) if (s.state === 'skiing' && s.trailId === trailId) n++;
    return n;
  }

  ridersOnLift(liftId) {
    let n = 0;
    for (const s of this.skiers.values()) if (s.state === 'riding' && s.liftId === liftId) n++;
    return n;
  }

  /** Estimated wait in game minutes for a lift's line. */
  waitMinutes(lift, stop = -1) {
    const spec = LIFT_TYPES[lift.type];
    const chairsPerSecond = spec.speed / lift.chairSpacing;
    const queue = stop < 0 ? lift.queue : lift.stops?.[stop]?.queue || [];
    // Chairs reach a mid-station partly full, so lines there move a little slower.
    const seats = stop < 0 ? spec.seats : spec.seats * 0.6;
    const seconds = queue.length / (chairsPerSecond * seats);
    return seconds * this.minutesPerSecond;
  }

  clockText() {
    const m = Math.floor(this.minutes);
    let h = Math.floor(m / 60);
    const mm = String(m % 60).padStart(2, '0');
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${h}:${mm} ${ampm}`;
  }
}

function boundsOf(path) {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const p of path) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  return { minX, minZ, maxX, maxZ };
}
