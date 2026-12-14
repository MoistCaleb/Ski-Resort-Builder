// Trails (tinted ribbons with difficulty signs) and lifts (stations, towers, cables, chairs).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DIFFICULTIES, LIFT_TYPES, cablePoint, difficultyForSlope } from '../sim/network.js';
import { colored, isSnowy } from './terrainView.js';

const SNOW = new THREE.Color('#ffffff');
// A trail in summer is a mown strip through the meadow.
const MOWN = new THREE.Color('#a6c873');
const GRASS = new THREE.Color('#8aae5c');

export function difficultyTint(id) {
  const base = new THREE.Color(DIFFICULTIES[id].color);
  return SNOW.clone().lerp(base, id >= 2 ? 0.38 : 0.52);
}

/** A ribbon that follows the ground along a path. colors: one THREE.Color per point. */
export function ribbonGeometry(terrain, path, width, lift, colors, fadeEdges = false) {
  const edgeColor = new THREE.Color();
  const positions = [];
  const cols = [];
  const indices = [];
  const half = width / 2;
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + 1)];
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const px = -dz;
    const pz = dx;
    // Taper the very ends so joins look tidy.
    for (const k of [-1, -0.5, 0, 0.5, 1]) {
      const x = path[i].x + px * half * k;
      const z = path[i].z + pz * half * k;
      positions.push(x, terrain.heightAt(x, z) + lift, z);
      let c = colors[i];
      if (fadeEdges && Math.abs(k) === 1) c = edgeColor.copy(c).lerp(Array.isArray(fadeEdges) ? fadeEdges[i] : SNOW, 0.6);
      cols.push(c.r, c.g, c.b);
    }
    if (i > 0) {
      const r0 = (i - 1) * 5;
      const r1 = i * 5;
      for (let k = 0; k < 4; k++) {
        indices.push(r0 + k, r0 + k + 1, r1 + k, r0 + k + 1, r1 + k + 1, r1 + k);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function signMesh(difficulty) {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 2.2, 5),
    new THREE.MeshLambertMaterial({ color: '#6b4a36' }),
  );
  pole.position.y = 1.1;
  group.add(pole);
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 0.1), new THREE.MeshLambertMaterial({ color: '#fbf7ee' }));
  board.position.y = 2.2;
  group.add(board);
  const color = DIFFICULTIES[difficulty].color;
  const mat = new THREE.MeshBasicMaterial({ color });
  const shapes = [];
  if (difficulty === 0) shapes.push([new THREE.CircleGeometry(0.38, 14), 0, 0]);
  if (difficulty === 1) shapes.push([new THREE.PlaneGeometry(0.66, 0.66), 0, 0]);
  if (difficulty === 2) shapes.push([new THREE.PlaneGeometry(0.5, 0.5), Math.PI / 4, 0]);
  if (difficulty === 3) {
    shapes.push([new THREE.PlaneGeometry(0.34, 0.34), Math.PI / 4, -0.27]);
    shapes.push([new THREE.PlaneGeometry(0.34, 0.34), Math.PI / 4, 0.27]);
  }
  for (const [geo, rot, offX] of shapes) {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.z = rot;
    m.position.set(offX, 2.2, 0.06);
    group.add(m);
  }
  // Face the fixed camera.
  group.rotation.y = Math.PI / 4;
  return group;
}

function stationMesh(color) {
  const g = new THREE.Group();
  const walls = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.6, 2.6), new THREE.MeshLambertMaterial({ color: '#a8754f', flatShading: true }));
  walls.position.y = 0.8;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.2, 4), new THREE.MeshLambertMaterial({ color, flatShading: true }));
  roof.position.y = 2.2;
  roof.rotation.y = Math.PI / 4;
  const snow = new THREE.Mesh(new THREE.ConeGeometry(1.2, 0.6, 4), new THREE.MeshLambertMaterial({ color: '#f4f7fc', flatShading: true }));
  snow.position.y = 2.55;
  snow.rotation.y = Math.PI / 4;
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.2, 10), new THREE.MeshLambertMaterial({ color: '#3b3f4a' }));
  wheel.position.y = 3.05;
  snow.name = 'snow';
  g.add(walls, roof, snow, wheel);
  return g;
}

