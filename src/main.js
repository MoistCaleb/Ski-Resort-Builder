// Game controller: connects the simulation, the 3D view, input and UI.

import * as THREE from 'three';
import './ui/style.css';
import { World } from './sim/world.js';
import { loadWorld, saveToJson } from './sim/save.js';
import { SaveStore, newSaveId } from './ui/saves.js';
import { DIFFICULTIES, LIFT_TYPES, closestOnPath } from './sim/network.js';
import {
  GROOMING,
  LIFT_ECON,
  LODGE_TIERS,
  MILESTONES,
  MAX_STOPS,
  REMOVE_REFUND,
  SUMMER_SPEND,
  extensionCost,
  fairPrice,
  snowmakingNightCost,
  money,
  passDemand,
  priceDemand,
} from './sim/economy.js';
import {
  busLineLock,
  buyBusLine,
  buyUpgrade,
  dailyCosts,
  parkingUpkeep,
  setBusLine,
  groomingLock,
  liftUpkeep,
  lockReason,
  summerLodging,
  townUpkeep,
  monthlyCosts,
  researchList,
  summerVisitors,
  setGrooming,
  startResearch,
  trailGroomingCost,
  upgradeOptions,
} from './sim/business.js';
import { METERS_PER_UNIT } from './sim/terrain.js';
import { describeSkier, skierSummary } from './sim/skier.js';
import { SKILL_LEVELS, skillLevelIndex } from './sim/guests.js';
import { SceneView } from './render/scene.js';
import { snowlineFor } from './render/terrainView.js';
import { PASS_TICKETS, WINTER_BUILD_PREMIUM, WINTER_DAYS, openingMonthName, snowCover, summerMonthIndex, winterDateLabel } from './sim/seasons.js';
import { ContoursView, TreesView, buildTerrainMesh } from './render/terrainView.js';
import { NetworkView } from './render/networkView.js';
import { TownView } from './render/townView.js';
import { TransportView } from './render/transportView.js';
import { PatrolView } from './render/patrolView.js';
import { NightView } from './render/nightView.js';
import { PATH_COST, pathAt, snapPathPoint } from './sim/paths.js';
import { officeRect, roadEdge, suggestedRoad } from './sim/site.js';
import { PRICE_ITEMS, PRICE_ORDER, fairOf, priceOf, priceWord, stepPrice } from './sim/prices.js';
import { BUS_LINES, BUS_ORDER, GUESTS_PER_CAR, PARKING_TIERS, busStop, lotRect, parkingCapacity } from './sim/transport.js';
import { BUILDINGS, BUILDING_ORDER, LODGE_STAFF, fromUV, moveFee, roadGate, smoothRoad, toUV } from './sim/town.js';
import { FREE_STAFF, QUIT_DAYS, ROLES, UNHOUSED_EFFORT, ROLE_ORDER, dailyWages, fire, hire, housedIds, housingReport, staffNeeds, staffOf } from './sim/staff.js';
import { SkiersView } from './render/skiersView.js';
import { AMBULANCE_MINUTES, AVY_CM, avalancheProne, controlFirst, hasPatrol, openUncontrolled } from './sim/patrol.js';
import { NIGHT_FAIR, lightsNightCost, litLifts, litTrails, nightReady } from './sim/night.js';
import { LIFTS_CLOSE } from './sim/clock.js';
import { Overlays } from './render/overlays.js';
import { Snowfall, buildBase, setLodgeTier } from './render/baseView.js';
import { Gestures } from './input/gestures.js';
import { Hud, ICONS, esc, weatherIcon } from './ui/hud.js';
import {
  CLOSED_CM,
  SNOWMAKING_TARGET,
  SNOWMAKING_TEMP,
  SNOW_YEARS,
  SURFACES,
  WEATHER,
  WEATHER_LOOK,
  forecastText,
  groomingNote,
  tempAt,
  trailDepth,
  trailSnowY,
  trailSurface,
  winterCover,
} from './sim/weather.js';
import { TitleScreen } from './ui/title.js';
import { MAP_TYPES } from './sim/terrain.js';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow/latin-400-italic.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';

const PREFERENCE_TEXT = {
  groomers: 'Loves smooth groomers',
  cruising: 'Likes easy cruising',
  steeps: 'Hunts for steep runs',
  scenery: 'Here for long, scenic runs',
  speed: 'Loves big vertical',
  powder: 'Chases fresh powder',
};

const m = (units) => `${Math.round((units * METERS_PER_UNIT) / 10) * 10} m`;

function sym(difficulty) {
  return `<i class="sym ${DIFFICULTIES[difficulty].key}"></i>`;
}

function moodColor(v) {
  return v > 66 ? '#2e8b4e' : v > 40 ? '#e9b93a' : '#e03c31';
}

