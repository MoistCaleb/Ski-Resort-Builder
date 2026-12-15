// The parking lot (it grows with each upgrade), the cars that fill it through the
// day, the bus stop, and a bus for each line driving the access road.

import * as THREE from 'three';
import { lambert } from './baseView.js';
import { BUS_LINES, BUS_ORDER, GUESTS_PER_CAR, LOT_DEPTH, PARKING_TIERS, busPose, busStop, parkingCapacity } from '../sim/transport.js';
import { roadPoints } from '../sim/town.js';

const CAR_COLORS = ['#e4572e', '#29335c', '#f3a712', '#669bbc', '#a8c686', '#f4f7fc', '#3d405b', '#8c2f39'];
const box = (w, h, d, color) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert(color));

/** The access road: a ribbon along the road's centerline. */
function buildRoad(terrain) {
  const pts = roadPoints(terrain);
  const half = 1.8;
  const pos = [];
  const side = (i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { nx: (b.z - a.z) / len, nz: -(b.x - a.x) / len };
  };
  const at = (i, s) => {
    const p = pts[i];
    const n = side(i);
    const x = p.x + n.nx * half * s;
    const z = p.z + n.nz * half * s;
    return [x, terrain.heightAt(x, z) + 0.08, z];
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = at(i, -1);
    const b = at(i, 1);
    const c = at(i + 1, 1);
    const d = at(i + 1, -1);
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const road = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: '#7d7f8a', side: THREE.DoubleSide }));
  road.receiveShadow = true;
  return road;
}

function car(color) {
  const g = new THREE.Group();
  const body = box(1.4, 0.55, 2.4, color);
  body.position.y = 0.4;
  const cab = box(1.2, 0.45, 1.3, '#cfe3f2');
  cab.position.set(0, 0.88, -0.1);
  const snow = box(1.22, 0.1, 1.32, '#f4f7fc');
  snow.name = 'snow';
  snow.position.set(0, 1.15, -0.1);
  g.add(body, cab, snow);
  return g;
}

function bus(color) {
  const g = new THREE.Group();
  const body = box(1.9, 1.7, 6, color);
  body.position.y = 1.15;
  const band = box(1.94, 0.6, 5.2, '#cfe3f2');
  band.position.set(0, 1.45, 0.2);
  const front = box(1.7, 0.7, 0.05, '#cfe3f2');
  front.position.set(0, 1.5, 3.01);
  const snow = box(1.8, 0.12, 5.6, '#f4f7fc');
  snow.name = 'snow';
  snow.position.y = 2.06;
  for (const z of [-1.9, 1.9]) {
    for (const x of [-0.95, 0.95]) {
      const wheel = box(0.3, 0.7, 0.7, '#2b2930');
      wheel.position.set(x, 0.35, z);
      g.add(wheel);
    }
  }
  g.add(body, band, front, snow);
  return g;
}

function shelter() {
  const g = new THREE.Group();
  const roof = box(3.2, 0.2, 1.6, '#2c6bd6');
  roof.position.y = 2.3;
  const back = box(3.2, 1.6, 0.12, '#cfe3f2');
  back.position.set(0, 1.2, -0.7);
  const snow = box(3.1, 0.1, 1.5, '#f4f7fc');
  snow.name = 'snow';
  snow.position.y = 2.45;
  const post = box(0.12, 2.6, 0.12, '#4d4a57');
  post.position.set(1.9, 1.3, 0.6);
  const signBoard = box(0.8, 0.8, 0.08, '#f3a712');
  signBoard.position.set(1.9, 2.7, 0.6);
  g.add(roof, back, snow, post, signBoard);
  return g;
}

export class TransportView {
  constructor(world, parent) {
    this.world = world;
    this.group = new THREE.Group();
    parent.add(this.group);
    this.tier = -1;
    this.lines = '';
    this.roofs = true;
    this.buses = new Map();
    this.fillTimer = 0;
  }

