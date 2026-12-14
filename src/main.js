// Game controller: connects the simulation, the 3D view, input and UI.

import * as THREE from 'three';
import './ui/style.css';
import { World } from './sim/world.js';
import { DIFFICULTIES, TRAIL_WIDTH, closestOnPath } from './sim/network.js';
import { METERS_PER_UNIT } from './sim/terrain.js';
import { MINUTES_PER_SECOND } from './sim/clock.js';
import { describeSkier, skierSummary } from './sim/skier.js';
import { SKILL_LEVELS, skillLevelIndex } from './sim/guests.js';
import { SceneView } from './render/scene.js';
import { ContoursView, TreesView, buildTerrainMesh } from './render/terrainView.js';
import { NetworkView } from './render/networkView.js';
import { SkiersView } from './render/skiersView.js';
import { Overlays } from './render/overlays.js';
import { Snowfall, buildBase } from './render/baseView.js';
import { Gestures } from './input/gestures.js';
import { Hud, esc } from './ui/hud.js';

const PREFERENCE_TEXT = {
  groomers: 'Loves smooth groomers',
  cruising: 'Likes easy cruising',
  steeps: 'Hunts for steep runs',
  scenery: 'Here for long, scenic runs',
  speed: 'Loves big vertical',
};

const m = (units) => `${Math.round((units * METERS_PER_UNIT) / 10) * 10} m`;

function sym(difficulty) {
  return `<i class="sym ${DIFFICULTIES[difficulty].key}"></i>`;
}

