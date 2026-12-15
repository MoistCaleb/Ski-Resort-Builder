// The ski town: low-poly buildings in the valley, rebuilt whenever the town changes.

import * as THREE from 'three';
import { cabin, lambert } from './baseView.js';
import { BUILDINGS } from '../sim/town.js';
import { OFFICE } from '../sim/site.js';
import { PATH_WIDTH } from '../sim/paths.js';

const box = (w, h, d, color) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert(color));

function chimney(x, y, z) {
  const c = box(0.6, 1.6, 0.6, '#6d6a75');
  c.position.set(x, y, z);
  return c;
}

/** A striped shop awning over the front. */
function awning(w, y, z, a, b) {
  const g = new THREE.Group();
  const n = Math.max(3, Math.round(w / 0.8));
  for (let k = 0; k < n; k++) {
    const s = box(w / n, 0.12, 1.3, k % 2 ? a : b);
    s.position.set(-w / 2 + (w / n) * (k + 0.5), y, z + 0.6);
    s.rotation.x = 0.35;
    g.add(s);
  }
  return g;
}

function sign(w, y, z, color) {
  const s = box(w, 0.7, 0.15, color);
  s.position.set(0, y, z);
  return s;
}

function lamp(x, z, h = 3.2) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, h, 5), lambert('#2b2d35'));
  pole.position.y = h / 2;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffd98a' }));
  bulb.position.y = h + 0.1;
  g.add(pole, bulb);
  g.position.set(x, 0, z);
  return g;
}