  _buildLot(tier) {
    if (this.lot) {
      this.group.remove(this.lot);
      this.lot.traverse((o) => o.geometry?.dispose());
    }
    const t = this.world.terrain;
    const P = t.base.parking;
    const spec = PARKING_TIERS[tier];
    const g = new THREE.Group();
    g.position.set(P.x, P.y, P.z);
    g.rotation.y = Math.PI / 4;
    const surface = box(spec.w, 0.12, LOT_DEPTH, tier === 0 ? '#a39d92' : '#7d7f8a');
    surface.position.y = 0.05;
    g.add(surface);
    // Parking lines on paved lots.
    if (tier > 0) {
      const lineMat = lambert('#e9e6dc');
      const n = Math.floor((spec.w - 1.4) / 2.6);
      for (let c = 0; c <= n; c++) {
        const x = (c - n / 2) * 2.6;
        for (const z of [-2.4, 2.4]) {
          const l = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 2.6), lineMat);
          l.position.set(x, 0.12, z);
          g.add(l);
        }
      }
    }
    // Car slots: two rows on the ground, two more on the garage deck.
    const slots = [];
    const cols = Math.floor((spec.w - 1.4) / 2.6);
    const decks = spec.decks || 1;
    const DECK_H = 2.5;
    if (decks > 1) {
      const deck = box(spec.w, 0.35, LOT_DEPTH, '#9a9aa2');
      deck.position.y = DECK_H;
      const wall = box(spec.w, 0.6, 0.25, '#b4b4bb');
      wall.position.set(0, DECK_H + 0.45, LOT_DEPTH / 2 - 0.12);
      const backWall = wall.clone();
      backWall.position.z = -LOT_DEPTH / 2 + 0.12;
      g.add(deck, wall, backWall);
      for (let x = -spec.w / 2 + 1; x <= spec.w / 2 - 1; x += 5) {
        for (const z of [-LOT_DEPTH / 2 + 0.4, 0, LOT_DEPTH / 2 - 0.4]) {
          const pillar = box(0.4, DECK_H, 0.4, '#b4b4bb');
          pillar.position.set(x, DECK_H / 2, z);
          g.add(pillar);
        }
      }
      const ramp = box(3, 0.3, LOT_DEPTH - 1, '#8e8e96');
      ramp.position.set(spec.w / 2 + 1.4, DECK_H / 2, 0);
      ramp.rotation.z = Math.atan2(DECK_H, 3) * 0.9;
      g.add(ramp);
      const sign = box(2.4, 1, 0.15, '#2c6bd6');
      sign.position.set(-spec.w / 2 + 2, DECK_H + 1.4, LOT_DEPTH / 2 - 0.1);
      g.add(sign);
    }
    for (let d = decks - 1; d >= 0; d--) {
      for (let c = 0; c < cols; c++) {
        for (const z of [-2.4, 2.4]) {
          const x = (c - (cols - 1) / 2) * 2.6;
          const m = car(CAR_COLORS[(c * 3 + d * 5 + (z > 0 ? 2 : 0)) % CAR_COLORS.length]);
          m.position.set(x, d * DECK_H + (d ? 0.2 : 0.06), z);
          m.rotation.y = z > 0 ? Math.PI : 0;
          m.visible = false;
          g.add(m);
          slots.push(m);
        }
      }
    }
    // Fill order: scattered, so a part-full lot looks natural; the deck fills last.
    const ground = slots.filter((m) => m.position.y < 1);
    const upper = slots.filter((m) => m.position.y >= 1);
    const shuffle = (arr) => arr.map((m, i) => [((i * 7919) % 101) / 101, m]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
    this.slots = [...shuffle(ground), ...shuffle(upper)];
    g.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.lot = g;
    this.group.add(g);
    this.filled = -1;
  }

  _buildStop() {
    const t = this.world.terrain;
    const s = busStop(t);
    const m = shelter();
    m.position.set(s.x, t.heightAt(s.x, s.z), s.z);
    m.rotation.y = Math.PI / 4;
    this.stop = m;
    this.group.add(m);
  }

  _syncBuses() {
    const owned = BUS_ORDER.filter((id) => this.world.buses?.[id]);
    const key = owned.join(',');
    if (key === this.lines) return;
    this.lines = key;
    for (const [id, m] of this.buses) {
      if (!owned.includes(id)) {
        this.group.remove(m);
        m.traverse((o) => o.geometry?.dispose());
        this.buses.delete(id);
      }
    }
    for (const id of owned) {
      if (this.buses.has(id)) continue;
      const m = bus(BUS_LINES[id].color);
      m.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      this.group.add(m);
      this.buses.set(id, m);
    }
    if (owned.length && !this.stop) this._buildStop();
    this.setRoofSnow(this.roofs);
  }

  /** How full the lot looks: today's drivers still here, or a handful of summer cars. */
  _fill() {
    const w = this.world;
    if (w.inSummer) return 0.08;
    if (w.phase !== 'running') return 0;
    let here = 0;
    for (const s of w.skiers.values()) if (s.arrivedBy === 'car' || s.arrivedBy == null) here++;
    // Staff cars are always there.
    return Math.min(1, (here / GUESTS_PER_CAR + 3) / (parkingCapacity(w) / GUESTS_PER_CAR));
  }

  update(dt = 0) {
    const w = this.world;
    const tier = w.parking?.tier || 0;
    const P = w.terrain.base.parking;
    const placeKey = `${P.x.toFixed(2)},${P.z.toFixed(2)}:${JSON.stringify(w.terrain.base.road || null)}`;
    if (tier !== this.tier || placeKey !== this.placeKey) {
      if (placeKey !== this.placeKey) {
        this.placeKey = placeKey;
        if (this.road) {
          this.group.remove(this.road);
          this.road.geometry.dispose();
        }
        this.road = buildRoad(w.terrain);
        this.group.add(this.road);
        if (this.stop) {
          this.group.remove(this.stop);
          this.stop = null;
          this.lines = '';
        }
      }
      this.tier = tier;
      this._buildLot(tier);
      this.setRoofSnow(this.roofs);
    }
    // During setup the lot and road appear once they're placed.
    const placed = !w.setup;
    this.lot.visible = placed || w.setup.step === 'road';
    this.road.visible = placed;
    this._syncBuses();
    this.fillTimer -= dt;
    if (this.fillTimer <= 0) {
      this.fillTimer = 0.5;
      // Each model car stands for several real ones: ease the curve so a busy lot looks busy.
      const n = Math.round(Math.pow(this._fill(), 0.6) * this.slots.length);
      if (n !== this.filled) {
        this.filled = n;
        this.slots.forEach((m, i) => {
          m.visible = i < n;
        });
      }
    }
    const t = w.terrain;
    BUS_ORDER.forEach((id, k) => {
      const m = this.buses.get(id);
      if (!m) return;
      const pose = !w.inSummer && w.buses[id]?.on ? busPose(t, k, w.minutes) : null;
      m.visible = !!pose;
      if (!pose) return;
      // Buses in the bay park side by side.
      let { x, z } = pose;
      if (pose.parked) {
        // Side by side, away from the shelter.
        x -= Math.cos(pose.heading) * k * 2.4;
        z += Math.sin(pose.heading) * k * 2.4;
      }
      m.position.set(x, t.heightAt(x, z) + 0.05, z);
      m.rotation.y = pose.heading;
    });
  }

  setRoofSnow(on) {
    this.roofs = on;
    this.group.traverse((o) => {
      if (o.name === 'snow') o.visible = on;
    });
  }
}