function moodWord(v) {
  if (v > 80) return 'Thrilled';
  if (v > 65) return 'Happy';
  if (v > 45) return 'Okay';
  if (v > 25) return 'Grumpy';
  return 'Miserable';
}

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.view = null;
    this.hud = new Hud(document.getElementById('ui'), {
      setSpeed: (s) => {
        this.world.speed = s;
        this.hud.update(this.world);
      },
      setMode: (mode) => this.setMode(mode),
      closeCard: () => this.clearSelection(),
      openMenu: () => this.openMenu(),
      openResort: () => this.openResort(),
      action: (act, data, el) => this.onAction(act, data, el),
      turn: (d) => this.turnView(d),
    });
    // Q and E turn the view on a keyboard.
    window.addEventListener('keydown', (e) => {
      if (e.target?.tagName === 'INPUT' || this.hud.modalOpen || this.title?.open) return;
      if (e.key === 'q' || e.key === 'Q') this.turnView(-1);
      if (e.key === 'e' || e.key === 'E') this.turnView(1);
    });
    this.toastQueue = [];
    this.toastTimer = 0;
    new Gestures(this.canvas, {
      tap: (x, y) => this.onTap(x, y),
      dragStart: (x, y) => this.onDragStart(x, y),
      dragMove: (x, y) => this.onDragMove(x, y),
      dragEnd: () => this.onDragEnd(),
      dragCancel: () => this.onDrawInterrupted(),
      pan: (x0, y0, x1, y1) => this.onPan(x0, y0, x1, y1),
      zoom: (f, x, y) => {
        this.follow = false;
        this.view.setZoom(this.view.zoom * f, { x, y });
      },
    });
    window.addEventListener('resize', () => this.view?.resize());

    this.saves = new SaveStore();
    this.title = new TitleScreen(document.getElementById('ui'), {
      start: (setup) => this.startResort(setup),
      resume: () => this.resume(),
      help: () => this.showHelp(),
      listSaves: () => this.saves.list(),
      load: (id) => this.loadSave(id),
      remove: (id) => this.saves.remove(id),
    });
    // Phones close tabs without warning: keep a copy on the device whenever the game is hidden.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && !this.title.open) this.saveGame({ quiet: true, cloud: false });
    });

    // ?seed=123 (optionally &map=alps) skips the title screen and opens a resort straight away.
    const params = new URLSearchParams(location.search);
    const seed = params.get('seed');
    this.newWorld({
      seed: seed || String(Math.floor(Math.random() * 1e6)),
      mapType: params.get('map') || 'classic',
      start: params.get('start') === 'winter' ? 'winter' : 'preseason',
      setup: params.get('setup') === '1',
    });
    if (!seed) {
      // The mountain behind the title screen is scenery, never saved.
      this.unsaved = true;
      this.world.speed = 0;
      this.title.showTitle();
    }
    this.last = performance.now();
    this.hudTimer = 0;
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------------------------------------------------------------- setup

  startResort(setup) {
    this.title.hide();
    this.hud.hideModal();
    this.newWorld(setup);
    this.hud.update(this.world); // fill the top bar first so the toast sits below it
    const w = this.world;
    this.hud.toast(
      w.inSummer ? `Welcome to ${w.resortName}! Opening day is in ${openingMonthName(w.hemisphere)}.` : `Welcome to ${w.resortName}!`,
      'good',
      3600,
    );
  }

  resume() {
    this.title.hide();
    this.world.speed = this.speedBeforeTitle ?? 0;
  }

  goToTitle() {
    this.saveGame({ quiet: true });
    this.hud.hideModal();
    this.clearSelection();
    this.speedBeforeTitle = this.world.speed;
    this.world.speed = 0;
    this.title.canResume = !this.world.gameOver;
    this.title.showTitle();
  }

  /** setup: {seed, mapType, resortName, rules} */
  newWorld(setup) {
    // A new resort starts by laying out the base: the ticket office, then the parking lot.
    const world = new World(setup.seed, { start: 'preseason', setup: true, ...setup });
    world.saveId = newSaveId();
    this.useWorld(world);
  }

  /**
   * Save the current resort to its slot.
   * quiet: no toast unless it fails; cloud: false keeps it on this device only (fast).
   */
  async saveGame({ quiet = false, cloud = true } = {}) {
    const w = this.world;
    if (!w || w.gameOver || this.unsaved) return null;
    let json;
    try {
      json = saveToJson(w);
    } catch {
      if (!quiet) this.hud.toast('Something went wrong saving this resort.');
      return null;
    }
    const result = await this.saves.save(w.saveId, json, { cloud });
    if (!result.device && !result.cloud) {
      this.hud.toast(quiet ? 'Autosave failed: storage is full or unavailable.' : 'Couldn’t save: storage is full or unavailable.');
    } else if (!quiet) {
      this.hud.toast(result.cloud ? 'Saved. It’ll be here on any device you play on.' : 'Saved on this device.', 'good');
    }
    return result;
  }

  async loadSave(id) {
    let world;
    try {
      const json = await this.saves.load(id);
      if (!json) throw new Error('missing');
      world = loadWorld(json);
    } catch (e) {
      this.hud.toast(e?.message === 'missing' ? 'That save couldn’t be found.' : 'That save couldn’t be loaded.');
      return false;
    }
    world.saveId = id;
    this.title.hide();
    this.hud.hideModal();
    this.useWorld(world);
    this.hud.update(world);
    this.hud.toast(`Welcome back to ${world.resortName}!`, 'good', 3200);
    return true;
  }

  /** Show `world`: build its scene and reset the controller's state. */
  useWorld(world) {
    this.world = world;
    // Every resort starts paused: set prices and buy upgrades before the clock runs.
    this.world.speed = 0;
    this.unsaved = false;
    this.resortTab = this.world.rules.money ? 'money' : 'research';
    if (!this.view) this.view = new SceneView(this.canvas, this.world.terrain.size);
    const scene = this.view.scene;
    if (this.root) {
      scene.remove(this.root);
      this.root.traverse((o) => {
        o.geometry?.dispose();
      });
    }
    this.root = new THREE.Group();
    scene.add(this.root);
    const terrain = this.world.terrain;
    this.terrainMesh = buildTerrainMesh(terrain);
    this.root.add(this.terrainMesh);
    this.contours = new ContoursView(terrain);
    this.root.add(this.contours.group);
    this.trees = new TreesView(terrain);
    this.root.add(this.trees.mesh);
    this.base = buildBase(terrain);
    this.root.add(this.base);
    this.network = new NetworkView(this.world, this.root);
    this.townView = new TownView(this.world, this.root);
    this.transportView = new TransportView(this.world, this.root);
    this.patrolView = new PatrolView(this.world, this.root);
    this.nightView = new NightView(this.world, this.root);
    this.skiersView = new SkiersView(this.world, this.root);
    this.overlays = new Overlays(this.world, this.root);
    this.snow = new Snowfall(this.root, terrain.size);
    this.treeRevision = this.world.revision;

    const portrait = window.innerHeight > window.innerWidth;
    // Taller mountains start a little further out so the summit fits.
    const tall = Math.min(1, (70 / terrain.maxHeight) ** 0.8);
    // Zoom is relative to the whole map, which is mostly valley now; frame the mountain the same way.
    this.view.zoom = (portrait ? 1.45 : 1.1) * tall * (terrain.size / 160);
    // Frame the mountain with the base area in view above the tool bar.
    const focus = terrain.valleyStart * terrain.size * 0.8;
    this.view.target.set(focus, 12 * (terrain.maxHeight / 62), focus);
    this.view.yaw = 0;
    this.view.yawGoal = 0;
    this.hud.setTurn(0);
    this.view.updateCamera();
    this.selection = null;
    this.follow = false;
    this.summaryShown = false;
    this.pending = null;
    this.drawing = false;
    this.draft = null;
    this.liftStart = null;
    this.placing = null;
    this.eventSeen = this.world.eventSeq || 0;
    this.toastQueue = [];
    this.seasonKey = null;
    this.applySeasonLook();
    this.setMode('explore');
    if (this.world.setup) this.startSetup();
  }

  // ---------------------------------------------------------------- base setup

  /** A new resort: place the ticket office, then the parking lot. */
  startSetup() {
    const w = this.world;
    const L = w.terrain.base.lodge;
    this.view.target.set(L.x + 6, L.y, L.z + 6);
    // Phones are narrow, so come in closer there to keep the base readable.
    const narrow = window.innerWidth < 600;
    this.view.setZoom(2.1 * (w.terrain.size / 160) * (narrow ? 1.7 : 1));
    this.setMode('setup');
    if (w.setup.step === 'road') this.startRoad();
  }

  setupTap(sx, sy) {
    const w = this.world;
    const p = this.groundAt(sx, sy);
    if (!p || !w.setup) return;
    if (w.setup.step === 'road') return this.roadTap(p);
    const office = w.setup.step === 'office';
    const plan = office ? w.planOffice(p) : w.planParking(p);
    if (office) this.overlays.showOffice(plan);
    else this.overlays.showParking(plan);
    if (!plan.ok) {
      this.hud.showCard(`<h2>${office ? 'Ticket office' : 'Parking lot'}</h2><div class="warn">${esc(plan.error)}</div>`, [], { closable: true });
      return;
    }
    const body = office
      ? `<h2>Ticket office here?</h2><div class="sub">Guests walk here from the parking lot and the bus stop to buy their tickets, then head for the lifts. Close to the lifts is best.</div>`
      : `<h2>Parking lot here?</h2><div class="sub">Room for ${PARKING_TIERS[0].spaces} cars to start. The dashed outline is the ground it grows into when you expand it. The road in leaves from the white gate on the valley side; you’ll lay it out next.</div>`;
    this.hud.showCard(body, [
      { label: 'Move it', kind: 'ghost', onClick: () => this.hud.hideCard() },
      {
        label: 'Place here',
        kind: 'primary',
        onClick: () => {
          const res = office ? w.placeOffice(plan) : w.placeParking(plan);
          if (!res.ok) return this.hud.toast(res.error, 'error');
          this.overlays.clear();
          this.hud.hideCard();
          if (w.setup) {
            this.hud.toast(office ? 'Ticket office placed.' : 'Parking lot placed.', 'good');
            if (w.setup.step === 'road') this.startRoad();
            this.updateHint();
          } else {
            this.setMode('explore');
            this.hud.toast('Your base is ready! Next: build a lift.', 'good', 3600);
          }
        },
      },
    ]);
  }

  /** Setup step three: lay the road from the lot's gate out to the edge of the map. */
  startRoad() {
    this.roadPts = [];
    this.roadSuggest = suggestedRoad(this.world);
    this.drawRoad();
    // Look out over the valley, where the road will go.
    const w = this.world;
    const g = roadGate(w.terrain)[1];
    const c = toUV(g.x, g.z);
    const ahead = fromUV(c.u + 18, c.v);
    this.view.target.set(ahead.x, w.terrain.heightAt(ahead.x, ahead.z), ahead.z);
    if (window.innerWidth >= 600) this.view.setZoom(this.view.zoom * 0.75);
  }

  drawRoad(leg = null) {
    const w = this.world;
    const line = [...roadGate(w.terrain), ...this.roadPts];
    this.overlays.showRoad(line.length > 2 ? smoothRoad(line) : line, this.roadPts, leg);
  }

  roadTap(p) {
    const w = this.world;
    this.roadPts ||= [];
    const plan = w.planRoad(this.roadPts, p);
    if (!plan.ok) {
      this.drawRoad(plan);
      this.hud.toast(plan.error, 'error', 3200);
      return;
    }
    this.roadPts.push({ x: plan.b.x, z: plan.b.z });
    this.drawRoad();
    this.updateHint();
    if (!plan.done) return;
    this.hud.showCard(`<h2>Road in here?</h2><div class="sub">Cars and buses come in along this road from the edge of the map. It can’t be moved later, and town buildings keep clear of it.</div>`, [
      { label: 'Undo', kind: 'ghost', onClick: () => this.roadUndo() },
      { label: 'Build the road', kind: 'primary', onClick: () => this.finishRoad(this.roadPts) },
    ]);
  }

  roadUndo() {
    this.hud.hideCard();
    this.roadPts?.pop();
    this.drawRoad();
    this.updateHint();
  }

  finishRoad(pts) {
    const w = this.world;
    const res = w.placeRoad(pts);
    if (!res.ok) return this.hud.toast(res.error, 'error', 3200);
    this.roadPts = null;
    this.overlays.clear();
    this.hud.hideCard();
    this.setMode('explore');
    this.hud.toast('Your base is ready! Next: build a lift.', 'good', 3600);
  }

  /** Snow, grass and trail colors for the time of year. Cheap to call every frame. */
  applySeasonLook() {
    const w = this.world;
    // Summer melts and grows the snow; in winter a thin year (or spring) leaves the bottom bare.
    const cover = w.inSummer ? snowCover(w) : winterCover(w);
    const look = WEATHER_LOOK[(!w.inSummer && w.weather?.today?.type) || 'sun'];
    // Before 8 AM and after the lifts close the snow eases off with the light.
    this.view.setOvercast(w.inSummer ? 0 : look.overcast);
    const wxKey = w.inSummer ? 'summer' : w.weather?.today?.type;
    if (wxKey !== this.wxKey) {
      this.wxKey = wxKey;
      this.snow.setWeather(w.inSummer ? 0 : look.snow, look.wind);
    }
    // Bare ground in winter is dry, dormant grass.
    let autumn = w.inSummer ? 0 : 1;
    if (w.inSummer) {
      // September and October (March and April down south) turn the grass golden.
      const month = summerMonthIndex(w.hemisphere, w.season.month);
      const fall = w.hemisphere === 'south' ? [2, 3] : [8, 9];
      if (month === fall[0]) autumn = 0.6;
      if (month === fall[1]) autumn = 1;
    }
    const key = `${Math.round(cover * 30)}:${autumn}:${w.lodge.tier}`;
    if (key === this.seasonKey) return;
    this.seasonKey = key;
    this.terrainMesh.setSnow(cover, autumn);
    this.trees.setSnow(cover);
    this.contours.setSummer(cover < 0.9);
    this.network.snowline = snowlineFor(w.terrain, cover);
    this.network.revision = -1; // rebuild trails in the new colors
    const roofs = cover > 0.6;
    this.base.traverse((o) => {
      if (o.name === 'snow') o.visible = roofs;
    });
    this.townView.setRoofSnow(roofs);
    this.transportView.setRoofSnow(roofs);
    this.patrolView.setRoofSnow(roofs);
  }

  /** Turn the camera a 45° step left or right (one step either way from the main angle). */
  turnView(d) {
    if (!this.view || document.body.classList.contains('setup')) return;
    this.hud.setTurn(this.view.turn(d));
  }

  // ---------------------------------------------------------------- modes

  setMode(mode) {
    // The base has to be laid out before anything else.
    if (this.world.setup && mode !== 'setup') mode = 'setup';
    document.body.classList.toggle('setup', mode === 'setup');
    this.mode = mode;
    this.pathStart = null;
    this.clearDraft();
    this.liftStart = null;
    this.pending = null;
    this.placing = null;
    this.moving = null;
    this.lotDraft = null;
    this.pathPlan = null;
    this.handleDrag = null;
    this.overlays.clear();
    this.clearSelection();
    this.hud.setMode(mode);
    if (mode === 'town') this.showTownPicker();
    this.contours?.setEmphasis(mode === 'lift' || mode === 'trail' || mode === 'extend');
    this.updateHint();
  }

  updateHint() {
    const w = this.world;
    let text = '';
    let action = null;
    const paused = w.speed === 0 && w.phase === 'running' && !this.title?.open;
    if (this.mode === 'setup') {
      const step = w.setup?.step;
      if (step === 'office') text = 'Welcome! First, tap the base area (shaded) to place your ticket office. Every guest buys a ticket there.';
      else if (step === 'parking') text = 'Now tap the base area to place the parking lot. Guests park there and walk to the ticket office.';
      else {
        const done = this.roadPts?.length && roadEdge(w.terrain, this.roadPts[this.roadPts.length - 1]);
        text = this.roadPts?.length
          ? done ? 'The road reaches the edge of the map.' : 'Keep tapping to lay the road. Tap near the edge of the map to finish it there.'
          : 'Last, lay the road in: tap points from the lot’s white gate across the flat valley floor to the edge of the map.';
        action = [];
        if (this.roadPts?.length) action.push({ label: 'Undo', act: 'road-undo' });
        if (done) action.push({ label: 'Build the road', act: 'road-done', kind: 'primary' });
        else if (this.roadSuggest?.ok && !this.roadPts?.length) action.push({ label: 'Use a suggested road', act: 'road-auto' });
      }
    } else if (this.mode === 'explore' && paused && w.lifts.size > 0) {
      text = w.inSummer
        ? 'Paused for summer. Plan your projects, then start the clock.'
        : w.rules.money
        ? 'Paused. Set prices from the lift ticket up top, or tap anything to upgrade it. Time starts when you’re ready.'
        : 'Paused. Look around and plan; time starts when you’re ready.';
      action = { label: 'Start the clock', act: 'play' };
    } else if (this.mode === 'explore' && w.inSummer) {
      const opening = openingMonthName(w.hemisphere);
      text = w.lifts.size === 0
        ? `Summer: no skiers until opening day in ${opening}. Tap Lift below to build your first chairlift.`
        : `Summer: build and upgrade at summer prices. Skiers arrive on opening day in ${opening}.`;
      if (paused) action = { label: 'Start the clock', act: 'play' };
      else if (w.phase === 'running') action = { label: 'Skip to opening day', act: 'skip-summer' };
    } else if (this.mode === 'explore') {
      const unstaffed = [...w.lifts.values()].find((l) => l.noStaff);
      const H = housingReport(w);
      if (unstaffed) {
        text = `${unstaffed.name} has no lift operator, so it’s closed. Hire one from the Staff tab.`;
        action = { label: 'Staff', act: 'open-staff' };
      } else if ([...w.town.values()].some((b) => b.connected === false)) {
        const b = [...w.town.values()].find((x) => x.connected === false);
        text = `${b.name} has no path to it, so it’s closed. Draw a walking path from the base area to its door.`;
        action = { label: 'Draw a path', act: 'draw-path' };
      } else if (w.stats.parkingFull && !w.inSummer) {
        text = `The parking lot is full: ${w.stats.parkingFull} guest${w.stats.parkingFull === 1 ? ' has' : 's have'} turned around today. Tap the lot to expand it.`;
        action = { label: 'Parking lot', act: 'open-parking' };
      } else if (!w.inSummer && w.lifts.size && !hasPatrol(w) && (w.stats.injuries || w.avyMorning)) {
        text = w.avyMorning
          ? 'Steep trails are closed for avalanche control, and nobody is on ski patrol to clear them. Hire a patroller.'
          : 'Nobody is on ski patrol: injured guests wait for an ambulance from the valley. Hire a patroller.';
        action = { label: 'Staff', act: 'open-staff' };
      } else if (H.unhoused.length) {
        text = `${H.unhoused.length} of your staff ${H.unhoused.length === 1 ? 'has' : 'have'} no bed in town. Build housing before they quit.`;
        action = { label: 'Build housing', act: 'go-town' };
      } else {
        text = w.lifts.size === 0
          ? 'Welcome! Tap Lift below to build your first chairlift.'
          : 'Tap a skier, trail, lift or building for details. Drag to move, pinch to zoom.';
      }
      if (paused) action = { label: 'Start the clock', act: 'play' };
    } else if (this.mode === 'extend') {
      const lift = w.lifts.get(this.extendId);
      text = `Tap the dashed line above ${lift ? lift.name : 'the lift'}’s top or below its bottom for the new station. The old one becomes a mid-station.`;
      action = { label: 'Cancel', act: 'extend-cancel' };
    } else if (this.mode === 'lift') {
      text = this.liftStart
        ? 'Now tap where the top station goes, higher up the mountain.'
        : 'Tap where the bottom station goes. Inside the shaded base area, guests can walk to it.';
      if (!this.liftStart && w.seasonsOn && !w.inSummer && w.rules.money) text += ' Building in winter costs more.';
    } else if (this.mode === 'trail') {
      text = w.lifts.size === 0
        ? 'Build a lift first. Trails start at the top of a lift.'
        : 'Drag down from a lift top (white ring) or a trail. Lift your finger anytime to move the camera.';
    } else if (this.mode === 'town' && this.placing === 'path') {
      text = this.pathStart
        ? 'Tap where this stretch ends, or drag it out from the ring. Build bends as several straight stretches. End at a building’s door (ring) to link it.'
        : 'Tap where the path starts: in the base area (shaded), on a path, or at a building’s door.';
      action = { label: 'Done', act: 'path-done' };
    } else if (this.mode === 'town' && this.moving) {
      const b = w.town.get(this.moving);
      text = `Drag ${b ? b.name : 'the building'} to its new spot, or tap where it should go.`;
      action = { label: 'Cancel', act: 'move-cancel' };
    } else if (this.mode === 'town') {
      const spec = BUILDINGS[this.placing];
      text = spec
        ? this.lotDraft
          ? `Drag the lot to fine-tune where the ${spec.name.toLowerCase()} goes, or tap somewhere else.`
          : `Tap the flat valley floor (shaded blue) to place the ${spec.name.toLowerCase()}.`
        : 'Pick a building, then tap the valley floor below the base to place it.';
      action = { label: 'Buildings', act: 'town-picker' };
    } else if (this.mode === 'remove') {
      text = 'Tap a trail, lift or town building to remove it.';
    }
    this.hud.setHint(text, action);
  }

  // ---------------------------------------------------------------- input

  groundAt(sx, sy) {
    const r = this.view.ray(sx, sy);
    return this.world.terrain.raycast(r.origin, r.direction);
  }

  onPan(x0, y0, x1, y1) {
    this.follow = false;
    const h = this.view.target.y;
    const a = this.view.screenToPlane(x0, y0, h);
    const b = this.view.screenToPlane(x1, y1, h);
    this.view.pan(a.x - b.x, a.z - b.z);
  }

  onTap(sx, sy) {
    if (this.hud.modalOpen) return;
    if (this.mode === 'explore') return this.selectAt(sx, sy);
    if (this.mode === 'remove') return this.selectAt(sx, sy, true);
    if (this.mode === 'lift') return this.liftTap(sx, sy);
    if (this.mode === 'extend') return this.extendTap(sx, sy);
    if (this.mode === 'setup') return this.setupTap(sx, sy);
    if (this.mode === 'town' && this.placing === 'path') return this.pathTap(sx, sy);
    if (this.mode === 'town') return this.townTap(sx, sy);
    if (this.mode === 'trail') {
      const hit = this.groundAt(sx, sy);
      if (hit && this.world.lifts.size) this.hud.toast('Drag (don’t tap) to draw a trail downhill.');
    }
  }

  // Trail drawing works in strokes. Lifting your finger pauses the trail: move or
  // zoom the camera, then drag from the ring at its end to keep going. The trail is
  // offered for building as soon as it reaches a lift, another trail or the base area.

  onDragStart(sx, sy) {
    if (this.mode === 'town') return this.handleDragStart(sx, sy);
    if (this.mode !== 'trail' || this.pending) return false;
    const p = this.groundAt(sx, sy);
    if (!p) return false;
    if (this.draft) {
      const end = this.draft.points[this.draft.points.length - 1];
      const s = this.view.worldToScreen(end.x, end.y, end.z);
      const near = Math.hypot(s.x - sx, s.y - sy) < 48 || Math.hypot(p.x - end.x, p.z - end.z) < 4;
      if (!near) return false; // drag elsewhere pans the camera
      this.draft.strokes.push(this.draft.points.length);
    } else {
      if (!this.world._snapStart(p)) return false; // not on a lift top or trail: pan instead
      this.draft = { points: [p], strokes: [0] };
    }
    this.drawing = true;
    this.pointer = { x: sx, y: sy };
    this.strokeStart = { x: sx, y: sy };
    this.edgePush = 0;
    this.hud.hideCard();
    return true;
  }

  onDragMove(sx, sy) {
    if (this.handleDrag) return this.handleDragMove(sx, sy);
    if (!this.drawing) return;
    this.pointer = { x: sx, y: sy };
    const p = this.groundAt(sx, sy);
    if (!p) return;
    const pts = this.draft.points;
    const last = pts[pts.length - 1];
    if (Math.hypot(p.x - last.x, p.z - last.z) < 0.7) return;
    pts.push(p);
    this.overlays.showTrail(pts);
  }

  onDragEnd() {
    if (this.handleDrag) return this.handleDragEnd();
    if (!this.drawing) return;
    this.endStroke(false);
  }

  // In town, a press on the building lot or a path ring drags it instead of panning.

  /** Is the press at screen (sx, sy) / ground p on world point q? */
  pressOn(sx, sy, p, q, reach) {
    const y = this.world.terrain.heightAt(q.x, q.z);
    const s = this.view.worldToScreen(q.x, y, q.z);
    return Math.hypot(s.x - sx, s.y - sy) < 44 || (p && Math.hypot(p.x - q.x, p.z - q.z) < reach);
  }

  handleDragStart(sx, sy) {
    const p = this.groundAt(sx, sy);
    if (!p) return false;
    if (this.placing === 'path') {
      if (this.pathPlan && this.pressOn(sx, sy, p, this.pathPlan.b, 2.5)) this.handleDrag = { kind: 'end' };
      else if (this.pathStart && this.pressOn(sx, sy, p, this.pathStart, 2.5)) this.handleDrag = { kind: this.pathPlan ? 'start' : 'stretch' };
      else return false;
    } else {
      const plan = this.lotDraft?.plan;
      if (plan?.x == null) return false;
      const spec = BUILDINGS[this.lotDraft.type];
      if (!this.pressOn(sx, sy, p, plan, Math.max(spec.w, spec.d) / 2 + 1)) return false;
      this.handleDrag = { kind: 'lot', dx: plan.x - p.x, dz: plan.z - p.z };
    }
    this.hud.hideCard();
    return true;
  }

  handleDragMove(sx, sy) {
    const p = this.groundAt(sx, sy);
    if (!p) return;
    const d = this.handleDrag;
    if (d.kind === 'lot') {
      const at = { x: p.x + d.dx, z: p.z + d.dz };
      if (d.last && Math.hypot(at.x - d.last.x, at.z - d.last.z) < 0.3) return;
      d.last = at;
      this.planLot(at);
    } else if (d.kind === 'start') {
      const start = snapPathPoint(this.world, p);
      if (start.kind === 'free') return;
      this.pathStart = start;
      this.planPathEnd(this.pathEnd);
    } else {
      this.planPathEnd(p);
    }
  }

  handleDragEnd() {
    const d = this.handleDrag;
    this.handleDrag = null;
    if (d.kind === 'lot') this.showLotCard();
    else if (this.pathPlan) this.showPathCard();
    this.updateHint();
  }

  /** A second finger touched down while drawing: pause so the camera can move. */
  onDrawInterrupted() {
    if (this.handleDrag) return this.handleDragEnd();
    if (!this.drawing) return;
    this.endStroke(true);
  }

  endStroke(pauseOnly) {
    this.drawing = false;
    this.pointer = null;
    const draft = this.draft;
    if (!draft) return;
    const check = this.world.checkDraft(draft.points);
    if (!check.ok) {
      this.hud.toast(check.error, 'error');
      this.undoStroke();
      return;
    }
    if (!pauseOnly) {
      const plan = this.world.planTrail(draft.points);
      if (plan.ok) return this.offerTrail(plan);
      if (plan.code !== 'end' && plan.code !== 'short') {
        this.hud.toast(plan.error, 'error');
        this.undoStroke();
        return;
      }
    }
    this.showDraft();
  }

  /** Show the paused trail with its handle and the in-progress card. */
  showDraft() {
    const draft = this.draft;
    if (!draft || draft.points.length < 2) {
      this.clearDraft();
      return;
    }
    this.overlays.showDraft(draft.points);
    this.hud.showCard(
      `<h2>Trail in progress</h2>
       <div class="sub">Move or zoom the camera if you need to, then drag from the pulsing ring to keep drawing.
       Finish at a lift, another trail, or the shaded base area.</div>`,
      [
        { label: 'Cancel', kind: 'ghost', onClick: () => this.clearDraft() },
        { label: 'Undo', kind: 'ghost', onClick: () => this.undoStroke() },
      ],
      { closable: false },
    );
  }

  undoStroke() {
    const draft = this.draft;
    if (!draft) return;
    this.pending = null;
    const start = draft.strokes.pop() ?? 0;
    draft.points.length = Math.max(1, start);
    if (!draft.strokes.length || draft.points.length < 2) return this.clearDraft();
    this.showDraft();
  }

  clearDraft() {
    this.draft = null;
    this.drawing = false;
    this.pointer = null;
    this.pending = null;
    this.overlays?.clear();
    this.hud.hideCard();
    this.updateHint();
  }

  offerTrail(plan) {
    this.pending = { kind: 'trail', raw: this.draft.points.slice(), plan };
    this.overlays.showTrail(plan.path);
    const r = plan.rating;
    const d = DIFFICULTIES[r.difficulty];
    const startText = this.describeAttach(plan.start, 'start');
    const endText = this.describeAttach(plan.end, 'end');
    this.hud.showCard(
      `<h2>${sym(r.difficulty)} New ${esc(d.name.toLowerCase())} trail</h2>
       <div class="sub">${esc(d.label)} · rated by its steepest section</div>
       <div class="stats">
         <div class="stat"><b>${m(r.length)}</b><span>Length</span></div>
         <div class="stat"><b>${m(r.vertical)}</b><span>Vertical</span></div>
         <div class="stat"><b>${Math.round(r.maxSlope)}°</b><span>Steepest</span></div>
       </div>
       <div class="row"><span>From</span><b>${esc(startText)}</b></div>
       <div class="row"><span>To</span><b>${esc(endText)}</b></div>
       ${this.world.rules.money ? `<div class="row"><span>Cost${plan.trees ? ` (clears ${plan.trees} trees)` : ''}</span><b>${money(plan.cost)}</b></div>
       <div class="row"><span>Grooming</span><b>${money(GROOMING[1].cost(r.length))}/day</b></div>` : ''}
       ${this.affordNote(plan.cost)}`,
      [
        { label: 'Cancel', kind: 'ghost', onClick: () => this.clearDraft() },
        { label: 'Undo', kind: 'ghost', onClick: () => this.undoStroke() },
        { label: this.world.rules.money ? `Build ${money(plan.cost)}` : 'Build trail', kind: 'primary', onClick: () => this.confirmTrail() },
      ],
      { closable: false },
    );
  }

  /** While drawing near a screen edge, scroll the camera so long trails fit. */
  edgeScroll(dt) {
    if (!this.drawing || !this.pointer) return;
    // Only after this stroke has really moved, so resuming near an edge doesn't scroll at once.
    const st = this.strokeStart;
    if (st && Math.hypot(this.pointer.x - st.x, this.pointer.y - st.y) < 40) return;
    const margin = 56;
    const { x, y } = this.pointer;
    const w = window.innerWidth;
    const h = window.innerHeight;
    let dx = 0;
    let dy = 0;
    if (x < margin) dx = -(margin - x) / margin;
    if (x > w - margin) dx = (x - (w - margin)) / margin;
    if (y < margin + 50) dy = -(margin + 50 - y) / margin;
    if (y > h - margin - 90) dy = (y - (h - margin - 90)) / margin;
    if (!dx && !dy) {
      this.edgePush = 0;
      return;
    }
    // Ease in over about half a second instead of lurching.
    this.edgePush = Math.min(1, (this.edgePush || 0) + dt * 2);
    const speed = 360 * dt * this.edgePush; // pixels per second at full push
    const cx = w / 2;
    const cy = h / 2;
    this.onPan(cx + dx * speed, cy + dy * speed, cx, cy);
    this.onDragMove(x, y);
  }

  cancelDrawing() {
    this.clearDraft();
  }

  cancelPending() {
    this.pending = null;
    this.liftStart = null;
    this.overlays.clear();
    this.hud.hideCard();
    this.updateHint();
  }

  confirmTrail() {
    if (!this.pending || this.pending.kind !== 'trail') return;
    const result = this.world.addTrail(this.pending.raw);
    if (!result.ok) return this.hud.toast(result.error, 'error');
    this.clearDraft();
    this.hud.toast(`${result.trail.name} is open!`, 'good');
    this.updateHint();
  }

  liftTap(sx, sy) {
    if (this.pending) return;
    const p = this.groundAt(sx, sy);
    if (!p) return;
    if (!this.liftStart) {
      this.liftStart = p;
      this.overlays.showLiftStart(p);
      this.updateHint();
      return;
    }
    const a = this.liftStart;
    const plan = this.world.planLift(a, p);
    this.overlays.showLift(plan, a, p);
    if (!plan.ok) {
      this.hud.toast(plan.error, 'error');
      setTimeout(() => {
        if (this.liftStart === a && !this.pending) this.overlays.showLiftStart(a);
      }, 1200);
      return;
    }
    const lift = plan.lift;
    const inValley = this.world.terrain.isBaseArea(lift.bottom.x, lift.bottom.z);
    this.pending = { kind: 'lift', a, b: p };
    this.hud.showCard(
      `<h2>New double chairlift</h2>
       <div class="sub">Two seats per chair · upgrade it later for more</div>
       <div class="stats">
         <div class="stat"><b>${m(lift.length)}</b><span>Length</span></div>
         <div class="stat"><b>${m(lift.vertical)}</b><span>Vertical</span></div>
         <div class="stat"><b>${Math.round(lift.rideSeconds * this.world.minutesPerSecond)} min</b><span>Ride</span></div>
       </div>
       <div class="row"><span>Towers</span><b>${lift.towers.length - 2}</b></div>
       ${this.world.rules.money ? `<div class="row"><span>Cost${plan.winterPremium ? ' (winter price)' : ''}</span><b>${money(plan.cost)}</b></div>
       <div class="row"><span>Upkeep</span><b>${money(plan.upkeep)}/day</b></div>
       ${plan.winterPremium ? `<div class="sub">Building in the snow costs ${Math.round((WINTER_BUILD_PREMIUM - 1) * 100)}% more. In summer it’s ${money(Math.round(plan.cost / WINTER_BUILD_PREMIUM / 100) * 100)}.</div>` : ''}` : ''}
       ${inValley ? '' : '<div class="warn">This bottom station is outside the shaded base area, so guests can’t walk to it. Skiers will only reach it by a trail that ends there.</div>'}
       ${this.affordNote(plan.cost)}`,
      [
        { label: 'Cancel', kind: 'ghost', onClick: () => this.cancelPending() },
        { label: this.world.rules.money ? `Build ${money(plan.cost)}` : 'Build lift', kind: 'primary', onClick: () => this.confirmLift() },
      ],
      { closable: false },
    );
  }

  confirmLift() {
    if (!this.pending || this.pending.kind !== 'lift') return;
    const result = this.world.addLift(this.pending.a, this.pending.b);
    if (!result.ok) return this.hud.toast(result.error, 'error');
    this.cancelPending();
    this.hud.toast(`${result.lift.name} is built! Now draw a trail from its top.`, 'good', 3500);
    // Guide new players straight into trail drawing.
    if (this.world.trails.size === 0) this.setMode('trail');
  }

  // ---------------------------------------------------------------- lift stops

  /** Start placing another station on a lift. */
  startExtend(liftId) {
    const lift = this.world.lifts.get(liftId);
    if (!lift) return;
    this.setMode('extend');
    this.extendId = liftId;
    this.overlays.showExtendGuide(lift);
    this.network.setHighlight({ kind: 'lift', id: liftId });
    this.updateHint();
  }

  extendTap(sx, sy) {
    if (this.pending) return;
    const w = this.world;
    const lift = w.lifts.get(this.extendId);
    if (!lift) return this.setMode('explore');
    const p = this.groundAt(sx, sy);
    if (!p) return;
    const ext = w.planExtension(lift.id, p);
    if (!ext.ok) {
      this.hud.toast(ext.error, 'error');
      if (ext.code === 'max') this.setMode('explore');
      return;
    }
    const g = ext.geometry;
    this.overlays.showLift({ ok: true, lift: g }, g.bottom, g.top);
    this.pending = { kind: 'extend', liftId: lift.id, p };
    const stations = (lift.stops || []).length + 3;
    const paid = w.rules.money;
    this.hud.showCard(
      `<h2>New ${ext.up ? 'top' : 'bottom'} station for ${esc(lift.name)}</h2>
       <div class="sub">The old ${ext.up ? 'top' : 'bottom'} becomes a mid-station: skiers can get on and off there.</div>
       <div class="stats">
         <div class="stat"><b>+${m(ext.added)}</b><span>Longer</span></div>
         <div class="stat"><b>${m(g.vertical)}</b><span>Vertical</span></div>
         <div class="stat"><b>${stations}</b><span>Stations</span></div>
       </div>
       ${paid ? `<div class="row"><span>Cost${ext.winterPremium ? ' (winter price)' : ''}</span><b>${money(ext.cost)}</b></div>
       <div class="row"><span>Upkeep</span><b>+${money(ext.upkeep)}/day</b></div>
       <div class="sub">A new stop costs more than a separate lift of the same length, but guests keep one line and one ride.${ext.winterPremium ? ` Building in the snow adds ${Math.round((WINTER_BUILD_PREMIUM - 1) * 100)}%.` : ''}</div>` : ''}
       ${!w.inSummer ? '<div class="warn">The lift closes for the rest of today while crews re-string the cable.</div>' : ''}
       ${this.affordNote(ext.cost)}`,
      [
        { label: 'Cancel', kind: 'ghost', onClick: () => this.cancelExtend() },
        { label: paid ? `Build ${money(ext.cost)}` : 'Build station', kind: 'primary', onClick: () => this.confirmExtend() },
      ],
      { closable: false },
    );
  }

  /** Back to tapping the line (stay in extend mode). */
  cancelExtend() {
    this.pending = null;
    this.hud.hideCard();
    const lift = this.world.lifts.get(this.extendId);
    if (lift) this.overlays.showExtendGuide(lift);
    else this.setMode('explore');
  }

  confirmExtend() {
    const pend = this.pending;
    if (!pend || pend.kind !== 'extend') return;
    const res = this.world.extendLift(pend.liftId, pend.p);
    if (!res.ok) return this.hud.toast(res.error, 'error');
    const lift = res.lift;
    this.setMode('explore');
    this.hud.toast(
      `${lift.name} now has ${lift.stops.length + 2} stations.${this.world.liftTopOptions(lift.id).length ? '' : ' Draw a trail from its new top.'}`,
      'good',
      3600,
    );
    this.select({ kind: 'lift', id: lift.id });
  }

  // ---------------------------------------------------------------- selection

  selectAt(sx, sy, removing = false) {
    if (!removing) {
      // Tapping right on the lodge building opens the lodge, even with guests milling around it.
      const lodge = this.world.terrain.base.lodge;
      const size = [2.6, 4.2, 7][this.world.lodge.tier];
      const c = this.view.worldToScreen(lodge.x, lodge.y + size * 0.6, lodge.z);
      const edge = this.view.worldToScreen(lodge.x + size, lodge.y + size * 0.6, lodge.z - size);
      if (Math.hypot(sx - c.x, sy - c.y) < Math.hypot(edge.x - c.x, edge.y - c.y)) return this.select({ kind: 'lodge' });
    }
    const building = this.buildingAtScreen(sx, sy);
    if (building) return this.select({ kind: 'building', id: building.id }, removing);
    if (!removing) {
      const skier = this.skiersView.pick(this.view, sx, sy);
      if (skier) return this.select({ kind: 'skier', id: skier.id });
    }
    const p = this.groundAt(sx, sy);
    const hit = p ? this.featureAt(p) : null;
    if (hit) return this.select(hit, removing);
    this.clearSelection();
  }

  featureAt(p) {
    let best = null;
    const consider = (d, sel) => {
      if (!best || d < best.d) best = { d, sel };
    };
    for (const lift of this.world.lifts.values()) {
      for (const st of [lift.bottom, ...(lift.stops || []), lift.top]) {
        const d = Math.hypot(p.x - st.x, p.z - st.z);
        if (d < 4) consider(d - 1, { kind: 'lift', id: lift.id });
      }
      const dx = p.x - lift.bottom.x;
      const dz = p.z - lift.bottom.z;
      const along = dx * lift.dirX + dz * lift.dirZ;
      const across = Math.abs(-dx * lift.dirZ + dz * lift.dirX);
      if (along > 0 && along < lift.length && across < 2.5) consider(across, { kind: 'lift', id: lift.id });
    }
    for (const trail of this.world.trails.values()) {
      const c = closestOnPath(trail.path, p.x, p.z);
      if (c.dist < trail.width / 2 + 1.2) consider(c.dist, { kind: 'trail', id: trail.id });
    }
    for (const b of this.world.town.values()) {
      const spec = BUILDINGS[b.type];
      const c = toUV(b.x, b.z);
      const q = toUV(p.x, p.z);
      if (Math.abs(q.u - c.u) < spec.d / 2 + 0.5 && Math.abs(q.v - c.v) < spec.w / 2 + 0.5) consider(-0.5, { kind: 'building', id: b.id });
    }
    const t = this.world.terrain;
    if (inLot(lotRect(t, this.world.parking.tier, 0.5), p)) consider(-0.4, { kind: 'parking' });
    if (inLot(officeRect(t.base.office, 0.8), p)) consider(-0.45, { kind: 'office' });
    const onPath = pathAt(this.world, p, 1.3);
    if (onPath) consider(onPath.d + 0.2, { kind: 'path', id: onPath.path.id });
    const stop = busStop(t);
    if (Math.hypot(p.x - stop.x, p.z - stop.z) < 2.5 && Object.keys(this.world.buses).length) consider(-0.4, { kind: 'parking' });
    const lodge = this.world.terrain.base.lodge;
    const reach = [4, 6, 10][this.world.lodge.tier];
    const dl = Math.hypot(p.x - lodge.x, p.z - lodge.z);
    if (dl < reach) consider(dl - reach, { kind: 'lodge' });
    return best ? best.sel : null;
  }

  /** A town building under a screen point: buildings stand tall, so test their middle on screen. */
  buildingAtScreen(sx, sy) {
    let best = null;
    for (const b of this.world.town.values()) {
      const spec = BUILDINGS[b.type];
      const r = Math.min(spec.w, spec.d) * 0.45;
      const c = this.view.worldToScreen(b.x, b.y + 2.2, b.z);
      const e = this.view.worldToScreen(b.x + r, b.y + 2.2, b.z - r);
      const d = Math.hypot(sx - c.x, sy - c.y);
      if (d < Math.hypot(e.x - c.x, e.y - c.y) && (!best || d < best.d)) best = { d, b };
    }
    return best?.b || null;
  }

  select(sel, removing = false) {
    this.selection = sel;
    this.follow = false;
    this.network.setHighlight(sel.kind === 'lift' || sel.kind === 'trail' ? sel : null);
    if (removing) {
      if (sel.kind === 'lodge' || sel.kind === 'parking' || sel.kind === 'office') return this.clearSelection();
      return this.showRemoveCard(sel);
    }
    this.showInfoCard(true);
  }

  clearSelection() {
    this.selection = null;
    this.follow = false;
    this.network?.setHighlight(null);
    if (!this.pending) this.hud.hideCard();
  }

  showRemoveCard(sel) {
    const w = this.world;
    const thing =
      sel.kind === 'lift' ? w.lifts.get(sel.id) : sel.kind === 'building' ? w.town.get(sel.id) : sel.kind === 'path' ? w.paths.get(sel.id) : w.trails.get(sel.id);
    if (!thing) return;
    const refund = Math.round((thing.buildCost || 0) * REMOVE_REFUND);
    let what = 'Skiers on it will walk back to the base.';
    if (sel.kind === 'path') what = 'Buildings that only this path reaches will close.';
    if (sel.kind === 'building') {
      const spec = BUILDINGS[thing.type];
      what = spec.beds ? `${spec.beds} staff lose their beds.` : 'Guests inside head back out.';
    }
    this.hud.showCard(
      `<h2>Remove ${esc(thing.name || 'this walking path')}?</h2><div class="sub">${what}${this.world.rules.money ? ` You get ${money(refund)} back from salvage.` : ''}</div>`,
      [
        { label: 'Keep it', kind: 'ghost', onClick: () => this.clearSelection() },
        {
          label: 'Remove',
          kind: 'danger',
          onClick: () => {
            if (sel.kind === 'lift') this.world.removeLift(sel.id);
            else if (sel.kind === 'building') this.world.removeBuilding(sel.id);
            else if (sel.kind === 'path') this.world.removePath(sel.id);
            else this.world.removeTrail(sel.id);
            this.clearSelection();
            this.hud.toast(`${thing.name || 'Path'} removed.`);
            this.updateHint();
          },
        },
      ],
    );
  }

  /** Build (or refresh) the info card for the current selection. */
  showInfoCard(fresh = false) {
    const sel = this.selection;
    if (!sel) return;
    let body = null;
    let buttons = [];
    if (sel.kind === 'skier') {
      const skier = this.world.skiers.get(sel.id);
      if (!skier) {
        this.clearSelection();
        return;
      }
      body = this.skierCard(skier);
      buttons = [
        {
          label: this.follow ? 'Stop following' : 'Follow',
          kind: this.follow ? 'ghost' : 'primary',
          onClick: () => {
            this.follow = !this.follow;
            if (this.follow && this.view.zoom < 3) this.view.setZoom(3.2);
            this.showInfoCard(true);
          },
        },
      ];
    } else if (sel.kind === 'trail') {
      const trail = this.world.trails.get(sel.id);
      if (!trail) return this.clearSelection();
      body = this.trailCard(trail);
    } else if (sel.kind === 'lift') {
      const lift = this.world.lifts.get(sel.id);
      if (!lift) return this.clearSelection();
      body = this.liftCard(lift);
    } else if (sel.kind === 'lodge') {
      body = this.lodgeCard();
    } else if (sel.kind === 'parking') {
      body = this.parkingCard();
    } else if (sel.kind === 'office') {
      body = this.officeCard();
    } else if (sel.kind === 'path') {
      const path = this.world.paths.get(sel.id);
      if (!path) return this.clearSelection();
      body = `<h2>Walking path</h2><div class="sub">${m(path.length)} · Guests walk to town buildings along paths. Remove it with the Remove tool.</div>`;
    } else if (sel.kind === 'building') {
      const b = this.world.town.get(sel.id);
      if (!b) return this.clearSelection();
      body = this.buildingCard(b);
    }
    if (fresh) this.hud.showCard(body, buttons, { actions: this.actionsFor(sel), rename: sel.kind === 'path' ? null : () => this.renameSelection() });
    else this.hud.updateCardBody(body);
  }

  // ---------------------------------------------------------------- upgrades

  /** A price, or "Free" in free play. */
  price(n) {
    return this.world.rules.money ? money(n) : 'Free';
  }

  /** A "$X/day" running cost, or nothing in free play. */
  perDay(n) {
    return this.world.rules.money ? `${money(n)}/day` : '';
  }

  affordNote(cost) {
    if (!this.world.rules.money || this.world.cash >= cost) return '';
    return `<div class="warn">You have ${money(this.world.cash)}. You need ${money(cost - this.world.cash)} more.</div>`;
  }

  /** The upgrade section of a card. Rebuilt only after something is bought. */
  actionsFor(sel) {
    if (sel.kind === 'skier') return '';
    if (sel.kind === 'building') return this.buildingActions(sel);
    if (sel.kind === 'path') return '';
    if (sel.kind === 'office') {
      return `<div class="upgrade"><div class="what"><b>Lift ticket</b><small>${this.world.rules.money ? `${money(this.world.ticketPrice)} a day. ` : ''}Set every price in the Prices tab.</small></div>
        <button class="buy" data-act="open-prices">Prices</button></div>`;
    }
    const w = this.world;
    let html = '';
    if (sel.kind === 'trail') {
      const trail = w.trails.get(sel.id);
      if (!trail) return '';
      html += this.avyActionsHtml(trail);
      html += '<div class="section-title">Grooming</div><div class="segmented">';
      GROOMING.forEach((g, i) => {
        const lock = groomingLock(w, i);
        const cost = g.cost(trail.length);
        html += `<button data-act="groom" data-level="${i}" class="${trail.grooming === i ? 'on' : ''}" ${lock ? 'disabled' : ''} title="${esc(lock || '')}">
          ${esc(g.name)}<small>${lock ? ICONS.lock : ''}${cost && w.rules.money ? `${money(cost)}/day` : i === 0 ? 'Never' : i === 1 ? 'Every other' : 'Every night'}</small></button>`;
      });
      html += '</div>';
      const lock = groomingLock(w, 2);
      if (lock) html += `<div class="sub" style="margin:6px 0 0">Nightly grooming: ${esc(lock)}</div>`;
      else html += `<div class="sub" style="margin:6px 0 0">${esc(groomingNote(trail.grooming))}. Grooming smooths out moguls and ice overnight.</div>`;
      if (trail.snowmaking) {
        const on = trail.snowOn !== false;
        html += `<div class="section-title">Snowmaking</div><div class="segmented">
          <button data-act="snow-guns" data-on="1" class="${on ? 'on' : ''}">Auto<small>${w.rules.money ? `${money(snowmakingNightCost(trail.length))}/night` : 'Cold nights'}</small></button>
          <button data-act="snow-guns" data-on="0" class="${on ? '' : 'on'}">Off<small>Save water</small></button></div>
          <div class="sub" style="margin:6px 0 0">The guns run on nights colder than ${SNOWMAKING_TEMP}°C until the trail has ${SNOWMAKING_TARGET} cm.</div>`;
      }
    }
    const target = sel.kind === 'lodge' ? { kind: 'lodge' } : { kind: sel.kind, id: sel.id };
    if (sel.kind === 'lift') html += this.stopActionHtml(w.lifts.get(sel.id));
    const options = upgradeOptions(w, target);
    if (options.length) {
      html += `<div class="section-title">Upgrades</div>`;
      for (const o of options) {
        const short = !o.locked && w.rules.money && w.cash < o.cost && w.rules.broke !== 'debt';
        const note = o.locked
          ? `<small class="lock">${ICONS.lock}${esc(o.locked)}</small>`
          : `<small>${esc(o.detail)}${o.upkeep > 0 && w.rules.money ? ` +${money(o.upkeep)}/day upkeep.` : ''} ${o.instant ? '' : o.keepsOpen ? (w.inSummer ? 'Ready at the end of the month.' : 'Ready tomorrow.') : 'Closes it for the rest of today.'}</small>`;
        html += `<div class="upgrade"><div class="what"><b>${esc(o.label)}</b>${note}</div>
          <button class="buy" data-act="buy" data-opt="${esc(o.id)}" ${o.locked || short ? 'disabled' : ''}>${w.rules.money ? money(o.cost) : 'Build'}</button></div>`;
      }
    } else if (sel.kind === 'lift' || sel.kind === 'lodge' || sel.kind === 'parking') {
      html += `<div class="good-note">${ICONS.check}<span>Fully upgraded.</span></div>`;
    }
    if (sel.kind === 'parking') html += this.busLinesHtml();
    if (w.rules.money && (sel.kind === 'lodge' || sel.kind === 'parking')) {
      html = `<div class="section-title">${sel.kind === 'lodge' ? 'Lunch price' : 'Parking fee'}</div>${this.priceRow(sel.kind === 'lodge' ? 'lunch' : 'parking', true)}${html}`;
    }
    return html;
  }

  /** Avalanche control choices for a trail closed after a big snowfall. */
  avyActionsHtml(trail) {
    if (trail.avy !== 'closed' && trail.avy !== 'working') return '';
    let html = '<div class="section-title">Avalanche control</div>';
    if (trail.avy === 'working') return html + '<div class="status">Ski patrol is clearing it now.</div>';
    const patrol = hasPatrol(this.world);
    html += `<div class="upgrade"><div class="what"><b>Clear this one first</b><small>${patrol ? 'Patrol does this trail before the others.' : 'Nobody is on ski patrol: hire a patroller in the Staff tab.'}</small></div>
      <button class="buy" data-act="avy-first" ${patrol ? '' : 'disabled'}>First</button></div>
      <div class="upgrade"><div class="what"><b>Open without control</b><small>Guests can ski it right away, but it may slide while they’re on it. An avalanche hurts guests and your reputation.</small></div>
      <button class="buy" data-act="avy-open">Risk it</button></div>`;
    return html;
  }

  /** "Add another stop" for a lift card. */
  stopActionHtml(lift) {
    if (!lift) return '';
    const w = this.world;
    const n = (lift.stops || []).length;
    if (n >= MAX_STOPS) {
      return `<div class="section-title">Stations</div><div class="good-note">${ICONS.check}<span>${n + 2} stations: as many as a lift can have.</span></div>`;
    }
    return `<div class="section-title">Stations</div>
      <div class="upgrade"><div class="what"><b>Add another stop</b><small>Carry the lift higher or lower. The old end becomes a mid-station where skiers get on and off.
      ${w.rules.money ? `From ${money(extensionCost(10, lift.type))}: more per metre than a new lift.` : ''}</small></div>
      <button class="buy" data-act="extend">Place</button></div>`;
  }

  onAction(act, data, el) {
    const w = this.world;
    const sel = this.selection;
    if (act === 'groom' && sel?.kind === 'trail') {
      const trail = w.trails.get(sel.id);
      const res = trail && setGrooming(w, trail, Number(data.level));
      if (res && !res.ok) return this.hud.toast(res.error, 'error');
      this.hud.setCardActions(this.actionsFor(sel));
      this.showInfoCard(false);
      return;
    }
    if (act === 'snow-guns' && sel?.kind === 'trail') {
      const trail = w.trails.get(sel.id);
      if (trail) trail.snowOn = data.on === '1';
      this.hud.setCardActions(this.actionsFor(sel));
      this.showInfoCard(false);
      return;
    }
    if (act === 'buy' && sel) {
      if (!this.confirmTap(el)) return;
      const target = sel.kind === 'lodge' ? { kind: 'lodge' } : { kind: sel.kind, id: sel.id };
      const res = buyUpgrade(w, target, data.opt);
      if (!res.ok) return this.hud.toast(res.error, 'error');
      this.hud.toast(res.instant ? 'Done! It’s ready now.' : w.inSummer ? 'Upgrade bought! The work finishes at the end of the month.' : 'Upgrade bought! The work is done overnight.', 'good');
      this.hud.setCardActions(this.actionsFor(sel));
      this.showInfoCard(false);
      return;
    }
    if (act === 'tab') {
      this.resortTab = data.tab;
      return this.refreshResort();
    }
    if (act === 'price') {
      w.ticketPrice = Math.max(10, Math.min(150, w.ticketPrice + Number(data.step)));
      return this.refreshResort();
    }
    if (act === 'set-price') {
      stepPrice(w, data.key, Number(data.step));
      this.refreshResort();
      if (sel && ['building', 'lodge', 'parking'].includes(sel.kind)) {
        this.hud.setCardActions(this.actionsFor(sel));
        this.showInfoCard(false);
      }
      return;
    }
    if (act === 'pass-price') {
      w.passPrice = Math.max(50, Math.min(1500, w.passPrice + Number(data.step)));
      return this.refreshResort();
    }
    if (act === 'play') {
      w.speed = 1;
      this.hud.update(w);
      this.updateHint();
      return;
    }
    if (act === 'extend' && sel?.kind === 'lift') return this.startExtend(sel.id);
    if (act === 'move-building' && sel?.kind === 'building') return this.startMove(sel.id);
    if (act === 'move-cancel') return this.endMove();
    if (act === 'town-picker') return this.showTownPicker();
    if (act === 'draw-path') {
      if (this.resortOpen) this.closeResort();
      this.setMode('town');
      this.placing = 'path';
      this.hud.hideCard();
      this.updateHint();
      return;
    }
    if (act === 'avy-first' && sel?.kind === 'trail') {
      const trail = w.trails.get(sel.id);
      if (trail) controlFirst(w, trail);
      this.hud.toast(`Patrol will do ${trail?.name || 'this trail'} next.`, 'good');
      return this.showInfoCard(false);
    }
    if (act === 'avy-open' && sel?.kind === 'trail') {
      if (!this.confirmTap(el)) return;
      const trail = w.trails.get(sel.id);
      const res = trail ? openUncontrolled(w, trail) : { ok: false, error: 'No trail.' };
      if (!res.ok) return this.hud.toast(res.error, 'error');
      this.hud.setCardActions(this.actionsFor(sel));
      return this.showInfoCard(false);
    }
    if (act === 'night-on') {
      w.night.on = data.on === '1';
      w.revision += 1;
      return this.refreshResort();
    }
    if (act === 'night-price') {
      w.night.price = Math.max(5, Math.min(150, w.night.price + Number(data.step)));
      return this.refreshResort();
    }
    if (act === 'road-undo') return this.roadUndo();
    if (act === 'road-done') return this.finishRoad(this.roadPts);
    if (act === 'road-auto') {
      this.overlays.showRoad(this.roadSuggest.road, []);
      this.hud.showCard(`<h2>Use this road?</h2><div class="sub">The road the surveyors suggest, out to the nearest corner of the map. It can’t be moved later.</div>`, [
        { label: 'Draw my own', kind: 'ghost', onClick: () => { this.hud.hideCard(); this.drawRoad(); } },
        { label: 'Build the road', kind: 'primary', onClick: () => this.finishRoad(null) },
      ]);
      return;
    }
    if (act === 'path-done') {
      this.pathStart = null;
      this.pathPlan = null;
      this.overlays.clear();
      return this.showTownPicker();
    }
    if (act === 'open-prices') {
      this.resortTab = 'prices';
      this.clearSelection();
      return this.openResort();
    }
    if (act === 'open-money') {
      this.resortTab = 'money';
      this.clearSelection();
      return this.openResort();
    }
    if (act === 'open-parking') {
      if (this.mode !== 'explore') this.setMode('explore');
      return this.select({ kind: 'parking' });
    }
    if (act === 'bus-buy') {
      if (!this.confirmTap(el)) return;
      const res = buyBusLine(w, data.id);
      if (!res.ok) return this.hud.toast(res.error, 'error');
      this.hud.toast(`${BUS_LINES[data.id].name} is running! ${w.inSummer ? 'The first bus comes on opening day.' : 'Buses arrive from tomorrow morning.'}`, 'good', 3600);
      if (sel) {
        this.hud.setCardActions(this.actionsFor(sel));
        this.showInfoCard(false);
      }
      return;
    }
    if (act === 'bus-run') {
      setBusLine(w, data.id, data.on === '1');
      if (sel) {
        this.hud.setCardActions(this.actionsFor(sel));
        this.showInfoCard(false);
      }
      return;
    }
    if (act === 'pick-building') {
      this.placing = data.type;
      this.moving = null;
      this.lotDraft = null;
      this.pathPlan = null;
      this.pathStart = null;
      this.hud.hideCard();
      this.overlays.clear();
      this.updateHint();
      return;
    }
    if (act === 'open-staff') {
      this.resortTab = 'staff';
      if (this.resortOpen) return this.refreshResort();
      this.clearSelection();
      return this.openResort();
    }
    if (act === 'go-town') {
      if (this.resortOpen) this.closeResort();
      return this.setMode('town');
    }
    if (act === 'hire') {
      const before = housingReport(w);
      const res = hire(w, data.role);
      if (!res.ok) return this.hud.toast(res.error, 'error');
      const after = housingReport(w);
      if (after.unhoused.length && !before.needed) this.hud.toast(`With ${after.staff} staff, everyone needs a bed in town now. Build a staff cabin or dorm.`, 'error', 4200);
      else if (after.unhoused.length > before.unhoused.length) this.hud.toast(`${res.person.name} has no bed in town yet.`, 'error');
      else this.hud.toast(`${res.person.name} joins the team.`, 'good');
      return this.refreshResort();
    }
    if (act === 'fire') {
      const res = fire(w, data.role);
      if (!res.ok) return this.hud.toast(res.error, 'error');
      this.hud.toast(`${res.person.name} has moved on.`);
      return this.refreshResort();
    }
    if (act === 'rename-staff') {
      const person = w.staff.list.find((p) => p.id === Number(data.id));
      if (!person) return;
      const keep = this.resortPrevSpeed;
      this.resortOpen = false;
      this.hud.hideModal();
      return this.renameDialog({ kind: 'staff', id: person.id }, person.name, () => {
        this.openResort();
        this.resortPrevSpeed = keep;
      });
    }
    if (act === 'extend-cancel') return this.setMode('explore');
    if (act === 'skip-summer') {
      if (!w.inSummer || w.phase !== 'running') return;
      this.clearSelection();
      w.skipSummer();
      return;
    }
    if (act === 'menu-rename') return this.renameDialog({ kind: 'resort' }, w.resortName, () => this.openMenu());
    if (act === 'menu-help') return this.showHelp();
    if (act === 'menu-pause-summer') {
      w.rules.pauseSummer = w.rules.pauseSummer === false;
      el.textContent = `Pause when summer starts: ${w.rules.pauseSummer ? 'On' : 'Off'}`;
      return;
    }
    if (act === 'menu-title') return this.goToTitle();
    if (act === 'menu-save') {
      this.hud.hideModal();
      this.world.speed = this.menuResumeSpeed ?? 0;
      return this.saveGame();
    }
    if (act === 'research') {
      if (!this.confirmTap(el)) return;
      const res = startResearch(w, data.id);
      if (!res.ok) return this.hud.toast(res.error, 'error');
      this.hud.toast(w.inSummer ? 'Research started. Each summer month counts as a day.' : 'Research started. It finishes at the end of a day.', 'good');
      return this.refreshResort();
    }
  }

  /** Spending buttons need two taps: the first turns the button into "Confirm". */
  confirmTap(el) {
    if (el.classList.contains('confirm')) return true;
    for (const b of document.querySelectorAll('#ui .buy.confirm')) {
      b.classList.remove('confirm');
      b.textContent = b.dataset.label;
    }
    el.dataset.label = el.textContent;
    el.classList.add('confirm');
    el.textContent = 'Confirm';
    clearTimeout(this.confirmTimer);
    this.confirmTimer = setTimeout(() => {
      if (el.isConnected && el.classList.contains('confirm')) {
        el.classList.remove('confirm');
        el.textContent = el.dataset.label;
      }
    }, 3500);
    return false;
  }

  skierCard(skier) {
    const s = skierSummary(skier);
    const lvl = skillLevelIndex(s.skill);
    const lo = lvl === 0 ? 0 : SKILL_LEVELS[lvl].min;
    const hi = lvl < SKILL_LEVELS.length - 1 ? SKILL_LEVELS[lvl + 1].min : 4.6;
    const progress = Math.max(0, Math.min(1, (s.skill - lo) / (hi - lo)));
    const next = lvl < SKILL_LEVELS.length - 1 ? `to ${SKILL_LEVELS[lvl + 1].name}` : 'maxed out';
    const visit = s.visits === 1 ? 'First visit' : `Visit #${s.visits}`;
    const improved = s.improved > 0.005 ? ` <span class="up">+${Math.round(s.improved * 100)}</span>` : '';
    const kmh = skier.state === 'skiing' ? Math.round(skier.speed * 12) : 0;
    const meter = (label, value, color) =>
      `<div class="meter"><span>${esc(label)}</span><div class="bar"><i style="width:${Math.max(0, Math.min(100, value))}%;background:${color}"></i></div></div>`;
    return `<h2><i class="swatch" style="background:${skier.guest.jacket}"></i>${esc(s.name)}<span class="badge">${esc(s.level)}${improved}</span></h2>
      <div class="sub">${esc(visit)} · ${esc(PREFERENCE_TEXT[s.preference] || '')}</div>
      <div class="meters">
        ${meter(next.replace(/^to /, 'Next: '), progress * 100, '#2c6bd6')}
        ${meter(`Mood: ${moodWord(s.mood)}`, s.mood, moodColor(s.mood))}
        ${meter('Energy', s.energy, '#4d4a57')}
      </div>
      <div class="doing">${esc(describeSkier(this.world, skier))}</div>
      <div class="sub">${s.runs} runs today · ${s.falls} falls${kmh ? ` · ${kmh} km/h` : ''}</div>
      <ul class="thoughts">${skier.thoughts.slice(0, 2).map((t) => `<li>“${esc(t)}”</li>`).join('')}</ul>`;
  }

  describeAttach(att, which) {
    const w = this.world;
    if (att.kind === 'lift') {
      const l = w.lifts.get(att.liftId);
      return l ? (which === 'start' ? `Top of ${l.name}` : `Bottom of ${l.name}`) : 'Nothing';
    }
    if (att.kind === 'trail') {
      const t = w.trails.get(att.trailId);
      return t ? (which === 'start' ? `Branches off ${t.name}` : `Joins ${t.name}`) : 'Nothing';
    }
    if (att.kind === 'base') return 'The base area';
    return which === 'start' ? 'Nowhere (unreachable)' : 'Dead end';
  }

  trailCard(trail) {
    const d = DIFFICULTIES[trail.difficulty];
    const warnings = [];
    if (trail.end.kind === 'none') warnings.push('Dead end: skiers have to walk out from the bottom.');
    if (trail.start.kind === 'none') warnings.push('Nothing leads to the top of this trail, so nobody can reach it.');
    const exits = this.world.network.exits.get(trail.id) || [];
    return `<h2>${sym(trail.difficulty)} ${esc(trail.name)}</h2>
      <div class="sub">${esc(d.name)} · ${esc(d.label)}</div>
      <div class="stats">
        <div class="stat"><b>${m(trail.length)}</b><span>Length</span></div>
        <div class="stat"><b>${m(trail.vertical)}</b><span>Vertical</span></div>
        <div class="stat"><b>${Math.round(trail.maxSlope)}°</b><span>Steepest</span></div>
      </div>
      <div class="row"><span>Average pitch</span><b>${Math.round(trail.avgSlope)}°</b></div>
      <div class="row"><span>From</span><b>${esc(this.describeAttach(trail.start, 'start'))}</b></div>
      <div class="row"><span>To</span><b>${esc(this.describeAttach(trail.end, 'end'))}</b></div>
      <div class="row"><span>Branches and lift stops</span><b>${exits.length}</b></div>
      <div class="row"><span>Skiing it now</span><b>${this.world.skiersOnTrail(trail.id)}${trail.crowd > 3 ? ' · crowded!' : ''}</b></div>
      <div class="row"><span>Grooming</span><b>${esc(GROOMING[trail.grooming].name)}${this.world.rules.money ? ` · ${money(trailGroomingCost(trail))}/day` : ''}</b></div>
      ${this.snowRows(trail)}
      ${this.avyRows(trail)}
      ${this.trailFeatures(trail)}
      ${trail.pending ? `<div class="status">${this.world.inSummer ? 'Work in progress: done at the end of the month.' : 'Closed today for work. Reopens tomorrow morning.'}</div>` : ''}
      ${warnings.map((w) => `<div class="warn">${esc(w)}</div>`).join('')}`;
  }

  /** Snow on a trail: depth, surface and snowmaking, for its card. */
  snowRows(trail) {
    const w = this.world;
    if (w.inSummer || !w.weather) return '';
    const depth = trailDepth(w, trail);
    const surface = trailSurface(w, trail);
    const made = Math.round(trail.made || 0);
    let guns = '';
    if (trail.snowmaking) {
      const cold = tempAt(w, w.weather.tomorrow?.temp ?? 0, trailSnowY(trail)) <= SNOWMAKING_TEMP;
      const state = trail.snowOn === false ? 'Off' : depth >= SNOWMAKING_TARGET ? 'Standing by: plenty of snow' : cold ? 'Running tonight' : 'Too warm tonight';
      guns = `<div class="row"><span>Snowmaking</span><b>${esc(state)}</b></div>`;
    }
    return `<div class="row"><span>Snow</span><b>${depth} cm${made ? ` · ${made} cm made` : ''}<i class="surface-tag ${trail.snowClosed ? 'closed' : surface}">${trail.snowClosed ? 'Closed' : esc(SURFACES[surface].name)}</i></b></div>
      ${guns}
      ${trail.snowClosed ? `<div class="warn">Closed: under ${CLOSED_CM} cm of snow. It reopens after a snowfall${trail.snowmaking ? ', or once the snow guns have run' : '. Snowmaking (below) can open it on cold nights'}.</div>` : ''}`;
  }

  /** Avalanche terrain: whether this trail closes after big snowfalls, and today's state. */
  avyRows(trail) {
    const w = this.world;
    if (!avalancheProne(w, trail)) return '';
    const state = {
      closed: 'Closed until patrol clears it',
      working: 'Patrol is clearing it now',
      risky: 'Open without control!',
      slid: 'Closed: it avalanched today',
    }[trail.avy] || (trail.exploders ? 'Remote exploders clear it at 8:30 AM' : `Closes after ${AVY_CM} cm or more of new snow`);
    const warn = trail.avy === 'risky' ? '<div class="warn">Open without avalanche control. It could slide while guests are on it.</div>' : trail.avy === 'slid' ? '<div class="warn">An avalanche came down this trail today. It reopens tomorrow.</div>' : '';
    return `<div class="row"><span>Avalanche terrain</span><b>${esc(state)}</b></div>${warn}`;
  }

  trailFeatures(trail) {
    const f = [];
    if (trail.lights) f.push('Lights');
    if (trail.exploders) f.push('Remote exploders');
    if (trail.wide) f.push('Widened');
    if (trail.nets) f.push('Safety nets');
    if (trail.regrade) f.push(`Regraded −${trail.regrade * 3}°`);
    if (trail.dark) f.push('Unlit: closed for the evening');
    return f.length ? `<div class="row"><span>Improvements</span><b>${esc(f.join(' · '))}</b></div>` : '';
  }

  liftCard(lift) {
    const w = this.world;
    const tops = w.liftTopOptions(lift.id);
    const stops = lift.stops || [];
    const inValley = w.terrain.isBaseArea(lift.bottom.x, lift.bottom.z);
    const wait = w.waitMinutes(lift);
    const warnings = [];
    if (!w.liftHasRuns(lift)) warnings.push('No trails start at the top, so skiers won’t ride it. Draw one with the Trail tool.');
    else if (stops.length && !tops.length) warnings.push('No trails start at the new top yet: riders get off at the mid-station. Draw one from the top.');
    const midRows = stops
      .map((st, k) => {
        const n = w.liftStopOptions(lift.id, k).length;
        const q = st.queue.length;
        return `<div class="row"><span>Mid-station ${stops.length > 1 ? k + 1 : ''}</span><b>${n} trail${n === 1 ? '' : 's'}${q ? ` · ${q} in line` : ''}</b></div>`;
      })
      .join('');
    if (!inValley) warnings.push('The bottom station is outside the base area, so skiers can only reach it by a trail that ends there.');
    const spec = LIFT_TYPES[lift.type];
    return `<h2>${esc(lift.name)}</h2>
      <div class="sub">${esc(spec.name)} · ${spec.seats} per ${spec.enclosed ? 'cabin' : 'chair'} · ${lift.capacityPerHour.toLocaleString('en-US')} riders/hour</div>
      <div class="stats">
        <div class="stat"><b>${m(lift.length)}</b><span>Length</span></div>
        <div class="stat"><b>${m(lift.vertical)}</b><span>Vertical</span></div>
        <div class="stat"><b>${Math.round(lift.rideSeconds * this.world.minutesPerSecond)} min</b><span>Ride</span></div>
      </div>
      <div class="row"><span>In line</span><b>${lift.queue.length} ${lift.queue.length ? `· ~${Math.round(wait)} min wait` : ''}</b></div>
      <div class="row"><span>Riding now</span><b>${w.ridersOnLift(lift.id)}</b></div>
      <div class="row"><span>Trails from the top</span><b>${tops.length}</b></div>
      ${midRows}
      ${this.world.rules.money ? `<div class="row"><span>Upkeep</span><b>${money(liftUpkeep(lift))}/day</b></div>` : ''}
      ${lift.hut || lift.lights ? `<div class="row"><span>Extras</span><b>${[lift.hut && 'Patrol hut', lift.lights && 'Lights'].filter(Boolean).join(' · ')}</b></div>` : ''}
      ${lift.dark && w.minutes >= LIFTS_CLOSE ? '<div class="status">Not lit, so it stopped at 4 PM. Put in lights to run it for night skiing.</div>' : ''}
      ${lift.noStaff ? `<div class="warn">No lift operator, so it’s closed. It needs ${1 + stops.length} operator${stops.length ? 's (one per station)' : ''}: hire them in the Staff tab.</div>` : ''}
      ${lift.slow && !lift.noStaff ? '<div class="status">Its operator has no bed in town and works slowly: some chairs go up empty.</div>' : ''}
      ${lift.windHold ? '<div class="status">Wind hold: too windy to run safely. It starts again at noon.</div>' : ''}
      ${lift.pending ? `<div class="status">${this.world.inSummer ? `Becoming a ${esc(LIFT_TYPES[lift.pending].name)} by the end of the month.` : `Closed today for its upgrade. Reopens tomorrow as a ${esc(LIFT_TYPES[lift.pending].name)}.`}</div>` : ''}
      ${warnings.map((x) => `<div class="warn">${esc(x)}</div>`).join('')}`;
  }

  lodgeCard() {
    const w = this.world;
    const tier = LODGE_TIERS[w.lodge.tier];
    let inside = 0;
    for (const s of w.skiers.values()) if (s.state === 'lodge') inside++;
    const full = w.stats.lodgeFull || 0;
    return `<h2>${esc(w.lodge.name || tier.name)}</h2>
      <div class="sub">${w.lodge.name ? `${esc(tier.name)} · ` : ''}Where guests warm up and buy lunch</div>
      <div class="stats">
        <div class="stat"><b>${inside}/${tier.seats}</b><span>Seats used</span></div>
        <div class="stat"><b>${w.stats.lunches || 0}</b><span>Lunches today</span></div>
        <div class="stat"><b>${w.rules.money ? money(priceOf(w, 'lunch')) : tier.mood ? `+${tier.mood}` : '–'}</b><span>${w.rules.money ? 'Per lunch' : 'Mood boost'}</span></div>
      </div>
      ${w.rules.money ? `<div class="row"><span>Upkeep</span><b>${money(tier.upkeep)}/day</b></div>` : ''}
      ${w.lodge.pending != null ? `<div class="status">${w.inSummer ? 'Becoming' : 'Closed today while it becomes'} a ${esc(LODGE_TIERS[w.lodge.pending].name.toLowerCase())}${w.inSummer ? ' by the end of the month' : ''}.</div>` : ''}
      ${w.lodge.noStaff ? `<div class="warn">Closed: the ${esc(tier.name.toLowerCase())} needs ${LODGE_STAFF[w.lodge.tier]} service staff. Hire them in the Staff tab.</div>` : ''}
      ${full ? `<div class="warn">${full} guest${full === 1 ? '' : 's'} couldn’t get a seat today.</div>` : ''}`;
  }

  /** Path drawing: tap a start on the network, then the end of each straight stretch. */
  pathTap(sx, sy) {
    const w = this.world;
    const p = this.groundAt(sx, sy);
    if (!p) return;
    if (!this.pathStart) {
      const start = snapPathPoint(w, p);
      if (start.kind === 'free') return this.hud.toast('Start in the base area (shaded), on a path, or at a building’s door.', 'error');
      this.pathStart = start;
      this.overlays.showPathStart(start);
      this.hud.hideCard();
      this.updateHint();
      return;
    }
    this.planPathEnd(p);
    this.showPathCard();
  }

  /** Plan the stretch from the start ring to p and draw it. */
  planPathEnd(p) {
    const plan = this.world.planPath(this.pathStart, p);
    this.pathPlan = plan;
    this.pathEnd = { x: p.x, z: p.z };
    this.overlays.showPathPlan(plan);
    return plan;
  }

  showPathCard() {
    const w = this.world;
    const plan = this.pathPlan;
    if (!plan) return;
    if (!plan.ok) {
      this.hud.showCard(`<h2>Walking path</h2><div class="warn">${esc(plan.error)}</div><div class="sub">Drag either ring to adjust.</div>`, [
        {
          label: 'Start again',
          kind: 'ghost',
          onClick: () => {
            this.pathStart = null;
            this.pathPlan = null;
            this.overlays.clear();
            this.hud.hideCard();
            this.updateHint();
          },
        },
      ]);
      return;
    }
    const door = plan.b.kind === 'door' ? w.town.get(plan.b.id) : plan.a.kind === 'door' ? w.town.get(plan.a.id) : null;
    this.hud.showCard(
      `<h2>Build this stretch?</h2>
       <div class="row"><span>Length</span><b>${m(plan.length)}</b></div>
       ${w.rules.money ? `<div class="row"><span>Cost</span><b>${money(plan.cost)}</b></div>` : ''}
       <div class="sub">${door ? `Reaches the door of ${esc(door.name)}. ` : ''}Drag either ring to adjust.</div>
       ${this.affordNote(plan.cost)}`,
      [
        {
          label: 'Move the end',
          kind: 'ghost',
          onClick: () => {
            this.hud.hideCard();
            this.pathPlan = null;
            this.overlays.showPathStart(this.pathStart);
          },
        },
        {
          label: w.rules.money ? `Build · ${money(plan.cost)}` : 'Build',
          kind: 'primary',
          onClick: () => {
            const res = w.addPath(plan.a, plan.b);
            if (!res.ok) return this.hud.toast(res.error, 'error');
            this.hud.hideCard();
            this.pathPlan = null;
            const linked = door && w.town.get(door.id)?.connected;
            if (linked) {
              this.hud.toast(`${door.name} is linked up!`, 'good');
              this.pathStart = null;
              this.overlays.clear();
            } else {
              // Keep going from the end of this stretch.
              this.pathStart = snapPathPoint(w, plan.b);
              this.overlays.showPathStart(this.pathStart);
              if (door) this.hud.toast('Path built. Now link it back to the base area.');
            }
            this.updateHint();
          },
        },
      ],
    );
  }

  officeCard() {
    const w = this.world;
    const s = w.stats;
    const sold = Math.max(0, (s.visitors || 0) - (s.passVisits || 0));
    return `<h2>${esc(w.officeName || 'Ticket office')}</h2>
      <div class="sub">${w.officeName ? 'Ticket office · ' : ''}Every guest without a season pass buys a lift ticket here on the way in.</div>
      <div class="stats">
        <div class="stat"><b>${w.inSummer ? '–' : sold}</b><span>Tickets today</span></div>
        <div class="stat"><b>${w.rules.money ? money(w.ticketPrice) : 'Free'}</b><span>Price</span></div>
        <div class="stat"><b>${w.inSummer ? '–' : s.passVisits || 0}</b><span>Pass holders</span></div>
      </div>`;
  }

  parkingCard() {
    const w = this.world;
    const P = w.parking;
    const tier = PARKING_TIERS[P.tier];
    const s = w.stats;
    const cars = Math.ceil((s.cars || 0) / GUESTS_PER_CAR);
    const rows = [];
    rows.push(`<div class="row"><span>Guests it fits</span><b>${parkingCapacity(w)} a day</b></div>`);
    if (w.rules.money && tier.upkeep) rows.push(`<div class="row"><span>Upkeep</span><b>${money(tier.upkeep)}/day</b></div>`);
    if (P.pending != null) rows.push(`<div class="status">Growing into a ${esc(PARKING_TIERS[P.pending].name.toLowerCase())} ${w.inSummer ? 'by the end of the month' : 'overnight'}.</div>`);
    if (s.parkingFull && !w.inSummer) rows.push(`<div class="warn">Full today: ${s.parkingFull} guest${s.parkingFull === 1 ? '' : 's'} turned around and went home.</div>`);
    if (w.inSummer) rows.push('<div class="sub">Quiet in summer: a few hikers’ cars.</div>');
    return `<h2>${esc(P.name || tier.name)}</h2>
      <div class="sub">${P.name ? `${esc(tier.name)} · ` : ''}Where most guests arrive: about ${GUESTS_PER_CAR} to a car, and they stay all day.</div>
      <div class="stats">
        <div class="stat"><b>${tier.spaces}</b><span>Spaces</span></div>
        <div class="stat"><b>${w.inSummer ? '–' : `${Math.min(cars, tier.spaces)}`}</b><span>Cars today</span></div>
        <div class="stat"><b>${w.inSummer ? '–' : s.byBus || 0}</b><span>Came by bus</span></div>
      </div>${rows.join('')}`;
  }

  busLinesHtml() {
    const w = this.world;
    let html = '<div class="section-title">Bus lines</div>';
    for (const id of BUS_ORDER) {
      const L = BUS_LINES[id];
      const owned = w.buses[id];
      const facts = `${L.seats} seats a day · ${Math.round(L.demand * 100)}% more guests${w.rules.money ? ` · ${money(L.daily)} a ski day` : ''}`;
      if (owned) {
        html += `<div class="upgrade"><div class="what"><b>${esc(L.name)}${owned.on ? '' : ' (paused)'}</b><small>${esc(facts)}. ${owned.on ? 'Running.' : 'Paused: no buses, no fee.'}</small></div>
          <button class="buy" data-act="bus-run" data-id="${id}" data-on="${owned.on ? '0' : '1'}">${owned.on ? 'Pause' : 'Run'}</button></div>`;
      } else {
        const lock = busLineLock(w, id);
        const short = !lock && w.rules.money && w.cash < L.cost && w.rules.broke !== 'debt';
        const note = lock ? `<small class="lock">${ICONS.lock}${esc(lock)}</small>` : `<small>${esc(L.blurb)} ${esc(facts)}. Riders need no parking.</small>`;
        html += `<div class="upgrade"><div class="what"><b>${esc(L.name)}</b>${note}</div>
          <button class="buy" data-act="bus-buy" data-id="${id}" ${lock || short ? 'disabled' : ''}>${w.rules.money ? money(L.cost) : 'Start'}</button></div>`;
      }
    }
    return html;
  }

  /** A town building's card. */
  buildingCard(b) {
    const w = this.world;
    const spec = BUILDINGS[b.type];
    const today = b.day === w.day ? b : { guests: 0, earned: 0 };
    let stats = '';
    let rows = '';
    if (spec.beds) {
      const H = housingReport(w);
      stats = `<div class="stat"><b>${spec.beds}</b><span>Beds</span></div>
        <div class="stat"><b>${H.beds}</b><span>Beds in town</span></div>
        <div class="stat"><b>${H.staff}</b><span>Staff</span></div>`;
      rows = H.needed
        ? H.unhoused.length
          ? `<div class="warn">${H.unhoused.length} staff still need a bed. Build more housing.</div>`
          : `<div class="good-note">${ICONS.check}<span>Every member of staff has a bed.</span></div>`
        : `<div class="sub">Your first ${FREE_STAFF} staff live locally. From the third hire on, everyone needs a bed here.</div>`;
    } else if (b.type === 'inn') {
      stats = `<div class="stat"><b>${spec.rooms}</b><span>Rooms</span></div>
        <div class="stat"><b>${w.inSummer ? '–' : w.stats.innGuests || 0}</b><span>Guests tonight</span></div>
        <div class="stat"><b>${w.rules.money ? money(priceOf(w, 'inn')) : '–'}</b><span>Per night</span></div>`;
    } else {
      stats = `<div class="stat"><b>${today.guests || 0}</b><span>${b.type === 'school' ? 'Lessons today' : 'Guests today'}</span></div>
        ${w.rules.money ? `<div class="stat"><b>${money(today.earned || 0)}</b><span>Earned today</span></div>
        <div class="stat"><b>${money(priceOf(w, b.type))}</b><span>Each</span></div>` : ''}`;
      if (spec.seats) rows += `<div class="row"><span>Lunch seats</span><b>${spec.seats}</b></div>`;
    }
    if (b.type === 'school') {
      const n = staffOf(w, 'instructor').length;
      rows += `<div class="row"><span>Instructors</span><b>${n} · ${w.lessonsLeft ?? 0} lessons left today</b></div>`;
      if (!n) rows += '<div class="warn">No instructors yet, so no lessons. Hire them in the Staff tab.</div>';
    }
    if (w.rules.money && PRICE_ITEMS[b.type]) rows += `<div class="row"><span>Price</span><b>${money(priceOf(w, b.type))} · ${esc(priceWord(w, b.type).toLowerCase())} (${money(fairOf(w, b.type))} is fair)</b></div>`;
    if (w.rules.money) rows += `<div class="row"><span>Upkeep</span><b>${money(spec.upkeep)}/day</b></div>`;
    if (spec.staff) {
      rows += `<div class="row"><span>Service staff</span><b>${spec.staff}</b></div>`;
      if (b.staffed === false) rows += `<div class="warn">Closed: not enough service staff. The lodge is served first, then the town in the order it was built.</div>`;
    }
    if (b.connected === false) rows = `<div class="warn">Closed: no walking path links its door to the base area. Draw one with Town, then Walking path.</div>${rows}`;
    if (w.inSummer && !spec.beds && b.type !== 'inn') rows += '<div class="sub">Quiet until opening day.</div>';
    return `<h2>${esc(b.name)}</h2>
      <div class="sub">${b.name !== spec.name ? `${esc(spec.name)} · ` : ''}${esc(spec.blurb)}</div>
      <div class="stats">${stats}</div>${rows}`;
  }

  buildingActions(sel) {
    const b = this.world.town.get(sel.id);
    if (!b) return '';
    const link = b.connected === false
      ? `<div class="upgrade"><div class="what"><b>Walking path</b><small>Link its door to the base area so it can open.</small></div><button class="buy" data-act="draw-path">Draw</button></div>`
      : '';
    const spec = BUILDINGS[b.type];
    const price = this.world.rules.money && PRICE_ITEMS[b.type] ? this.priceRow(b.type, true) : '';
    const role = spec.beds ? null : b.type === 'school' ? 'instructor' : spec.staff ? 'service' : null;
    if (!role) return link + price + this.moveRow(b);
    const n = staffOf(this.world, role).length;
    return `${link}${price}<div class="upgrade"><div class="what"><b>${esc(ROLES[role].plural)}</b><small>You have ${n}. ${esc(ROLES[role].blurb)}</small></div>
      <button class="buy" data-act="open-staff">Staff</button></div>${this.moveRow(b)}`;
  }

  /** Pick a building up and set it down somewhere else. */
  moveRow(b) {
    const w = this.world;
    const fee = moveFee(w, b);
    return `<div class="upgrade"><div class="what"><b>Move</b><small>Pick it up and set it down elsewhere in town${w.rules.money ? ` for ${money(fee)}, plus any trees in the way` : ''}. Guests inside head back to the base.</small></div>
      <button class="buy" data-act="move-building">Move</button></div>`;
  }

  /** The list of town buildings to pick from. */
  showTownPicker() {
    const w = this.world;
    this.moving = null;
    this.placing = null;
    this.lotDraft = null;
    this.pathPlan = null;
    this.overlays.clear();
    const premium = w.seasonsOn && !w.inSummer && w.rules.money;
    let html = `<h2>Build in town</h2>
      <div class="sub">Staff housing, shops, food and lodging go on the flat valley floor below the base (shaded blue).${premium ? ' Building in winter costs more.' : ''}</div>`;
    html += `<div class="section-title">Paths</div>
      <div class="upgrade"><div class="what"><b>Walking path</b><small>Guests and staff reach town buildings on foot. A building opens once a path links its door (ring) to the base area.${w.rules.money ? ` ${money(PATH_COST)} per 10 m.` : ''}</small></div>
        <button class="buy" data-act="pick-building" data-type="path">Draw</button></div>`;
    let group = null;
    for (const type of BUILDING_ORDER) {
      const spec = BUILDINGS[type];
      if (spec.group !== group) {
        group = spec.group;
        html += `<div class="section-title">${esc(group)}</div>`;
      }
      const lock = lockReason(spec, w);
      const extra = [];
      if (w.rules.money) extra.push(`${money(spec.upkeep)}/day upkeep`);
      if (spec.staff) extra.push(`${spec.staff} service staff`);
      if (type === 'school') extra.push('needs instructors');
      const note = lock
        ? `<small class="lock">${ICONS.lock}${esc(lock)}</small>`
        : `<small>${esc(spec.blurb)}${extra.length ? ` ${esc(extra.join(' · '))}.` : ''}</small>`;
      html += `<div class="upgrade"><div class="what"><b>${esc(spec.name)}</b>${note}</div>
        <button class="buy" data-act="pick-building" data-type="${type}" ${lock ? 'disabled' : ''}>${w.rules.money ? money(spec.cost) : 'Place'}</button></div>`;
    }
    this.hud.showCard(html, []);
    this.updateHint();
  }

  townTap(sx, sy) {
    if (!this.placing && !this.moving) return this.showTownPicker();
    const p = this.groundAt(sx, sy);
    if (!p) return;
    const plan = this.planLot(p);
    if (plan.code === 'locked') {
      this.hud.toast(plan.error, 'error');
      return this.showTownPicker();
    }
    this.showLotCard();
  }

  /** Plan the building being placed (or moved) at p and show its lot. */
  planLot(p) {
    const w = this.world;
    const type = this.moving ? w.town.get(this.moving)?.type : this.placing;
    const plan = this.moving ? w.planMove(this.moving, p) : w.planBuilding(type, p);
    if (plan.code === 'locked') return plan;
    this.lotDraft = { type, plan };
    this.overlays.showLot(type, plan);
    return plan;
  }

  /** Pick up a town building to set it down elsewhere. */
  startMove(id) {
    const w = this.world;
    const b = w.town.get(id);
    if (!b) return;
    this.setMode('town');
    this.hud.hideCard();
    this.moving = id;
    this.lotDraft = { type: b.type, plan: { ok: false, same: true, x: b.x, z: b.z } };
    this.overlays.showLot(b.type, this.lotDraft.plan);
    this.updateHint();
  }

  endMove(select = true) {
    const id = this.moving;
    this.setMode('explore');
    if (select && id && this.world.town.has(id)) this.select({ kind: 'building', id });
  }

  /** The card for the lot as it stands: build or move it here, or why not. */
  showLotCard() {
    const w = this.world;
    const draft = this.lotDraft;
    if (!draft) return;
    const { type, plan } = draft;
    const spec = BUILDINGS[type];
    if (this.moving) return this.showMoveCard();
    if (!plan.ok) {
      this.hud.showCard(`<h2>${esc(spec.name)}</h2><div class="warn">${esc(plan.error)}</div><div class="sub">Drag the lot or tap somewhere else.</div>`, [
        { label: 'Other buildings', kind: 'ghost', onClick: () => this.showTownPicker() },
      ]);
      return;
    }
    const rows = [];
    if (w.rules.money) {
      rows.push(`<div class="row"><span>Cost</span><b>${money(plan.cost)}</b></div>`);
      rows.push(`<div class="row"><span>Upkeep</span><b>${money(spec.upkeep)}/day</b></div>`);
    }
    if (plan.trees) rows.push(`<div class="row"><span>Trees cleared</span><b>${plan.trees}</b></div>`);
    if (spec.beds) rows.push(`<div class="row"><span>Beds</span><b>${spec.beds}</b></div>`);
    if (spec.staff) rows.push(`<div class="row"><span>Service staff needed</span><b>${spec.staff}</b></div>`);
    if (type === 'school') rows.push('<div class="row"><span>Staff needed</span><b>Ski instructors</b></div>');
    const note = plan.winterPremium && w.rules.money ? '<div class="sub">Includes the winter building premium. Summer is cheaper.</div>' : '';
    this.hud.showCard(
      `<h2>Build the ${esc(spec.name.toLowerCase())} here?</h2><div class="sub">${esc(spec.blurb)} Drag the lot to adjust it.</div>${rows.join('')}${note}${this.affordNote(plan.cost)}`,
      [
        { label: 'Other buildings', kind: 'ghost', onClick: () => this.showTownPicker() },
        {
          label: w.rules.money ? `Build · ${money(plan.cost)}` : 'Build',
          kind: 'primary',
          onClick: () => {
            const res = w.addBuilding(type, plan);
            if (!res.ok) return this.hud.toast(res.error, 'error');
            this.overlays.clear();
            this.lotDraft = null;
            this.hud.hideCard();
            const b = res.building;
            let msg = `${b.name} built!`;
            if (spec.staff && !b.staffed) msg += ' Hire service staff to open it.';
            else if (type === 'school') msg += ' Hire instructors to teach.';
            if (!b.connected) {
              // Straight on to linking it up.
              this.hud.toast(`${b.name} built! Now draw a walking path from the base area to its door.`, 'good', 4200);
              this.placing = 'path';
              this.pathStart = null;
              this.updateHint();
              return;
            }
            this.hud.toast(msg, 'good', 3600);
            this.placing = null;
            this.setMode('explore');
            this.select({ kind: 'building', id: b.id });
          },
        },
      ],
    );
  }

  showMoveCard() {
    const w = this.world;
    const b = w.town.get(this.moving);
    if (!b) return this.endMove(false);
    const plan = this.lotDraft.plan;
    if (!plan.ok) {
      this.hud.showCard(`<h2>Move ${esc(b.name)}</h2>${plan.same ? `<div class="sub">Drag it to its new spot, or tap where it should go.</div>` : `<div class="warn">${esc(plan.error)}</div>`}`, [
        { label: 'Cancel', kind: 'ghost', onClick: () => this.endMove() },
      ]);
      return;
    }
    const rows = [];
    if (w.rules.money) rows.push(`<div class="row"><span>Moving cost</span><b>${money(plan.cost)}</b></div>`);
    if (plan.trees) rows.push(`<div class="row"><span>Trees cleared</span><b>${plan.trees}</b></div>`);
    this.hud.showCard(
      `<h2>Move ${esc(b.name)} here?</h2><div class="sub">Guests inside head back to the base. You may need a new path to its door.</div>${rows.join('')}${this.affordNote(plan.cost)}`,
      [
        { label: 'Cancel', kind: 'ghost', onClick: () => this.endMove() },
        {
          label: w.rules.money ? `Move · ${money(plan.cost)}` : 'Move',
          kind: 'primary',
          onClick: () => {
            const res = w.moveBuilding(b.id, plan);
            if (!res.ok) return this.hud.toast(res.error, 'error');
            if (!b.connected) {
              this.hud.toast(`${b.name} moved. Draw a walking path to its new door to reopen it.`, 'good', 4200);
              this.moving = null;
              this.lotDraft = null;
              this.overlays.clear();
              this.hud.hideCard();
              this.placing = 'path';
              this.pathStart = null;
              this.updateHint();
              return;
            }
            this.hud.toast(`${b.name} moved.`, 'good');
            this.endMove();
          },
        },
      ],
    );
  }

  /** The Staff tab: housing, hiring and the team. */
  staffHtml() {
    const w = this.world;
    const H = housingReport(w);
    const need = staffNeeds(w);
    const housed = housedIds(w);
    let html = '<div class="section-title">Housing</div>';
    if (!H.needed) {
      html += `<div class="row"><span>Beds in town</span><b>${H.beds}</b></div>
        <div class="sub">Your first ${FREE_STAFF} staff find their own place to live. Hire a third and <b>everyone</b> needs a bed in town.</div>`;
    } else {
      html += `<div class="row"><span>Beds / staff</span><b>${H.beds} / ${H.staff}</b></div>`;
      if (H.unhoused.length) {
        html += `<div class="warn">${H.unhoused.length} staff ${H.unhoused.length === 1 ? 'has' : 'have'} no bed. They work at ${Math.round(UNHOUSED_EFFORT * 100)}% speed and quit after ${QUIT_DAYS} ski days without one${H.soonest != null ? ` (the first in ${H.soonest + 1})` : ''}.</div>
          <div class="upgrade"><div class="what"><b>Build housing</b><small>A staff cabin sleeps 4, a dorm 12.</small></div><button class="buy" data-act="go-town">Town</button></div>`;
      } else {
        html += `<div class="good-note">${ICONS.check}<span>Everyone has a bed.</span></div>`;
      }
    }
    html += '<div class="section-title">Hiring</div>';
    for (const role of ROLE_ORDER) {
      const R = ROLES[role];
      const have = staffOf(w, role).length;
      const n = need[role];
      const noSchool = role === 'instructor' && !n && !have;
      const status = noSchool
        ? `<small class="lock">${ICONS.lock}Build a ski school first.</small>`
        : `<small>${esc(R.blurb)}${w.rules.money ? ` ${money(R.wage)}/day each.` : ''} <b class="${have < n ? 'short' : ''}">${role === 'instructor' ? `${n} is a good start` : `Need ${n}`}</b></small>`;
      html += `<div class="upgrade staff-role"><div class="what"><b>${esc(R.plural)}</b>${status}</div>
        <div class="stepper small"><button data-act="fire" data-role="${role}" ${have ? '' : 'disabled'} aria-label="Let one go">−</button><b>${have}</b><button data-act="hire" data-role="${role}" ${noSchool ? 'disabled' : ''} aria-label="Hire one">+</button></div></div>`;
    }
    if (w.rules.money) html += `<div class="row total"><span>Wages per ski day</span><b>${money(dailyWages(w))}</b></div>`;
    html += '<div class="section-title">The team</div>';
    for (const p of w.staff.list) {
      let state = 'Lives locally';
      if (H.needed) state = housed.has(p.id) ? 'Has a bed' : `<span class="short">No bed · quits in ${Math.max(1, QUIT_DAYS - p.unhoused + 1)} days</span>`;
      html += `<div class="row person"><span><button class="pencil" data-act="rename-staff" data-id="${p.id}" aria-label="Rename">${ICONS.pencil || '✎'}</button>${esc(p.name)} <small>${esc(ROLES[p.role].name)}</small></span><b>${state}</b></div>`;
    }
    if (!w.staff.list.length) html += '<div class="sub">Nobody works here yet.</div>';
    html += '<div class="sub" style="margin-top:8px">Staff are seasonal: wages are paid on ski days only.</div>';
    return html;
  }

  // ---------------------------------------------------------------- menus

  showHelp() {
    const wasRunning = this.world.speed;
    if (!this.title.open) this.world.speed = 0;
    this.hud.showModal(
      `<h2>How to play</h2>
       <p>Build a ski resort on a fresh mountain and keep your guests happy.</p>
       <ol>
         <li><span><b>Lift:</b> tap the valley, then tap up the mountain. Guests walk to lifts in the shaded base area.</span></li>
         <li><span>Outgrown a lift? Tap it and choose <b>Add another stop</b> to carry it higher. The old top becomes a mid-station.</span></li>
         <li><span><b>Trail:</b> drag from the lift top back down to the valley. Lift your finger to move the camera, then carry on from the ring.</span></li>
         <li><span>The slope sets each trail’s color. Skiers pick runs that suit them and get better each visit.</span></li>
         <li><span>Tap a lift, trail, the lodge or a skier for details, to <b>upgrade</b> it, or to <b>rename</b> it with the pencil.</span></li>
         <li><span>Tap the red <b>lift ticket</b> up top for money, research and goals.</span></li>
         <li><span><b>Seasons:</b> summer is for building (no skiers, cheaper construction, big projects). Winter is ${WINTER_DAYS} ski days with holiday crowds. Season passes go on sale on opening day.</span></li>
         <li><span><b>Weather:</b> storms bring powder days (and wind holds on high lifts), warm spells bring slush and then ice. Groom to fix ice and moguls; install <b>snowmaking</b> on trails for thin years. The lift ticket’s <b>Snow</b> tab has the snow report.</span></li>
         <li><span><b>Town:</b> build staff housing, a rental shop, ski school, café, après bar, ice rink and an inn on the valley floor. Hire lift operators, groomers, snowmakers, instructors and service staff from the lift ticket’s <b>Staff</b> tab. Your first ${FREE_STAFF} staff find their own place to live; hire more and everyone needs a bed in town, or they work slowly and quit.</span></li>
         <li><span><b>Walking paths:</b> in Town, draw paths from the base area to each building’s door. A building with no path stays closed. Drag a ring to adjust a stretch before you build it.</span></li>
         <li><span><b>Prices:</b> set every price in the resort panel’s Prices tab. Over the fair price, fewer guests buy and they grumble; under it, more buy and they leave happier.</span></li>
         <li><span><b>Moving:</b> drag a building’s lot to adjust it before you build. Built buildings can be moved from their card for a fee.</span></li>
         <li><span><b>Ski patrol:</b> hire patrollers in the Staff tab. They reach injured guests and take them down by toboggan; a <b>patrol hut</b> at the top of a lift (tap the lift) gets help there sooner. With no patrol, the injured wait ${AMBULANCE_MINUTES} minutes for an ambulance, and the guest remembers.</span></li>
         <li><span><b>Avalanche control:</b> after ${AVY_CM} cm or more of new snow, steep trails high up start the day closed until a patroller clears them. Research remote exploders to do it automatically. You can open a trail without control, but it might slide.</span></li>
         <li><span><b>Night skiing:</b> research night lighting, put lights on lifts and trails, and switch it on in the Money tab. Lit runs stay open until 8:30 PM for night-ticket guests, and the lights cost power.</span></li>
         <li><span>Turn the view 45° either way with the arrows on the right (or Q and E).</span></li>
         <li><span><b>Parking:</b> most guests drive, and a full lot turns late arrivals around. Tap the lot to expand it. Research <b>bus contracts</b> to run bus lines: riders need no parking, and buses bring a few more guests.</span></li>
         <li><span>Your resort <b>saves itself</b> every evening. Save any time from the menu; pick it up again from <b>Load game</b>.</span></li>
       </ol>
       <div class="legend">
         <span><i class="sym green"></i>Under 14°</span>
         <span><i class="sym blue"></i>Under 23°</span>
         <span><i class="sym black"></i>Under 31°</span>
         <span><i class="sym double"></i>Steeper</span>
       </div>`,
      [{ label: 'Got it', kind: 'primary', onClick: () => { this.hud.hideModal(); if (!this.title.open) this.world.speed = wasRunning; } }],
    );
  }

  openMenu() {
    const w = this.world;
    const prevSpeed = w.speed;
    w.speed = 0;
    const r = w.rules;
    const type = MAP_TYPES[w.mapType]?.name || 'Classic peak';
    this.hud.showModal(
      `<h2>${esc(w.resortName)}</h2>
       <div class="sub">${esc(type)} · map ${esc(w.seedText)} · ${r.money ? 'Tycoon' : 'Free play'}</div>
       <div class="menu-list">
         <button class="btn" data-act="menu-save">Save game</button>
         <button class="btn" data-act="menu-rename">Rename resort</button>
         ${w.seasonsOn ? `<button class="btn" data-act="menu-pause-summer">Pause when summer starts: ${r.pauseSummer !== false ? 'On' : 'Off'}</button>` : ''}
         <button class="btn" data-act="menu-help">How to play</button>
         <button class="btn" data-act="menu-title">Main menu</button>
       </div>`,
      [{ label: 'Resume', kind: 'primary', onClick: () => { this.hud.hideModal(); this.world.speed = prevSpeed; } }],
    );
    this.menuResumeSpeed = prevSpeed;
  }

  /** Ask for a new name. target: {kind, id?}. */
  renameDialog(target, current, after) {
    const prevSpeed = this.world.speed;
    this.world.speed = 0;
    const done = (save) => {
      if (save) {
        const name = this.world.rename(target, document.getElementById('rename-input')?.value);
        if (!name) return this.hud.toast('Type a name first.', 'error');
      }
      this.hud.hideModal();
      this.world.speed = prevSpeed;
      after?.();
    };
    const what = { resort: 'your resort', lift: 'this lift', trail: 'this trail', lodge: 'the lodge', skier: 'this guest', building: 'this building', staff: 'this staff member', parking: 'the parking lot', office: 'the ticket office' }[target.kind];
    this.hud.showModal(
      `<h2>Rename ${esc(what)}</h2>
       <label class="field-label" for="rename-input">New name</label>
       <div class="field"><input id="rename-input" maxlength="32" autocomplete="off" spellcheck="false" value="${esc(current)}"></div>`,
      [
        { label: 'Cancel', kind: 'ghost', onClick: () => done(false) },
        { label: 'Save', kind: 'primary', onClick: () => done(true) },
      ],
    );
    const input = document.getElementById('rename-input');
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(true);
      if (e.key === 'Escape') done(false);
    });
    input.focus();
    input.select();
  }

  renameSelection() {
    const sel = this.selection;
    if (!sel) return;
    const w = this.world;
    let current = '';
    if (sel.kind === 'lift') current = w.lifts.get(sel.id)?.name;
    else if (sel.kind === 'trail') current = w.trails.get(sel.id)?.name;
    else if (sel.kind === 'lodge') current = w.lodge.name || LODGE_TIERS[w.lodge.tier].name;
    else if (sel.kind === 'skier') current = w.guests.get(sel.id)?.name;
    else if (sel.kind === 'building') current = w.town.get(sel.id)?.name;
    else if (sel.kind === 'parking') current = w.parking.name || PARKING_TIERS[w.parking.tier].name;
    else if (sel.kind === 'office') current = w.officeName || 'Ticket office';
    this.renameDialog(sel, current || '', () => {
      if (this.selection === sel) this.showInfoCard(true);
    });
  }

  showSummary() {
    const s = this.world.lastSummary;
    this.eventSeen = this.world.eventSeq || 0; // the summary lists what happened itself
    this.toastQueue = [];
    if (s.type === 'preseason') return this.showOpeningDay(s);
    if (s.type === 'month') return this.showMonthSummary(s);
    return this.showDaySummary(s);
  }

  /** Close the summary and move the calendar on. */
  continueAfterSummary() {
    this.hud.hideModal();
    this.world.nextDay();
    this.summaryShown = false;
  }

  loanNote(l) {
    const when = this.world.seasonsOn ? 'ski day' : 'day';
    return `<div class="warn"><b>You ran out of money!</b> The bank gave you a one-time rescue loan of ${money(l.amount)}. You’ll repay ${money(l.owed)} at ${money(l.perDay)} a ${when} for ${l.days} ${when}s. If you go broke again, the resort closes.</div>`;
  }

  /** What kind of winter is coming, for opening day. */
  snowYearHtml() {
    const W = this.world.weather;
    if (!W) return '';
    const H = this.world.terrain.maxHeight;
    const base = Math.round(W.bands[0]);
    const top = Math.round(W.bands[W.bands.length - 1]);
    const line = {
      thin: 'A thin start: the lower trails may not have enough snow. Snowmaking will earn its keep this year.',
      normal: 'A normal start to the winter.',
      big: 'A big snow year: deep snow from top to bottom, and powder days ahead.',
    }[W.year];
    return `<div class="section-title">Snow</div>
      <div class="row"><span>${esc(SNOW_YEARS[W.year].name)}</span><b>${base} cm at the base · ${top} cm at the top</b></div>
      <div class="sub">${esc(line)}${H ? '' : ''}</div>`;
  }

  showOpeningDay(s) {
    const w = this.world;
    const p = s.passes;
    const notes = [];
    if (s.loanEvent) notes.push(this.loanNote(s.loanEvent));
    let passes;
    if (!p.sold) {
      passes = `<div class="sub">${s.year === 1 ? 'No season passes this year: nobody has skied here yet. Guests who enjoy their visits will buy them next year.' : 'Nobody bought a season pass this year. Happier guests and a fairer price sell more.'}</div>`;
    } else {
      passes = `<div class="stats">
          <div class="stat"><b>${p.sold}</b><span>Passes sold</span></div>
          ${w.rules.money ? `<div class="stat"><b>${money(p.price)}</b><span>Each</span></div>
          <div class="stat"><b class="pos">+${money(p.revenue)}</b><span>Earned</span></div>` : ''}
        </div>
        <div class="sub">Pass holders don’t buy day tickets, but they come back far more often.</div>`;
    }
    const holidays = w.hemisphere === 'south'
      ? 'July school holidays and the spring school holidays in September'
      : 'Christmas and New Year, a February break and spring break in March';
    this.hud.showModal(
      `<h2>Opening day!</h2>
       <div class="sub">${esc(w.resortName)} · winter ${s.year}</div>
       ${this.snowYearHtml()}
       <div class="section-title">Season passes</div>
       ${passes}
       ${w.rules.money ? `<div class="row"><span>Cash</span><b>${money(w.cash)}</b></div>` : ''}
       ${notes.join('')}
       <div class="tip">The season runs ${WINTER_DAYS} ski days. Expect crowds over ${holidays}.</div>`,
      [{ label: 'Open the lifts', kind: 'primary', onClick: () => this.continueAfterSummary() }],
    );
  }

  /** A summer month that ended in a rescue loan or bankruptcy. */
  showMonthSummary(s) {
    const f = s.finance;
    const notes = [];
    if (f.loanEvent) notes.push(this.loanNote(f.loanEvent));
    if (f.gameOver) notes.push(`<div class="warn"><b>Bankrupt.</b> The summer bills ran you out of money and the bank has taken the resort.</div>`);
    this.hud.showModal(
      `<h2>${esc(s.monthName)}</h2>
       <div class="sub">${esc(this.world.resortName)} · summer</div>
       <div class="ledger">
         ${f.income ? `<div class="row"><span>Summer visitors</span><b class="pos">+${money(f.income)}</b></div>` : ''}
         <div class="row"><span>Upkeep</span><b class="neg">−${money(f.costs)}</b></div>
         <div class="row"><span>Cash</span><b>${money(f.cash)}</b></div>
       </div>
       ${notes.join('')}`,
      f.gameOver
        ? [{ label: 'Main menu', kind: 'primary', onClick: () => this.goToTitle() }]
        : [{ label: 'Carry on', kind: 'primary', onClick: () => this.continueAfterSummary() }],
    );
  }

  showSeasonReport(s) {
    const w = this.world;
    const ss = s.season;
    const mood = ss.moodCount ? Math.round(ss.moodSum / ss.moodCount) : null;
    const revenue = ss.tickets + ss.food + ss.passes + (ss.town || 0);
    const profit = revenue - ss.costs;
    const summerCost = monthlyCosts(w) * 7;
    const repUp = ss.reputation - ss.reputationStart;
    this.hud.showModal(
      `<h2>Winter ${ss.year} report</h2>
       <div class="sub">${esc(w.resortName)} · the lifts are closed for the summer</div>
       <div class="stats">
         <div class="stat"><b>${ss.visitors.toLocaleString('en-US')}</b><span>Visitors</span></div>
         <div class="stat"><b>${ss.bestDay}</b><span>Best day</span></div>
         <div class="stat"><b style="color:${mood == null ? 'inherit' : moodColor(mood)}">${mood == null ? '–' : moodWord(mood)}</b><span>Mood</span></div>
         <div class="stat"><b>${ss.passesSold}</b><span>Pass holders</span></div>
         <div class="stat"><b>${ss.levelUps}</b><span>Leveled up</span></div>
         <div class="stat"><b>${ss.injuries}</b><span>Injuries</span></div>
       </div>
       <div class="row"><span>Reputation${repUp >= 0.05 ? `, up from ${ss.reputationStart.toFixed(1)}` : repUp <= -0.05 ? `, down from ${ss.reputationStart.toFixed(1)}` : ''}</span><b>${starsHtml(ss.reputation)}</b></div>
       ${w.rules.money ? `<div class="section-title">The season’s books</div>
       <div class="ledger">
         <div class="row"><span>Lift tickets</span><b class="pos">+${money(ss.tickets)}</b></div>
         <div class="row"><span>Lunch sales</span><b class="pos">+${money(ss.food)}</b></div>
         ${ss.passes ? `<div class="row"><span>Season passes</span><b class="pos">+${money(ss.passes)}</b></div>` : ''}
         ${ss.town ? `<div class="row"><span>Town, lessons and rooms</span><b class="pos">+${money(ss.town)}</b></div>` : ''}
         <div class="row"><span>Upkeep, grooming and wages</span><b class="neg">−${money(ss.costs)}</b></div>
         <div class="row total"><span>Operating profit</span><b class="${profit >= 0 ? 'pos' : 'neg'}">${profit >= 0 ? '+' : '−'}${money(Math.abs(profit))}</b></div>
         <div class="row"><span>Cash</span><b>${money(w.cash)}</b></div>
       </div>` : ''}
       <div class="tip">Summer is for building: no skiers, cheaper construction, and big projects like gondolas, the grand lodge and earthworks.${w.rules.money ? ` Idle lifts still cost about ${money(summerCost)} to look after this summer, so keep some cash.` : ''}</div>`,
      [{ label: 'Into summer', kind: 'primary', onClick: () => this.continueAfterSummary() }],
    );
  }

  showDaySummary(s) {
    const w = this.world;
    const f = s.finance;
    this.eventSeen = w.eventSeq || 0; // the summary lists today's milestones itself
    const tips = [];
    const closedLeft = s.closedLeft || 0;
    if (closedLeft) tips.push(`${closedLeft} guests left because lifts were closed for upgrades. Tip: buy upgrades late in the afternoon so less of the day is lost.`);
    if (s.noLiftLeft > closedLeft) tips.push(`${s.noLiftLeft - closedLeft} guests left because there was nothing to ski. Build a lift from the valley and a trail back down.`);
    if (s.falls > s.runs * 0.25 && s.runs > 0) tips.push('Lots of falls. Beginners need gentle green runs. Try traversing across the slope, or groom more.');
    if (s.longestWait > 20) tips.push('Long lift lines. Upgrade the lift or build another one.');
    if (s.hiked > 3) tips.push('Some skiers had to walk down. Check for dead ends and lifts without trails.');
    if (s.lodgeFull > 3) tips.push(`${s.lodgeFull} guests couldn’t find a lunch seat. Tap the lodge to upgrade it.`);
    if (!tips.length && s.runs > 0) tips.push('Nice day! A bigger network brings more guests tomorrow.');
    const today = w.todayDemand.holiday;
    if (s.tomorrow?.holiday && s.tomorrow.holiday !== today) tips.unshift(`Tomorrow: the ${s.tomorrow.holiday.toLowerCase()} begin. Expect crowds!`);
    const wx = s.weather;
    if (wx?.forecast) {
      const f = wx.forecast;
      if (f.type === 'storm') tips.unshift(`Tomorrow: a storm with ${f.snowfall} cm of snow. High lifts will stop for the wind until noon.`);
      else if (f.snowfall >= 15) tips.unshift(`Tomorrow: ${f.snowfall} cm of fresh snow. Powder day!`);
      else if (f.type === 'thaw') tips.unshift('Tomorrow: a warm spell. Expect slush, then ice on ungroomed runs when it freezes again.');
    }
    const snowShut = [...w.trails.values()].filter((t) => t.snowClosed).length;
    if (snowShut) tips.push(`${snowShut} trail${snowShut === 1 ? ' was' : 's were'} closed for lack of snow. Snowmaking on a trail keeps it open on cold nights.`);
    const icy = [...w.trails.values()].filter((t) => t.surface === 'icy').length;
    if (icy) tips.push(`${icy} trail${icy === 1 ? ' is' : 's are'} icy. Grooming fixes ice overnight.`);
    if (s.parkingFull) {
      const transit = w.research.done.has('transit') || w.rules.unlockAll;
      tips.unshift(`${s.parkingFull} guest${s.parkingFull === 1 ? '' : 's'} turned around because the parking lot was full. Tap the lot to expand it${transit ? ' or run a bus line' : ', or research bus contracts'}.`);
    }
    if (s.staff?.unhoused) {
      const H = housingReport(w);
      tips.unshift(`${s.staff.unhoused} staff ${s.staff.unhoused === 1 ? 'has' : 'have'} no bed in town and work slowly.${H.soonest != null ? ` The first will quit in ${H.soonest + 1} ski day${H.soonest ? 's' : ''}.` : ''} Build a staff cabin or dorm.`);
    }
    if (!s.seasonEnd) {
      const need = staffNeeds(w);
      if (staffOf(w, 'groomer').length < need.groomer) tips.push('Not enough groomers to cover every trail tonight. Hire another groomer, or groom less often.');
      if (staffOf(w, 'snowmaker').length < need.snowmaker) tips.push('Not enough snowmakers to run every snow gun tonight. Hire one per 3 trails.');
    }
    if (s.injuries && !hasPatrol(w)) tips.unshift(`Nobody is on ski patrol, so injured guests waited ${AMBULANCE_MINUTES} minutes for an ambulance. Hire a patroller in the Staff tab.`);
    else if (s.responseCount && s.responseSum / s.responseCount > 15) tips.push('Patrol took a while to reach injured guests. Hire another patroller, or build a patrol hut at the top of a lift (tap the lift).');
    if (s.slides) tips.unshift('An avalanche on an open trail made the news. Trails opened without control can slide.');
    const avyLeft = [...w.trails.values()].filter((t) => t.avy === 'closed').length;
    if (avyLeft) tips.push(`${avyLeft} steep trail${avyLeft === 1 ? '' : 's'} stayed closed all day waiting for avalanche control. More patrollers clear them sooner${lockReason({ research: 'avalanche' }, w) ? '; research avalanche control systems for remote exploders' : '; remote exploders clear a trail on their own'}.`);
    if (s.lessons) tips.push(`${s.lessons} lesson${s.lessons === 1 ? '' : 's'} taught today. Beginners who take one improve much faster.`);
    if (s.seasonEnd) tips.unshift('That was the last day of the season.');
    const mood = s.avgMood;
    const L = f.ledger;
    const line = (label, v, sign) =>
      v ? `<div class="row"><span>${esc(label)}</span><b class="${sign > 0 ? 'pos' : 'neg'}">${sign > 0 ? '+' : '−'}${money(v)}</b></div>` : '';
    const repDelta = f.reputation - f.reputationBefore;
    const notes = [];
    if (f.finishedResearch) notes.push(`<div class="good-note">${ICONS.check}<span>Research done: <b>${esc(f.finishedResearch.name)}</b>. Unlocked: ${esc(f.finishedResearch.unlocks)}.</span></div>`);
    for (const m of f.milestones) notes.push(`<div class="good-note">${ICONS.flag}<span>Goal reached: <b>${esc(m.name)}</b>${m.unlocks ? `. Unlocked: ${esc(m.unlocks)}` : ''}</span></div>`);
    for (const q of s.staff?.quit || []) notes.push(`<div class="warn"><b>${esc(q.name)}</b> (${esc(ROLES[q.role].name.toLowerCase())}) quit: no bed in town.</div>`);
    if (f.loanEvent) notes.push(this.loanNote(f.loanEvent));
    if (f.gameOver) notes.push(`<div class="warn"><b>Bankrupt.</b> You ran out of money${w.loanUsed && w.rules.broke === 'loan' ? ' a second time' : ''} and the bank has taken the resort.</div>`);
    const buttons = f.gameOver
      ? [{ label: 'Main menu', kind: 'primary', onClick: () => this.goToTitle() }]
      : s.seasonEnd
        ? [{ label: 'Season report', kind: 'primary', onClick: () => this.showSeasonReport(s) }]
        : [{ label: w.seasonsOn ? 'Next day' : `Start day ${s.day + 1}`, kind: 'primary', onClick: () => this.continueAfterSummary() }];
    const title = w.seasonsOn ? `${winterDateLabel(w.hemisphere, s.seasonDay, true)} wrap-up` : `Day ${s.day} wrap-up`;
    const sub = w.seasonsOn ? `${esc(w.resortName)} · day ${s.seasonDay} of ${WINTER_DAYS}${today ? ` · ${esc(today)}` : ''}` : esc(w.resortName);
    this.hud.showModal(
      `<h2>${title}</h2>
       <div class="sub">${sub}</div>
       <div class="stats">
         <div class="stat"><b>${s.visitors}</b><span>Visitors</span></div>
         <div class="stat"><b>${s.runs}</b><span>Runs</span></div>
         <div class="stat"><b style="color:${mood == null ? 'inherit' : moodColor(mood)}">${mood == null ? '–' : moodWord(mood)}</b><span>Mood</span></div>
         <div class="stat"><b>${s.returning}</b><span>Returning</span></div>
         <div class="stat"><b>${s.levelUps}</b><span>Leveled up</span></div>
         <div class="stat"><b>${s.falls}</b><span>Falls</span></div>
       </div>
       ${wx ? `<div class="row"><span>Weather</span><b class="forecast">${weatherIcon(wx.today.type)}${esc(WEATHER[wx.today.type].name)}${wx.powderDay ? ' · powder day' : ''}</b></div>
       <div class="row"><span>Snow, mid-mountain</span><b>${wx.midDepth} cm</b></div>
       ${wx.forecast ? `<div class="row"><span>Tomorrow</span><b class="forecast">${weatherIcon(wx.forecast.type)}${esc(forecastText(wx.forecast))}</b></div>` : ''}` : ''}
       ${s.byBus ? `<div class="row"><span>Came by bus</span><b>${s.byBus}</b></div>` : ''}
       ${s.parkingFull ? `<div class="row"><span>Turned away (lot full)</span><b>${s.parkingFull}</b></div>` : ''}
       ${s.skippedLunch ? `<div class="row"><span>Brought their own lunch (prices)</span><b>${s.skippedLunch}</b></div>` : ''}
       <div class="row"><span>Injuries</span><b>${s.injuries}${s.responseCount ? ` · patrol reached them in ${Math.round(s.responseSum / s.responseCount)} min on average` : ''}</b></div>
       ${s.avyCleared ? `<div class="row"><span>Avalanche control</span><b>${s.avyCleared} trail${s.avyCleared === 1 ? '' : 's'} cleared</b></div>` : ''}
       ${s.slides ? `<div class="row"><span>Avalanches</span><b class="neg">${s.slides}</b></div>` : ''}
       ${s.nightVisitors ? `<div class="row"><span>Night skiers</span><b>${s.nightVisitors}</b></div>` : ''}
       <div class="row"><span>Longest wait</span><b>${Math.round(s.longestWait)} min</b></div>
       <div class="row"><span>Reputation${repDelta >= 0.05 ? ', rising' : repDelta <= -0.05 ? ', falling' : ''}</span><b>${starsHtml(f.reputation)}</b></div>
       ${w.rules.money ? `<div class="section-title">The books</div>
       <div class="ledger">
         ${line('Lift tickets', L.tickets, 1)}
         ${line('Lunch sales', L.food, 1)}
         ${line('Town shops & après', L.town, 1)}
         ${line('Ski lessons', L.lessons, 1)}
         ${line('Inn rooms', L.lodging, 1)}
         ${line('Parking', L.parking, 1)}
         ${line('Salvage', L.refunds, 1)}
         ${line('Building', L.building, -1)}
         ${line('Upgrades', L.upgrades, -1)}
         ${line('Research', L.research, -1)}
         ${line('Lift & lodge upkeep', L.upkeep, -1)}
         ${line('Grooming', L.grooming, -1)}
         ${line('Snowmaking', L.snowmaking, -1)}
         ${line('Wages', L.wages, -1)}
         ${line('Bus lines', L.buses, -1)}
         ${line('Power for the lights', L.lights, -1)}
         ${line('Town upkeep', L.townUpkeep, -1)}
         ${line('Loan repayment', L.loan, -1)}
         <div class="row total"><span>Day total</span><b class="${f.profit >= 0 ? 'pos' : 'neg'}">${f.profit >= 0 ? '+' : '−'}${money(Math.abs(f.profit))}</b></div>
         <div class="row"><span>Cash</span><b>${money(f.cash)}</b></div>
       </div>` : ''}
       ${notes.join('')}
       ${f.gameOver ? '' : tips.map((t) => `<div class="tip">${esc(t)}</div>`).join('')}`,
      buttons,
    );
  }

  // ---------------------------------------------------------------- resort panel

  /** One price with its stepper. `compact` is the version on a building's card. */
  priceRow(key, compact = false) {
    const w = this.world;
    const item = PRICE_ITEMS[key];
    const p = priceOf(w, key);
    const word = priceWord(w, key);
    const tone = word === 'Rip-off' ? 'neg' : word === 'Pricey' ? 'warn-word' : word === 'Fair' ? '' : 'pos';
    const stepper = `<div class="stepper small">
        <button data-act="set-price" data-key="${key}" data-step="-1" aria-label="Lower ${esc(item.name)} price"${p <= 0 ? ' disabled' : ''}>−</button>
        <b>${p ? money(p) : 'Free'}</b>
        <button data-act="set-price" data-key="${key}" data-step="1" aria-label="Raise ${esc(item.name)} price"${p >= item.max ? ' disabled' : ''}>+</button></div>`;
    const label = compact ? 'Price' : esc(item.name);
    return `<div class="row price-row"><span class="price-what"><b>${label}</b><small><i class="${tone}">${esc(word)}</i> · ${money(fairOf(w, key))} is fair</small></span>${stepper}</div>`;
  }

  /** Every price in the resort on one page. */
  pricesHtml() {
    const w = this.world;
    const fair = fairPrice(w.reputation);
    const demand = priceDemand(w.ticketPrice, w.reputation);
    const word = demand > 1.1 ? 'A bargain: crowds will come' : demand > 0.9 ? 'Fair: guests are happy to pay' : demand > 0.6 ? 'Pricey: fewer guests, some grumbling' : 'Too expensive: most guests stay away';
    const have = (type) => [...w.town.values()].some((b) => b.type === type);
    let html = `<div class="sub">Fair prices rise with your reputation. Charge more and fewer guests buy, and those who do grumble. Charge less and more guests buy and leave happier.</div>
      <div class="section-title">Lift ticket</div>
      <div class="row"><div class="stepper">
        <button data-act="price" data-step="-5" aria-label="Lower price">−</button>
        <b>${money(w.ticketPrice)}</b>
        <button data-act="price" data-step="5" aria-label="Raise price">+</button>
      </div><span style="text-align:right;font-size:13px">Guests think ${money(fair)} is fair</span></div>
      <div class="sub" style="margin-top:6px">${esc(word)}. Guests arriving now pay the new price; word gets around by tomorrow.</div>
      ${w.seasonsOn ? this.passHtml() : ''}`;
    if (!lockReason({ research: 'lighting' }, w)) {
      const nf = Math.round(fair * NIGHT_FAIR);
      html += `<div class="section-title">Night ticket</div>
        <div class="row"><div class="stepper">
          <button data-act="night-price" data-step="-5" aria-label="Lower night price">−</button>
          <b>${money(w.night.price)}</b>
          <button data-act="night-price" data-step="5" aria-label="Raise night price">+</button>
        </div><span style="text-align:right;font-size:13px">${money(nf)} is fair</span></div>`;
    }
    html += '<div class="section-title">Food and parking</div>';
    html += this.priceRow('lunch') + this.priceRow('parking');
    if (have('cafe')) html += this.priceRow('cafe');
    const town = PRICE_ORDER.filter((k) => k !== 'lunch' && k !== 'parking' && k !== 'cafe');
    const built = town.filter(have);
    html += '<div class="section-title">Town</div>';
    html += built.map((k) => this.priceRow(k)).join('');
    const missing = town.filter((k) => !have(k)).concat(have('cafe') ? [] : ['cafe']);
    if (missing.length) html += `<div class="sub" style="margin-top:6px">Build a ${missing.map((k) => esc(BUILDINGS[PRICE_ITEMS[k].building].name.toLowerCase())).join(', ')} to set ${missing.length === 1 ? 'its price' : 'their prices'}.</div>`;
    html += `<div class="sub" style="margin-top:6px">Parking is charged per car (about ${GUESTS_PER_CAR} guests); bus riders and inn guests don’t pay it. Free parking draws a few more drivers.</div>`;
    return html;
  }

  /** Night skiing: on or off, the night ticket, and what's lit. */
  nightHtml() {
    const w = this.world;
    let html = '<div class="section-title">Night skiing</div>';
    const lock = lockReason({ research: 'lighting' }, w);
    if (lock) return html + `<div class="sub">${ICONS.lock} ${esc(lock)}. Then put lights on lifts and trails (tap them) to run them until 8:30 PM.</div>`;
    const lifts = litLifts(w).length;
    const trails = litTrails(w).length;
    const ready = nightReady(w);
    const on = !!w.night.on;
    const power = [...litLifts(w)].reduce((n, l) => n + lightsNightCost('lift', l.length), 0) + [...litTrails(w)].reduce((n, t) => n + lightsNightCost('trail', t.length), 0);
    const fair = Math.round(fairPrice(w.reputation) * NIGHT_FAIR);
    html += `<div class="segmented">
        <button data-act="night-on" data-on="1" class="${on ? 'on' : ''}">On<small>Until 8:30 PM</small></button>
        <button data-act="night-on" data-on="0" class="${on ? '' : 'on'}">Off<small>Close at 4 PM</small></button></div>
      <div class="row"><span>Lit</span><b>${lifts} lift${lifts === 1 ? '' : 's'} · ${trails} trail${trails === 1 ? '' : 's'}</b></div>
      ${w.rules.money ? `<div class="row"><span>Power per evening</span><b>${money(power)}</b></div>` : ''}`;
    if (w.rules.money) html += `<div class="row"><span>Night ticket</span><b>${money(w.night.price)} (${money(fair)} is fair)</b></div>`;
    const status = !ready
      ? 'Put lights on at least one lift and a trail from its top (tap them) first.'
      : w.nightToday
      ? 'Tonight: the lit lifts and trails run until 8:30 PM. Changes start tomorrow.'
      : on
      ? 'Night skiing starts tomorrow evening.'
      : 'Evening guests buy a cheaper night ticket, and some day guests stay on. Only lit lifts and trails stay open.';
    return html + `<div class="sub" style="margin-top:6px">${esc(status)}</div>`;
  }

  /** Season pass price and who holds one. */
  passHtml() {
    const w = this.world;
    const demand = passDemand(w.passPrice, w.reputation);
    const fair = fairPrice(w.reputation) * PASS_TICKETS;
    const word = demand > 1.1 ? 'A steal: lots of guests will buy one' : demand > 0.85 ? 'Fair: keen guests will buy one' : demand > 0.45 ? 'Pricey: only the biggest fans' : 'Too expensive: hardly anyone will buy';
    const holders = [...w.guests.values()].filter((g) => g.pass).length;
    return `<div class="section-title">Season pass</div>
      <div class="row"><div class="stepper">
        <button data-act="pass-price" data-step="-25" aria-label="Lower pass price">−</button>
        <b>${money(w.passPrice)}</b>
        <button data-act="pass-price" data-step="25" aria-label="Raise pass price">+</button>
      </div><span style="text-align:right;font-size:13px">About ${money(Math.round(fair / 25) * 25)} is fair</span></div>
      <div class="sub" style="margin-top:6px">${esc(word)}. Passes go on sale on opening day to guests who enjoyed past visits. Holders pay once, then come back often${holders ? `. This winter: <b>${holders}</b> pass holders` : ''}.</div>`;
  }

  summerBillsHtml() {
    const w = this.world;
    const visitors = summerVisitors(w, w.season.month);
    const costs = monthlyCosts(w);
    const rooms = summerLodging(w, w.season.month);
    return `<div class="section-title">At the end of ${esc(w.monthName)}</div>
      <div class="ledger">
        <div class="row"><span>Summer visitors (${visitors} hikers and bikers)</span><b class="pos">+${money(visitors * SUMMER_SPEND)}</b></div>
        ${rooms ? `<div class="row"><span>Inn rooms</span><b class="pos">+${money(rooms)}</b></div>` : ''}
        <div class="row"><span>Upkeep (lifts, lodge and town, idle)</span><b class="neg">−${money(costs)}</b></div>
        <div class="row total"><span>Net</span><b>${money(visitors * SUMMER_SPEND + rooms - costs)}</b></div>
      </div>
      <div class="sub">Summer visitors ride your lifts to hike and bike. More lifts, a gondola and a good reputation bring more of them. Staff are seasonal: wages are paid on ski days only.</div>`;
  }

  openResort() {
    if (this.hud.modalOpen) return;
    this.resortPrevSpeed = this.world.speed;
    this.world.speed = 0;
    this.resortTab = this.resortTab || 'money';
    this.hud.showModal(this.resortHtml(), [
      {
        label: 'Done',
        kind: 'primary',
        onClick: () => this.closeResort(),
      },
    ], 'wide');
    this.resortOpen = true;
  }

  closeResort() {
    this.hud.hideModal();
    this.world.speed = this.resortPrevSpeed ?? 0;
    this.resortOpen = false;
  }

  refreshResort() {
    if (this.resortOpen) this.hud.updateModal(this.resortHtml());
  }

  /** The snow report: today's weather, the forecast and every trail's conditions. */
  snowReportHtml() {
    const w = this.world;
    const W = w.weather;
    if (w.inSummer || !W) {
      return `<div class="sub">No snow report in summer. ${W ? `Opening day is in ${esc(openingMonthName(w.hemisphere))}; the snow year shows on opening day.` : ''}</div>
        <div class="tip">Snowmaking is a trail upgrade: tap a trail to install it. In summer it’s ready for opening day.</div>`;
    }
    const t = W.today;
    const rows = [...w.trails.values()]
      .sort((a, b) => a.difficulty - b.difficulty || a.name.localeCompare(b.name))
      .map((trail) => {
        const surface = trailSurface(w, trail);
        const tag = trail.snowClosed ? '<i class="surface-tag closed">Closed</i>' : `<i class="surface-tag ${surface}">${esc(SURFACES[surface].name)}</i>`;
        return `<div class="row"><span>${sym(trail.difficulty)} ${esc(trail.name)}${trail.snowmaking ? ' ❄' : ''}</span><b>${trailDepth(w, trail)} cm${tag}</b></div>`;
      })
      .join('');
    const held = [...w.lifts.values()].filter((l) => l.windHold).map((l) => l.name);
    return `<div class="snow-head"><i class="wx-big clock-free wx-${t.type}">${weatherIcon(t.type)}</i>
        <div><b>${esc(WEATHER[t.type].name)}${W.powderDay ? ' · Powder day!' : ''}</b>
        <span>${Math.round(t.temp)}°C mid-mountain${t.snowfall ? ` · ${t.snowfall} cm today` : ''}</span></div></div>
      <div class="row"><span>${esc(SNOW_YEARS[W.year].name)}</span><b>${Math.round(W.bands[0])} cm base · ${Math.round(W.bands[W.bands.length - 1])} cm top</b></div>
      ${W.tomorrow && !(w.seasonsOn && w.season.day >= WINTER_DAYS) ? `<div class="row"><span>Tomorrow</span><b class="forecast">${weatherIcon(W.tomorrow.type)}${esc(forecastText(W.tomorrow))}</b></div>` : ''}
      ${held.length ? `<div class="status">Wind hold until noon: ${esc(held.join(', '))}</div>` : ''}
      <div class="section-title">Trails</div>
      ${rows || '<div class="sub">No trails yet.</div>'}
      <div class="sub" style="margin-top:8px">❄ = snowmaking. Grooming turns moguls and ice into corduroy overnight. Powder delights good skiers and swamps beginners.</div>`;
  }

  resortHtml() {
    const w = this.world;
    const tab = this.resortTab;
    const tabs = [['money', 'Money'], ['prices', 'Prices'], ['staff', 'Staff'], ['snow', 'Snow'], ['research', 'Research'], ['goals', 'Goals']]
      .filter(([id]) => (id !== 'money' && id !== 'prices') || w.rules.money)
      .map(([id, label]) => `<button data-act="tab" data-tab="${id}" class="${tab === id ? 'on' : ''}">${label}</button>`)
      .join('');
    let body = '';
    if (tab === 'money') {
      const fair = fairPrice(w.reputation);
      const demand = priceDemand(w.ticketPrice, w.reputation);
      const word = demand > 1.1 ? 'A bargain: crowds will come' : demand > 0.9 ? 'Fair: guests are happy to pay' : demand > 0.6 ? 'Pricey: fewer guests, some grumbling' : 'Too expensive: most guests stay away';
      const L = w.ledger;
      const c = dailyCosts(w);
      const lifts = [...w.lifts.values()].reduce((sum, l) => sum + liftUpkeep(l), 0);
      body = `
        <div class="cash-line"><span>Cash</span><b>${money(w.cash)}</b></div>
        <div class="row"><span>Reputation</span><b>${starsHtml(w.reputation)}</b></div>
        <div class="sub">Reputation follows how happy guests are when they leave. Better reputation brings more guests, and they’ll pay more.</div>
        <div class="row"><span>Lift ticket</span><b>${money(w.ticketPrice)} · ${esc(word.split(':')[0].toLowerCase())} <button class="link-btn" data-act="tab" data-tab="prices">All prices</button></b></div>
        ${this.nightHtml()}
        ${w.inSummer && !(L.passes || L.refunds || L.building || L.upgrades || L.research) ? '' : `<div class="section-title">${w.inSummer ? `${esc(w.monthName)} so far` : 'Today so far'}</div>`}
        <div class="ledger">
          ${w.inSummer ? '' : `<div class="row"><span>Lift tickets</span><b class="pos">+${money(L.tickets)}</b></div>
          <div class="row"><span>Lunch sales</span><b class="pos">+${money(L.food)}</b></div>`}
          ${L.passes ? `<div class="row"><span>Season passes</span><b class="pos">+${money(L.passes)}</b></div>` : ''}
          ${L.refunds ? `<div class="row"><span>Salvage</span><b class="pos">+${money(L.refunds)}</b></div>` : ''}
          ${L.building ? `<div class="row"><span>Building</span><b class="neg">−${money(L.building)}</b></div>` : ''}
          ${L.upgrades ? `<div class="row"><span>Upgrades</span><b class="neg">−${money(L.upgrades)}</b></div>` : ''}
          ${L.research ? `<div class="row"><span>Research</span><b class="neg">−${money(L.research)}</b></div>` : ''}
          ${L.town ? `<div class="row"><span>Town shops & après</span><b class="pos">+${money(L.town)}</b></div>` : ''}
          ${L.lessons ? `<div class="row"><span>Ski lessons</span><b class="pos">+${money(L.lessons)}</b></div>` : ''}
          ${L.parking ? `<div class="row"><span>Parking</span><b class="pos">+${money(L.parking)}</b></div>` : ''}
          ${L.snowmaking ? `<div class="row"><span>Snowmaking last night</span><b class="neg">−${money(L.snowmaking)}</b></div>` : ''}
        </div>
        ${w.inSummer ? this.summerBillsHtml() : `<div class="section-title">Bills at closing time</div>
        <div class="ledger">
          <div class="row"><span>Lift upkeep</span><b>${money(lifts)}</b></div>
          <div class="row"><span>${esc(LODGE_TIERS[w.lodge.tier].name)} upkeep</span><b>${money(LODGE_TIERS[w.lodge.tier].upkeep)}</b></div>
          <div class="row"><span>Grooming</span><b>${money(c.grooming)}</b></div>
          <div class="row"><span>Staff wages</span><b>${money(c.wages)}</b></div>
          ${parkingUpkeep(w) ? `<div class="row"><span>Parking upkeep</span><b>${money(parkingUpkeep(w))}</b></div>` : ''}
          ${c.buses ? `<div class="row"><span>Bus lines</span><b>${money(c.buses)}</b></div>` : ''}
          ${c.lights ? `<div class="row"><span>Power for the lights</span><b>${money(c.lights)}</b></div>` : ''}
          ${c.town ? `<div class="row"><span>Town upkeep</span><b>${money(c.town)}</b></div>` : ''}
          ${c.loan ? `<div class="row"><span>Loan repayment</span><b>${money(c.loan)}</b></div>` : ''}
          <div class="row total"><span>Total</span><b>${money(c.total)}</b></div>
        </div>`}
        ${w.loan ? `<div class="warn">Rescue loan: ${money(w.loan.remaining)} left to repay. Going broke again closes the resort.</div>` : ''}
        <div class="sub" style="margin-top:8px">${{ loan: w.loanUsed ? 'You’ve used your one rescue loan.' : 'If you run out of money, the bank will rescue you once.', gameover: 'If you run out of money, the resort closes.', debt: 'Your cash can go below zero; the bank is patient.' }[w.rules.broke]}</div>`;
    } else if (tab === 'prices') {
      body = this.pricesHtml();
    } else if (tab === 'staff') {
      body = this.staffHtml();
    } else if (tab === 'snow') {
      body = this.snowReportHtml();
    } else if (tab === 'research') {
      body = `<div class="sub">One project at a time. You pay up front, and it finishes at the end of a day${w.seasonsOn ? ' (in summer, each month counts as a day)' : ''}.</div>`;
      for (const r of researchList(w)) {
        let right;
        let note = `${esc(r.unlocks)} · ${r.days} day${r.days === 1 ? '' : 's'}`;
        if (r.status === 'done') right = `<button class="buy done" disabled>${ICONS.check}Done</button>`;
        else if (r.status === 'active') right = `<button class="buy" disabled>${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'} left</button>`;
        else {
          const short = !r.locked && w.rules.money && w.cash < r.cost && w.rules.broke !== 'debt';
          if (r.locked) note += `<small class="lock">${ICONS.lock}${esc(r.locked)}</small>`;
          right = `<button class="buy" data-act="research" data-id="${r.id}" ${r.locked || short ? 'disabled' : ''}>${w.rules.money ? money(r.cost) : 'Start'}</button>`;
        }
        body += `<div class="upgrade"><div class="what"><b>${esc(r.name)}</b><small>${note}</small></div>${right}</div>`;
      }
    } else {
      const done = MILESTONES.filter((m) => w.milestones.has(m.id)).length;
      body = `<div class="punches">${MILESTONES.map((m) => `<i class="${w.milestones.has(m.id) ? 'on' : ''}"></i>`).join('')}</div>
        <div class="sub">${done} of ${MILESTONES.length} punched. Some goals unlock new things.</div>`;
      for (const m of MILESTONES) {
        const ok = w.milestones.has(m.id);
        body += `<div class="goal ${ok ? 'done' : ''}"><i>${ok ? ICONS.flag : ''}</i><div>${esc(m.name)}${m.unlocks ? `<small>Unlocks: ${esc(m.unlocks)}</small>` : ''}</div></div>`;
      }
    }
    return `<h2>${esc(w.resortName)}</h2><div class="tabs">${tabs}</div>${body}`;
  }

  // ---------------------------------------------------------------- loop

  frame(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.title.open) {
      // The title screen covers everything: don't spend battery drawing the mountain.
      requestAnimationFrame((t) => this.frame(t));
      return;
    }
    const w = this.world;
    w.update(dt);

    if (w.phase === 'summary' && !this.summaryShown) {
      this.summaryShown = true;
      // Autosave every evening. A bankrupt resort's save goes with it.
      if (w.gameOver) this.saves.remove(w.saveId);
      else this.saveGame({ quiet: true });
      this.clearSelection();
      this.showSummary();
    }

    if (this.treeRevision !== w.revision) {
      this.trees.update();
      this.treeRevision = w.revision;
      this.updateHint();
    }
    setLodgeTier(this.base, w.lodge.tier);
    this.applySeasonLook();
    this.network.update();
    this.townView.update();
    this.transportView.update(dt);
    this.patrolView.update(dt);
    this.nightView.update();
    this.pumpEvents(dt);
    const selectedSkier = this.selection?.kind === 'skier' ? this.selection.id : null;
    this.skiersView.update(selectedSkier);
    this.overlays.updateMarkers(this.mode);
    this.edgeScroll(dt);
    this.view.stepTurn(dt);
    this.snow.update(dt);
    // Summer months fly by: keep the light at a steady early afternoon.
    this.view.setTimeOfDay(w.inSummer ? 13 * 60 : w.minutes);

    if (this.follow && selectedSkier != null) {
      const s = w.skiers.get(selectedSkier);
      if (s && (s.pose !== 'hidden' || s.state === 'riding')) {
        const t = this.view.target;
        t.x += (s.x - t.x) * Math.min(1, dt * 4);
        t.z += (s.z - t.z) * Math.min(1, dt * 4);
        t.y += (s.y - t.y) * Math.min(1, dt * 4);
        this.view.updateCamera();
      }
    }

    // While following a skier, keep them visible above the open card. Never shift
    // the view otherwise: moving the camera under a finger that is building feels like a jump.
    const lift = this.hud.cardOpen && this.follow ? 0.3 : 0;
    if (this.view.liftFraction !== lift) this.view.setLift(lift);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.25;
      this.hud.update(w);
      this.updateHint();
      if (this.selection && !this.pending && this.mode === 'explore') this.showInfoCard(false);
    }
    this.view.render();
    requestAnimationFrame((t) => this.frame(t));
  }
}

