// Trails (tinted ribbons with difficulty signs) and lifts (stations, towers, cables, chairs).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DIFFICULTIES, TRAIL_WIDTH, cablePoint, difficultyForSlope } from '../sim/network.js';
import { colored } from './terrainView.js';

const SNOW = new THREE.Color('#ffffff');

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
      if (fadeEdges && Math.abs(k) === 1) c = edgeColor.copy(c).lerp(SNOW, 0.6);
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
  g.add(walls, roof, snow, wheel);
  return g;
}

const CHAIR_GEO = (() => {
  const hanger = new THREE.BoxGeometry(0.08, 1.15, 0.08).translate(0, 0.6, 0);
  const seat = new THREE.BoxGeometry(1.3, 0.1, 0.55).translate(0, 0, 0.05);
  const back = new THREE.BoxGeometry(1.3, 0.55, 0.08).translate(0, 0.28, -0.22);
  const bar = new THREE.BoxGeometry(1.3, 0.06, 0.06).translate(0, 0.45, 0.32);
  return mergeGeometries([
    colored(hanger, '#3b3f4a'),
    colored(seat, '#d94f3d'),
    colored(back, '#d94f3d'),
    colored(bar, '#3b3f4a'),
  ]);
})();

export class NetworkView {
  constructor(world, scene) {
    this.world = world;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.revision = -1;
    this.chairs = new THREE.InstancedMesh(CHAIR_GEO, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 3000);
    this.chairs.count = 0;
    this.chairs.frustumCulled = false;
    this.chairs.castShadow = true;
    scene.add(this.chairs);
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
    for (const trail of world.trails.values()) {
      const tint = difficultyTint(trail.difficulty);
      const colors = trail.path.map(() => tint);
      const mesh = new THREE.Mesh(ribbonGeometry(terrain, trail.path, TRAIL_WIDTH, 0.12, colors, true), trailMat);
      mesh.renderOrder = 1;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      // Sign a little way down from the start, beside the trail.
      const p = trail.path[Math.min(trail.path.length - 1, 4)];
      const q = trail.path[Math.min(trail.path.length - 1, 5)];
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const len = Math.hypot(dx, dz) || 1;
      const sx = p.x + (-dz / len) * (TRAIL_WIDTH / 2 + 0.6);
      const sz = p.z + (dx / len) * (TRAIL_WIDTH / 2 + 0.6);
      const sign = signMesh(trail.difficulty);
      sign.position.set(sx, terrain.heightAt(sx, sz), sz);
      this.group.add(sign);
    }

    const cableMat = new THREE.LineBasicMaterial({ color: '#2b2d35' });
    const towerMat = new THREE.MeshLambertMaterial({ color: '#5b6270', flatShading: true });
    for (const lift of world.lifts.values()) {
      const yaw = Math.atan2(lift.dirX, lift.dirZ);
      const bottom = stationMesh('#c4473a');
      bottom.position.set(lift.bottom.x, lift.bottom.y, lift.bottom.z);
      bottom.rotation.y = yaw;
      const top = stationMesh('#c4473a');
      top.position.set(lift.top.x, lift.top.y, lift.top.z);
      top.rotation.y = yaw;
      this.group.add(bottom, top);
      for (const t of lift.towers.slice(1, -1)) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, t.height + 0.4, 6), towerMat);
        pole.position.set(t.x, t.ground + (t.height + 0.4) / 2 - 0.4, t.z);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 0.2), towerMat);
        arm.position.set(t.x, t.y, t.z);
        arm.rotation.y = yaw;
        this.group.add(pole, arm);
      }
      for (const side of [0.9, -0.9]) {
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
    let n = 0;
    for (const lift of this.world.lifts.values()) {
      for (let k = 0; k < lift.chairs.length && n < this.chairs.instanceMatrix.count; k++) {
        const c = this.world.chairPosition(lift, k);
        this._q.setFromAxisAngle(this._up, c.heading);
        this._p.set(c.x, c.y, c.z);
        this._m.compose(this._p, this._q, this._s);
        this.chairs.setMatrixAt(n++, this._m);
      }
    }
    this.chairs.count = n;
    this.chairs.instanceMatrix.needsUpdate = true;
  }

  /** Outline a selected trail or lift. */
  setHighlight(sel) {
    for (const child of [...this.highlight.children]) {
      this.highlight.remove(child);
      child.geometry?.dispose();
    }
    if (!sel) return;
    const terrain = this.world.terrain;
    const mat = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.9, depthTest: false });
    if (sel.kind === 'trail') {
      const trail = this.world.trails.get(sel.id);
      if (!trail) return;
      const c = new THREE.Color('#ffd23f');
      for (const off of [-1, 1]) {
        const edge = trail.path.map((p, i) => {
          const a = trail.path[Math.max(0, i - 1)];
          const b = trail.path[Math.min(trail.path.length - 1, i + 1)];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const len = Math.hypot(dx, dz) || 1;
          return { x: p.x + (-dz / len) * off * (TRAIL_WIDTH / 2), z: p.z + (dx / len) * off * (TRAIL_WIDTH / 2) };
        });
        const m = new THREE.Mesh(ribbonGeometry(terrain, edge, 0.45, 0.3, edge.map(() => c)), mat);
        m.renderOrder = 5;
        this.highlight.add(m);
      }
    } else if (sel.kind === 'lift') {
      const lift = this.world.lifts.get(sel.id);
      if (!lift) return;
      for (const st of [lift.bottom, lift.top]) {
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
        new THREE.LineBasicMaterial({ color: '#ffd23f', depthTest: false }),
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