const MODELS = {
  cabin() {
    const g = cabin(4.6, 4.4, 2.4, '#3f5f7a');
    g.add(chimney(1.1, 3.4, -0.8));
    const porch = box(4.8, 0.25, 1.2, '#8a6442');
    porch.position.set(0, 0.12, 2.8);
    g.add(porch);
    return g;
  },
  dorm() {
    const g = cabin(9, 5.6, 4.2, '#3f5f7a');
    // A second row of windows: two floors of bunks.
    for (let k = 0; k < 3; k++) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.9), new THREE.MeshBasicMaterial({ color: '#ffd98a' }));
      win.position.set(-3 + k * 3, 3.4, 2.81);
      g.add(win);
    }
    g.add(chimney(2.6, 5.4, -1), chimney(-2.6, 5.4, -1));
    return g;
  },
  rental() {
    const g = cabin(4.8, 4.4, 2.6, '#b2452f');
    g.add(awning(4.6, 2.3, 2.2, '#ffffff', '#b2452f'));
    // A rack of skis out front.
    const colors = ['#e4572e', '#2c6bd6', '#f3a712', '#2ec4b6', '#7b2cbf'];
    colors.forEach((c, k) => {
      const ski = box(0.18, 1.7, 0.08, c);
      ski.position.set(-1.9 + k * 0.32, 0.85, 3.4);
      ski.rotation.z = 0.12;
      g.add(ski);
    });
    const rail = box(1.9, 0.12, 0.12, '#5a3a26');
    rail.position.set(-1.25, 1.4, 3.3);
    g.add(rail);
    return g;
  },
  school() {
    const g = cabin(7.6, 5.4, 3, '#2c6bd6');
    g.add(sign(3.4, 2.4, 2.8, '#f4f7fc'));
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 5, 5), lambert('#d9dde4'));
    pole.position.set(4.3, 2.5, 2.6);
    const flag = box(1.4, 0.8, 0.05, '#e03c31');
    flag.position.set(5, 4.5, 2.6);
    // Little slalom cones for the first lesson.
    for (let k = 0; k < 4; k++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 6), lambert(k % 2 ? '#e03c31' : '#2c6bd6'));
      cone.position.set(-3 + k * 1.6, 0.3, 4.2 + (k % 2) * 0.5);
      g.add(cone);
    }
    g.add(pole, flag);
    return g;
  },
  cafe() {
    const g = cabin(4.8, 4.4, 2.6, '#c9852d');
    g.add(awning(4.6, 2.3, 2.2, '#ffffff', '#2e8b4e'), chimney(-1.2, 3.5, -0.8));
    for (const x of [-1.4, 1.2]) {
      const table = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.1, 8), lambert('#f4f7fc'));
      table.position.set(x, 0.75, 3.8);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.75, 5), lambert('#2b2d35'));
      leg.position.set(x, 0.37, 3.8);
      const umbrella = new THREE.Mesh(new THREE.ConeGeometry(0.9, 0.45, 8), lambert('#e03c31'));
      umbrella.position.set(x, 1.95, 3.8);
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 4), lambert('#2b2d35'));
      stick.position.set(x, 1.3, 3.8);
      g.add(table, leg, umbrella, stick);
    }
    return g;
  },
  bar() {
    const g = cabin(5.8, 4.6, 2.8, '#5e2f4a');
    g.add(chimney(1.6, 3.9, -0.8));
    const deck = box(6, 0.25, 1.6, '#8a6442');
    deck.position.set(0, 0.12, 3.1);
    // A fire pit with a warm glow.
    const pit = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.35, 8), lambert('#6d6a75'));
    pit.position.set(2.2, 0.18, 4.6);
    const fire = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.8, 6), new THREE.MeshBasicMaterial({ color: '#ff9f43' }));
    fire.position.set(2.2, 0.7, 4.6);
    g.add(deck, pit, fire);
    // String lights along the eaves.
    for (let k = 0; k < 7; k++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.12, 5, 4), new THREE.MeshBasicMaterial({ color: k % 2 ? '#ffd98a' : '#ff7f6e' }));
      b.position.set(-2.7 + k * 0.9, 2.75 - Math.sin((k / 6) * Math.PI) * 0.25, 3.3);
      g.add(b);
    }
    return g;
  },
  rink() {
    const g = new THREE.Group();
    const ice = box(10.6, 0.12, 7.4, '#d6ecfa');
    ice.position.y = 0.06;
    ice.receiveShadow = true;
    g.add(ice);
    const boards = [
      [10.8, 0, -3.8, 0.2],
      [10.8, 0, 3.8, 0.2],
      [7.8, -5.4, 0, 0.2],
      [7.8, 5.4, 0, 0.2],
    ];
    for (const [len, x, z] of boards) {
      const side = Math.abs(x) > 0;
      const b = box(side ? 0.2 : len, 0.6, side ? len : 0.2, '#f4f7fc');
      b.position.set(x, 0.3, z);
      g.add(b);
    }
    const hut = cabin(2.6, 2.2, 2, '#2c6bd6');
    hut.position.set(-6.6, 0, -3);
    g.add(hut, lamp(-5.8, 4.4), lamp(5.8, 4.4), lamp(5.8, -4.4));
    return g;
  },
  inn() {
    const g = cabin(10, 6.4, 4.6, '#2f5e4a');
    for (let k = 0; k < 4; k++) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.9), new THREE.MeshBasicMaterial({ color: '#ffd98a' }));
      win.position.set(-3.75 + k * 2.5, 3.8, 3.21);
      g.add(win);
    }
    g.add(sign(3.6, 2.6, 3.3, '#f3e2b3'), chimney(3, 6, -1.4), chimney(-3, 6, -1.4));
    const porch = box(4, 0.25, 1.6, '#8a6442');
    porch.position.set(0, 0.12, 4);
    g.add(porch, lamp(-2.4, 4.9, 2.2), lamp(2.4, 4.9, 2.2));
    return g;
  },
};