Game.prototype.pumpEvents = function pumpEvents(dt) {
  const w = this.world;
  for (const e of w.events) {
    if (e.seq > this.eventSeen && e.kind !== 'info') this.toastQueue.push(e);
  }
  this.eventSeen = Math.max(this.eventSeen, w.eventSeq || 0);
  this.toastTimer -= dt;
  if (this.toastTimer <= 0 && this.toastQueue.length && !this.hud.modalOpen) {
    const e = this.toastQueue.shift();
    this.hud.toast(e.text, e.kind === 'milestone' ? 'milestone' : e.kind === 'month' ? 'info' : e.kind === 'alert' ? 'error' : 'good', e.kind === 'alert' ? 4200 : 3000);
    this.toastTimer = 3.2;
  }
};

function inLot(r, p) {
  const u = (p.x + p.z) * Math.SQRT1_2;
  const v = (p.x - p.z) * Math.SQRT1_2;
  return u >= r.u0 && u <= r.u1 && v >= r.v0 && v <= r.v1;
}

function starsHtml(v) {
  const full = Math.round(v);
  let out = '';
  for (let k = 1; k <= 5; k++) out += k <= full ? ICONS.star : `<span class="off">${ICONS.star}</span>`;
  return `<span class="big-stars">${out}</span> ${v.toFixed(1)}`;
}

window.game = new Game();