function chairGeometry(width, color) {
  const hanger = new THREE.BoxGeometry(0.08, 1.15, 0.08).translate(0, 0.6, 0);
  const seat = new THREE.BoxGeometry(width, 0.1, 0.55).translate(0, 0, 0.05);
  const back = new THREE.BoxGeometry(width, 0.55, 0.08).translate(0, 0.28, -0.22);
  const bar = new THREE.BoxGeometry(width, 0.06, 0.06).translate(0, 0.45, 0.32);
  return mergeGeometries([
    colored(hanger, '#3b3f4a'),
    colored(seat, color),
    colored(back, color),
    colored(bar, '#3b3f4a'),
  ]);
}

function cabinGeometry() {
  const hanger = new THREE.BoxGeometry(0.1, 1.0, 0.1).translate(0, 1.45, 0);
  const grip = new THREE.BoxGeometry(0.5, 0.15, 0.15).translate(0, 1.95, 0);
  const body = new THREE.BoxGeometry(1.7, 1.1, 1.5).translate(0, 0.3, 0);
  const glass = new THREE.BoxGeometry(1.74, 0.45, 1.54).translate(0, 0.55, 0);
  const roof = new THREE.BoxGeometry(1.5, 0.15, 1.3).translate(0, 0.92, 0);
  return mergeGeometries([
    colored(hanger, '#3b3f4a'),
    colored(grip, '#3b3f4a'),
    colored(body, '#33457a'),
    colored(glass, '#cfe3f2'),
    colored(roof, '#f4f7fc'),
  ]).translate(0, -0.6, 0);
}

const CARRIER_GEO = {
  double: chairGeometry(1.3, '#d94f3d'),
  quad: chairGeometry(2.4, '#2f8f9d'),
  hsquad: chairGeometry(2.4, '#e0a42c'),
  gondola: cabinGeometry(),
};

/** Orange cones: a structure closed for work. */
function conesMesh() {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: '#f07a2a', flatShading: true });
  const band = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true });
  for (const x of [-0.9, 0.9]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.95, 8), mat);
    cone.position.set(x, 0.48, 0);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.14, 8), band);
    stripe.position.set(x, 0.55, 0);
    g.add(cone, stripe);
  }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 0.08), mat);
  bar.position.y = 0.7;
  g.add(bar);
  return g;
}