function moodColor(v) {
  return v > 66 ? '#3aa356' : v > 40 ? '#f0a530' : '#d64545';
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
    });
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

    const params = new URLSearchParams(location.search);
    this.newWorld(params.get('seed') || Math.floor(Math.random() * 1e9));
    this.last = performance.now();
    this.hudTimer = 0;
    requestAnimationFrame((t) => this.frame(t));
    this.showWelcome();
  }

  // ---------------------------------------------------------------- setup

  newWorld(seed) {
    this.world = new World(seed);
    this.world.speed = 1;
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
    this.root.add(buildTerrainMesh(terrain));
    this.contours = new ContoursView(terrain);
    this.root.add(this.contours.group);
    this.trees = new TreesView(terrain);
    this.root.add(this.trees.mesh);
    this.base = buildBase(terrain);
    this.root.add(this.base);
    this.network = new NetworkView(this.world, this.root);
    this.skiersView = new SkiersView(this.world, this.root);
    this.overlays = new Overlays(this.world, this.root);
    this.snow = new Snowfall(this.root, terrain.size);
    this.treeRevision = this.world.revision;

    const portrait = window.innerHeight > window.innerWidth;
    this.view.zoom = portrait ? 1.45 : 1.1;
    // Frame the mountain with the base area in view above the tool bar.
    this.view.target.set(terrain.size * 0.57, 12, terrain.size * 0.57);
    this.view.updateCamera();
    this.selection = null;
    this.follow = false;
    this.summaryShown = false;
    this.pending = null;
    this.drawing = false;
    this.draft = null;
    this.liftStart = null;
    this.setMode('explore');
  }

  // ---------------------------------------------------------------- modes

  setMode(mode) {
    this.mode = mode;
    this.clearDraft();
    this.liftStart = null;
    this.pending = null;
    this.overlays.clear();
    this.clearSelection();
    this.hud.setMode(mode);
    this.contours?.setEmphasis(mode === 'lift' || mode === 'trail');
    this.updateHint();
  }

  updateHint() {
    const w = this.world;
    let text = '';
    if (this.mode === 'explore') {
      text = w.lifts.size === 0
        ? 'Welcome! Tap Lift below to build your first chairlift.'
        : 'Tap a skier, trail or lift for details. Drag to move, pinch to zoom.';
    } else if (this.mode === 'lift') {
      text = this.liftStart
        ? 'Now tap where the top station goes, higher up the mountain.'
        : 'Tap where the bottom station goes. Inside the shaded base area, guests can walk to it.';
    } else if (this.mode === 'trail') {
      text = w.lifts.size === 0
        ? 'Build a lift first. Trails start at the top of a lift.'
        : 'Drag down from a lift top (white ring) or a trail. Lift your finger anytime to move the camera.';
    } else if (this.mode === 'remove') {
      text = 'Tap a trail or lift to remove it.';
    }
    this.hud.setHint(text);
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
    if (this.mode === 'trail') {
      const hit = this.groundAt(sx, sy);
      if (hit && this.world.lifts.size) this.hud.toast('Drag (don’t tap) to draw a trail downhill.');
    }
  }

  // Trail drawing works in strokes. Lifting your finger pauses the trail: move or
  // zoom the camera, then drag from the ring at its end to keep going. The trail is
  // offered for building as soon as it reaches a lift, another trail or the base area.

  onDragStart(sx, sy) {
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
    if (!this.drawing) return;
    this.endStroke(false);
  }

  /** A second finger touched down while drawing: pause so the camera can move. */
  onDrawInterrupted() {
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
       <div class="row"><span>To</span><b>${esc(endText)}</b></div>`,
      [
        { label: 'Cancel', kind: 'ghost', onClick: () => this.clearDraft() },
        { label: 'Undo', kind: 'ghost', onClick: () => this.undoStroke() },
        { label: 'Build trail', kind: 'primary', onClick: () => this.confirmTrail() },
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
    this.clearDraft();
    if (!result.ok) return this.hud.toast(result.error, 'error');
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
       <div class="sub">Two seats per chair</div>
       <div class="stats">
         <div class="stat"><b>${m(lift.length)}</b><span>Length</span></div>
         <div class="stat"><b>${m(lift.vertical)}</b><span>Vertical</span></div>
         <div class="stat"><b>${Math.round(lift.rideSeconds * MINUTES_PER_SECOND)} min</b><span>Ride</span></div>
       </div>
       <div class="row"><span>Towers</span><b>${lift.towers.length - 2}</b></div>
       ${inValley ? '' : '<div class="warn">This bottom station is outside the shaded base area, so guests can’t walk to it. Skiers will only reach it by a trail that ends there.</div>'}`,
      [
        { label: 'Cancel', kind: 'ghost', onClick: () => this.cancelPending() },
        { label: 'Build lift', kind: 'primary', onClick: () => this.confirmLift() },
      ],
      { closable: false },
    );
  }

  confirmLift() {
    if (!this.pending || this.pending.kind !== 'lift') return;
    const result = this.world.addLift(this.pending.a, this.pending.b);
    this.cancelPending();
    if (!result.ok) return this.hud.toast(result.error, 'error');
    this.hud.toast(`${result.lift.name} is built! Now draw a trail from its top.`, 'good', 3500);
    // Guide new players straight into trail drawing.
    if (this.world.trails.size === 0) this.setMode('trail');
  }

  // ---------------------------------------------------------------- selection

  selectAt(sx, sy, removing = false) {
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
      for (const st of [lift.bottom, lift.top]) {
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
      if (c.dist < TRAIL_WIDTH / 2 + 1.2) consider(c.dist, { kind: 'trail', id: trail.id });
    }
    return best ? best.sel : null;
  }

  select(sel, removing = false) {
    this.selection = sel;
    this.follow = false;
    this.network.setHighlight(sel.kind === 'skier' ? null : sel);
    if (removing) return this.showRemoveCard(sel);
    this.showInfoCard(true);
  }

  clearSelection() {
    this.selection = null;
    this.follow = false;
    this.network?.setHighlight(null);
    if (!this.pending) this.hud.hideCard();
  }

  showRemoveCard(sel) {
    const thing = sel.kind === 'lift' ? this.world.lifts.get(sel.id) : this.world.trails.get(sel.id);
    if (!thing) return;
    this.hud.showCard(
      `<h2>Remove ${esc(thing.name)}?</h2><div class="sub">Skiers on it will walk back to the base.</div>`,
      [
        { label: 'Keep it', kind: 'ghost', onClick: () => this.clearSelection() },
        {
          label: 'Remove',
          kind: 'danger',
          onClick: () => {
            if (sel.kind === 'lift') this.world.removeLift(sel.id);
            else this.world.removeTrail(sel.id);
            this.clearSelection();
            this.hud.toast(`${thing.name} removed.`);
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
    }
    if (fresh) this.hud.showCard(body, buttons);
    else this.hud.updateCardBody(body);
  }

  skierCard(skier) {
    const s = skierSummary(skier);
    const lvl = skillLevelIndex(s.skill);
    const lo = lvl === 0 ? 0 : SKILL_LEVELS[lvl].min;
    const hi = lvl < SKILL_LEVELS.length - 1 ? SKILL_LEVELS[lvl + 1].min : 4.6;
    const progress = Math.max(0, Math.min(1, (s.skill - lo) / (hi - lo)));
    const next = lvl < SKILL_LEVELS.length - 1 ? `to ${SKILL_LEVELS[lvl + 1].name}` : 'maxed out';
    const visit = s.visits === 1 ? 'First visit' : `Visit #${s.visits}`;
    const improved = s.improved > 0.005 ? ` <span style="color:#3aa356">▲ ${Math.round(s.improved * 100)}</span>` : '';
    const kmh = skier.state === 'skiing' ? Math.round(skier.speed * 12) : 0;
    const meter = (label, value, color) =>
      `<div class="meter"><span>${esc(label)}</span><div class="bar"><i style="width:${Math.max(0, Math.min(100, value))}%;background:${color}"></i></div></div>`;
    return `<h2><i class="swatch" style="background:${skier.guest.jacket}"></i>${esc(s.name)}<span class="badge">${esc(s.level)}${improved}</span></h2>
      <div class="sub">${esc(visit)} · ${esc(PREFERENCE_TEXT[s.preference] || '')}</div>
      <div class="meters">
        ${meter(next.replace(/^to /, 'Next: '), progress * 100, '#5a7bb5')}
        ${meter(`Mood: ${moodWord(s.mood)}`, s.mood, moodColor(s.mood))}
        ${meter('Energy', s.energy, '#f0a530')}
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
      <div class="row"><span>Skiing it now</span><b>${this.world.skiersOnTrail(trail.id)}</b></div>
      ${warnings.map((w) => `<div class="warn">${esc(w)}</div>`).join('')}`;
  }

  liftCard(lift) {
    const w = this.world;
    const tops = w.liftTopOptions(lift.id);
    const inValley = w.terrain.isBaseArea(lift.bottom.x, lift.bottom.z);
    const wait = w.waitMinutes(lift);
    const warnings = [];
    if (!tops.length) warnings.push('No trails start at the top, so skiers won’t ride it. Draw one with the Trail tool.');
    if (!inValley) warnings.push('The bottom station is outside the base area, so skiers can only reach it by a trail that ends there.');
    return `<h2>${esc(lift.name)}</h2>
      <div class="sub">Double chairlift</div>
      <div class="stats">
        <div class="stat"><b>${m(lift.length)}</b><span>Length</span></div>
        <div class="stat"><b>${m(lift.vertical)}</b><span>Vertical</span></div>
        <div class="stat"><b>${Math.round(lift.rideSeconds * MINUTES_PER_SECOND)} min</b><span>Ride</span></div>
      </div>
      <div class="row"><span>In line</span><b>${lift.queue.length} ${lift.queue.length ? `· ~${Math.round(wait)} min wait` : ''}</b></div>
      <div class="row"><span>Riding now</span><b>${w.ridersOnLift(lift.id)}</b></div>
      <div class="row"><span>Trails from the top</span><b>${tops.length}</b></div>
      ${warnings.map((x) => `<div class="warn">${esc(x)}</div>`).join('')}`;
  }

  // ---------------------------------------------------------------- menus

  showWelcome() {
    this.world.speed = 0;
    this.hud.showModal(
      `<h1>Ski Resort Builder</h1>
       <p>A fresh mountain, an empty valley, and skiers on the way.</p>
       <ol>
         <li><b>Lift:</b> tap the valley, then tap up the mountain.</li>
         <li><b>Trail:</b> drag from the lift top back down to the valley.</li>
         <li>Watch skiers pick runs that suit their skill, and get better each visit.</li>
       </ol>
       <div class="tip">Difficulty is worked out from the slope: <b>green</b> &lt; 14°, <b>blue</b> &lt; 23°, <b>black</b> &lt; 31°, then <b>double black</b>. Traverse across the slope to make a trail easier.</div>`,
      [{ label: 'Start building', kind: 'primary', onClick: () => { this.hud.hideModal(); this.world.speed = 1; } }],
    );
  }

  openMenu() {
    const prevSpeed = this.world.speed;
    this.world.speed = 0;
    this.hud.showModal(
      `<h2>Menu</h2><p>Mountain seed: <b>${this.world.seed}</b></p>`,
      [
        { label: 'New mountain', kind: 'danger', onClick: () => { this.hud.hideModal(); this.newWorld(Math.floor(Math.random() * 1e9)); } },
        { label: 'How to play', kind: 'ghost', onClick: () => this.showWelcome() },
        { label: 'Resume', kind: 'primary', onClick: () => { this.hud.hideModal(); this.world.speed = prevSpeed || 1; } },
      ],
    );
  }

  showSummary() {
    const s = this.world.lastSummary;
    const tips = [];
    if (s.noLiftLeft) tips.push(`${s.noLiftLeft} guests left because there was nothing to ski. Build a lift from the valley and a trail back down.`);
    if (s.falls > s.runs * 0.25 && s.runs > 0) tips.push('Lots of falls. Beginners need gentle green runs. Try traversing across the slope.');
    if (s.longestWait > 20) tips.push('Long lift lines. Another lift would spread the crowd.');
    if (s.hiked > 3) tips.push('Some skiers had to walk down. Check for dead ends and lifts without trails.');
    if (!tips.length && s.runs > 0) tips.push('Nice day! A bigger network brings more guests tomorrow.');
    const mood = s.avgMood;
    this.hud.showModal(
      `<h2>Day ${s.day} wrap-up</h2>
       <div class="stats">
         <div class="stat"><b>${s.visitors}</b><span>Visitors</span></div>
         <div class="stat"><b>${s.runs}</b><span>Runs</span></div>
         <div class="stat"><b style="color:${mood == null ? 'inherit' : moodColor(mood)}">${mood == null ? '–' : moodWord(mood)}</b><span>Mood</span></div>
         <div class="stat"><b>${s.returning}</b><span>Returning</span></div>
         <div class="stat"><b>${s.levelUps}</b><span>Leveled up</span></div>
         <div class="stat"><b>${s.falls}</b><span>Falls</span></div>
       </div>
       <div class="row"><span>Injuries</span><b>${s.injuries}</b></div>
       <div class="row"><span>Longest wait</span><b>${Math.round(s.longestWait)} min</b></div>
       ${tips.map((t) => `<div class="tip">${esc(t)}</div>`).join('')}`,
      [{ label: `Start day ${s.day + 1}`, kind: 'primary', onClick: () => { this.hud.hideModal(); this.world.nextDay(); this.summaryShown = false; } }],
    );
  }

  // ---------------------------------------------------------------- loop

  frame(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const w = this.world;
    w.update(dt);

    if (w.phase === 'summary' && !this.summaryShown) {
      this.summaryShown = true;
      this.clearSelection();
      this.showSummary();
    }

    if (this.treeRevision !== w.revision) {
      this.trees.update();
      this.treeRevision = w.revision;
      this.updateHint();
    }
    this.network.update();
    const selectedSkier = this.selection?.kind === 'skier' ? this.selection.id : null;
    this.skiersView.update(selectedSkier);
    this.overlays.updateMarkers(this.mode);
    this.edgeScroll(dt);
    this.snow.update(dt);
    this.view.setTimeOfDay(w.minutes);

    if (this.follow && selectedSkier != null) {
      const s = w.skiers.get(selectedSkier);
      if (s && s.pose !== 'hidden') {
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
      if (this.selection && !this.pending && this.mode === 'explore') this.showInfoCard(false);
    }
    this.view.render();
    requestAnimationFrame((t) => this.frame(t));
  }
}

window.game = new Game();