/** The ticket office: a little red booth with a counter and a TICKETS board. */
function ticketOffice() {
  const g = cabin(OFFICE.w, OFFICE.d, 2.6, '#b8322a');
  const counter = box(OFFICE.w - 1, 0.9, 0.5, '#e9e2d2');
  counter.position.set(0, 0.45, OFFICE.d / 2 + 0.25);
  const board = box(3.2, 0.7, 0.12, '#f3a712');
  board.position.set(0, 3.0, OFFICE.d / 2 + 0.2);
  const stripe = box(3.0, 0.16, 0.14, '#2b2930');
  stripe.position.set(0, 3.0, OFFICE.d / 2 + 0.22);
  g.add(counter, board, stripe, lamp(-OFFICE.w / 2 - 0.6, OFFICE.d / 2 + 0.6), lamp(OFFICE.w / 2 + 0.6, OFFICE.d / 2 + 0.6));
  return g;
}

const PATH_SUMMER = '#b8a07a';
const PATH_WINTER = '#c9bba6';

/** A path as a flat ribbon draped on the ground, with round ends so joins look tidy. */
function pathMesh(terrain, path, mat) {
  const { a, b } = path;
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const hw = PATH_WIDTH / 2;
  const nx = ((b.z - a.z) / len) * hw;
  const nz = (-(b.x - a.x) / len) * hw;
  const steps = Math.max(1, Math.ceil(len / 1.5));
  const pos = [];
  const v = (p, s) => {
    const x = p.x + nx * s;
    const z = p.z + nz * s;
    return [x, terrain.heightAt(x, z) + 0.1, z];
  };
  for (let k = 0; k < steps; k++) {
    const p0 = { x: a.x + ((b.x - a.x) * k) / steps, z: a.z + ((b.z - a.z) * k) / steps };
    const p1 = { x: a.x + ((b.x - a.x) * (k + 1)) / steps, z: a.z + ((b.z - a.z) * (k + 1)) / steps };
    const A = v(p0, -1);
    const B = v(p0, 1);
    const C = v(p1, 1);
    const D = v(p1, -1);
    pos.push(...A, ...C, ...B, ...A, ...D, ...C);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const g = new THREE.Group();
  const ribbon = new THREE.Mesh(geo, mat);
  ribbon.receiveShadow = true;
  g.add(ribbon);
  for (const end of [a, b]) {
    const cap = new THREE.Mesh(new THREE.CircleGeometry(hw, 12).rotateX(-Math.PI / 2), mat);
    cap.position.set(end.x, terrain.heightAt(end.x, end.z) + 0.1, end.z);
    cap.receiveShadow = true;
    g.add(cap);
  }
  return g;
}

export class TownView {
  constructor(world, parent) {
    this.world = world;
    this.group = new THREE.Group();
    parent.add(this.group);
    this.revision = -1;
  }

  update() {
    if (this.revision === this.world.revision) return;
    this.revision = this.world.revision;
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      c.traverse((o) => o.geometry?.dispose());
    }
    const w = this.world;
    // Paths first, so they sit under everything.
    this.pathMat = this.pathMat || new THREE.MeshLambertMaterial({ color: PATH_WINTER, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const path of w.paths.values()) this.group.add(pathMesh(w.terrain, path, this.pathMat));
    if (w.setup?.step !== 'office') {
      const o = w.terrain.base.office;
      const m = ticketOffice();
      m.position.set(o.x, o.y, o.z);
      m.rotation.y = Math.PI / 4;
      m.traverse((x) => {
        if (x.isMesh) x.castShadow = true;
      });
      this.group.add(m);
    }
    for (const b of this.world.town.values()) {
      const m = (MODELS[b.type] || MODELS.cabin)();
      m.position.set(b.x, b.y, b.z);
      m.rotation.y = Math.PI / 4;
      m.userData.buildingId = b.id;
      m.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      this.group.add(m);
    }
    this.setRoofSnow(this.roofs ?? true);
  }

  /** Snow on the roofs, like the lodge. */
  setRoofSnow(on) {
    this.roofs = on;
    this.pathMat?.color.set(on ? PATH_WINTER : PATH_SUMMER);
    this.group.traverse((o) => {
      if (o.name === 'snow') o.visible = on;
    });
  }
}

/** Size of a building's lot, for the placement preview. */
export function lotSize(type) {
  const s = BUILDINGS[type];
  return { w: s.w, d: s.d };
}