/** Orange safety fencing along both edges of a trail's steeper sections. */
function netsGeometry(terrain, trail) {
  const positions = [];
  const indices = [];
  const half = trail.width / 2 + 0.2;
  const path = trail.path;
  for (const side of [-1, 1]) {
    let prev = null;
    for (let i = 0; i < path.length; i++) {
      const steep = (trail.slopes[i] || 0) > 18;
      if (!steep) {
        prev = null;
        continue;
      }
      const a = path[Math.max(0, i - 1)];
      const b = path[Math.min(path.length - 1, i + 1)];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const x = path[i].x + (-dz / len) * half * side;
      const z = path[i].z + (dx / len) * half * side;
      const y = terrain.heightAt(x, z);
      const base = positions.length / 3;
      positions.push(x, y + 0.15, z, x, y + 0.95, z);
      if (prev !== null) indices.push(prev, base, prev + 1, prev + 1, base, base + 1);
      prev = base;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export class NetworkView {
  constructor(world, scene) {
    this.world = world;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.revision = -1;
    this.snowline = -Infinity; // height above which there is snow (set by the season)
    const chairMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.carriers = {};
    for (const [type, geo] of Object.entries(CARRIER_GEO)) {
      const mesh = new THREE.InstancedMesh(geo, chairMat, 1500);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      scene.add(mesh);
      this.carriers[type] = mesh;
    }
    this.highlight = new THREE.Group();
    scene.add(this.highlight);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
    this._up = new THREE.Vector3(0, 1, 0);
  }

  rebuild() {
    const world = this.world;
    const terrain = world.terrain;
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      child.traverse((o) => o.geometry?.dispose());
    }

    const trailMat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    const netMat = new THREE.MeshLambertMaterial({ color: '#f07a2a', transparent: true, opacity: 0.75, side: THREE.DoubleSide });
    for (const trail of world.trails.values()) {
      let tint = difficultyTint(trail.difficulty);
      // Ungroomed snow looks washed out; nightly grooming gives a crisp corduroy color.
      if (trail.grooming === 0) tint = tint.clone().lerp(SNOW, 0.45);
      if (trail.grooming === 2) tint = tint.clone().lerp(new THREE.Color(DIFFICULTIES[trail.difficulty].color), 0.12);
      const line = this.snowline;
      const summerTint = MOWN.clone().lerp(new THREE.Color(DIFFICULTIES[trail.difficulty].color), 0.1);
      // Made snow keeps a trail white even where the hillside around it has gone bare.
      const made = !world.inSummer && (trail.made || 0) > 5;
      const snowy = trail.path.map((p) => made || isSnowy(line, p.x, p.y, p.z));
      const colors = snowy.map((s) => (s ? tint : summerTint));
      const edges = snowy.map((s) => (s ? SNOW : GRASS));
      const mesh = new THREE.Mesh(ribbonGeometry(terrain, trail.path, trail.width, 0.12, colors, edges), trailMat);
      mesh.renderOrder = 1;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      if (trail.nets) {
        const nets = new THREE.Mesh(netsGeometry(terrain, trail), netMat);
        nets.renderOrder = 2;
        this.group.add(nets);
      }
      // Sign a little way down from the start, beside the trail.
      const p = trail.path[Math.min(trail.path.length - 1, 4)];
      const q = trail.path[Math.min(trail.path.length - 1, 5)];
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const len = Math.hypot(dx, dz) || 1;
      const sx = p.x + (-dz / len) * (trail.width / 2 + 0.6);
      const sz = p.z + (dx / len) * (trail.width / 2 + 0.6);
      const sign = signMesh(trail.difficulty);
      sign.position.set(sx, terrain.heightAt(sx, sz), sz);
      this.group.add(sign);
      if (trail.closed) {
        const c = trail.path[Math.min(trail.path.length - 1, 2)];
        const cones = conesMesh();
        cones.position.set(c.x, terrain.heightAt(c.x, c.z), c.z);
        cones.rotation.y = Math.atan2(dx, dz);
        this.group.add(cones);
      }
    }

    const cableMat = new THREE.LineBasicMaterial({ color: '#2b2d35' });
    const towerMat = new THREE.MeshLambertMaterial({ color: '#5b6270', flatShading: true });
    for (const lift of world.lifts.values()) {
      const yaw = Math.atan2(lift.dirX, lift.dirZ);
      const spec = LIFT_TYPES[lift.type];
      const gauge = spec.gauge;
      const bottom = stationMesh(spec.color);
      bottom.scale.set(gauge / 1.8 * 0.8 + 0.2, 1, 1);
      bottom.position.set(lift.bottom.x, lift.bottom.y, lift.bottom.z);
      bottom.rotation.y = yaw;
      if (lift.closed) {
        const cones = conesMesh();
        cones.position.set(lift.bottom.x - lift.dirX * 3, lift.bottom.y, lift.bottom.z - lift.dirZ * 3);
        cones.rotation.y = yaw;
        this.group.add(cones);
      }
      const top = stationMesh(spec.color);
      top.scale.copy(bottom.scale);
      top.position.set(lift.top.x, lift.top.y, lift.top.z);
      top.rotation.y = yaw;
      // Snow on the station roofs only where the ground is snowy.
      bottom.getObjectByName('snow').visible = isSnowy(this.snowline, lift.bottom.x, lift.bottom.y, lift.bottom.z);
      top.getObjectByName('snow').visible = isSnowy(this.snowline, lift.top.x, lift.top.y, lift.top.z);
      this.group.add(bottom, top);
      // Mid-stations: a slightly smaller station where the cable passes through.
      for (const st of lift.stops || []) {
        const mid = stationMesh(spec.color);
        mid.scale.set(bottom.scale.x, 0.85, 0.85);
        mid.position.set(st.x, st.y, st.z);
        mid.rotation.y = yaw;
        mid.getObjectByName('snow').visible = isSnowy(this.snowline, st.x, st.y, st.z);
        this.group.add(mid);
      }
      for (const t of lift.towers.slice(1, -1)) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, t.height + 0.4, 6), towerMat);
        pole.position.set(t.x, t.ground + (t.height + 0.4) / 2 - 0.4, t.z);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(gauge + 0.6, 0.16, 0.2), towerMat);
        arm.position.set(t.x, t.y, t.z);
        arm.rotation.y = yaw;
        this.group.add(pole, arm);
      }
      for (const side of [gauge / 2, -gauge / 2]) {
        const pts = [];
        const n = Math.max(8, Math.ceil(lift.length));
        for (let k = 0; k <= n; k++) {
          const c = cablePoint(lift, k / n);
          pts.push(new THREE.Vector3(c.x - lift.dirZ * side, c.y, c.z + lift.dirX * side));
        }
        this.group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat));
      }
    }
    this.group.traverse((o) => {
      if (o.isMesh && o.renderOrder === 0) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.revision = world.revision;
  }

  update() {
    if (this.revision !== this.world.revision) this.rebuild();
    const counts = {};
    for (const type in this.carriers) counts[type] = 0;
    for (const lift of this.world.lifts.values()) {
      const mesh = this.carriers[lift.type];
      for (let k = 0; k < lift.chairs.length && counts[lift.type] < mesh.instanceMatrix.count; k++) {
        const c = this.world.chairPosition(lift, k);
        this._q.setFromAxisAngle(this._up, c.heading);
        this._p.set(c.x, c.y, c.z);
        this._m.compose(this._p, this._q, this._s);
        mesh.setMatrixAt(counts[lift.type]++, this._m);
      }
    }
    for (const type in this.carriers) {
      this.carriers[type].count = counts[type];
      this.carriers[type].instanceMatrix.needsUpdate = true;
    }
  }

  /** Outline a selected trail or lift. */
  setHighlight(sel) {
    for (const child of [...this.highlight.children]) {
      this.highlight.remove(child);
      child.geometry?.dispose();
    }
    if (!sel) return;
    const terrain = this.world.terrain;
    const mat = new THREE.MeshBasicMaterial({ color: '#e03c31', transparent: true, opacity: 0.95, depthTest: false });
    if (sel.kind === 'trail') {
      const trail = this.world.trails.get(sel.id);
      if (!trail) return;
      const c = new THREE.Color('#e03c31');
      for (const off of [-1, 1]) {
        const edge = trail.path.map((p, i) => {
          const a = trail.path[Math.max(0, i - 1)];
          const b = trail.path[Math.min(trail.path.length - 1, i + 1)];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const len = Math.hypot(dx, dz) || 1;
          return { x: p.x + (-dz / len) * off * (trail.width / 2), z: p.z + (dx / len) * off * (trail.width / 2) };
        });
        const m = new THREE.Mesh(ribbonGeometry(terrain, edge, 0.45, 0.3, edge.map(() => c)), mat);
        m.renderOrder = 5;
        this.highlight.add(m);
      }
    } else if (sel.kind === 'lift') {
      const lift = this.world.lifts.get(sel.id);
      if (!lift) return;
      for (const st of [lift.bottom, ...(lift.stops || []), lift.top]) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.2, 24).rotateX(-Math.PI / 2), mat);
        ring.position.set(st.x, st.y + 0.3, st.z);
        ring.renderOrder = 5;
        this.highlight.add(ring);
      }
      const pts = [];
      for (let k = 0; k <= 40; k++) {
        const c = cablePoint(lift, k / 40);
        pts.push(new THREE.Vector3(c.x, c.y + 0.2, c.z));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: '#e03c31', depthTest: false }),
      );
      line.renderOrder = 5;
      this.highlight.add(line);
    }
  }
}

/** Color for a local pitch, for live feedback while drawing. */
export function slopeColor(deg) {
  return difficultyTint(difficultyForSlope(deg));
}
