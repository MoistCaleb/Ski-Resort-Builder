// Low-poly terrain mesh with a diorama "slice of earth" underneath, plus trees.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SNOW = new THREE.Color('#f2f5fa');
const SNOW_SHADE = new THREE.Color('#d2dcea');
const ROCK = new THREE.Color('#77707a');
const ROCK_DARK = new THREE.Color('#5a5360');
const VALLEY = new THREE.Color('#f3f2ef');

export function buildTerrainMesh(terrain) {
  const res = terrain.resolution;
  const c = terrain.cell;
  const positions = new Float32Array(res * res * 6 * 3);
  const colors = new Float32Array(res * res * 6 * 3);
  const h = (i, j) => terrain._rawHeight(i, j);
  const col = new THREE.Color();
  let p = 0;

  const pushTri = (verts) => {
    // Color the whole triangle by its steepness and height.
    const [a, b, d] = verts;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const slope = (Math.acos(Math.min(1, Math.abs(ny) / len)) * 180) / Math.PI;
    const cx = (a[0] + b[0] + d[0]) / 3;
    const cz = (a[2] + b[2] + d[2]) / 3;
    const cy = (a[1] + b[1] + d[1]) / 3;
    const jitter = (Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % 1;
    if (slope > 47) {
      col.copy(ROCK).lerp(ROCK_DARK, Math.abs(jitter) * 0.6);
    } else if (slope > 37) {
      // Wind-scoured snow fading gently into rock, so cliffs don't look like stripes.
      col.copy(SNOW_SHADE).lerp(ROCK, ((slope - 37) / 10) * 0.55);
    } else if (terrain.isValley(cx, cz)) {
      col.copy(VALLEY).offsetHSL(0, 0, jitter * 0.015);
    } else {
      col.copy(SNOW).lerp(SNOW_SHADE, Math.min(1, slope / 45 + Math.abs(jitter) * 0.25));
      if (cy > terrain.maxHeight * 0.8) col.offsetHSL(0, 0, 0.01);
    }
    for (const v of verts) {
      positions[p] = v[0];
      positions[p + 1] = v[1];
      positions[p + 2] = v[2];
      colors[p] = col.r;
      colors[p + 1] = col.g;
      colors[p + 2] = col.b;
      p += 3;
    }
  };

  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const v00 = [i * c, h(i, j), j * c];
      const v10 = [(i + 1) * c, h(i + 1, j), j * c];
      const v01 = [i * c, h(i, j + 1), (j + 1) * c];
      const v11 = [(i + 1) * c, h(i + 1, j + 1), (j + 1) * c];
      pushTri([v00, v11, v10]);
      pushTri([v00, v01, v11]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;

  const group = new THREE.Group();
  group.add(mesh);
  group.add(buildSkirt(terrain));
  return group;
}

/** Earth walls around the edge so the map reads like a little diorama. */
function buildSkirt(terrain) {
  const res = terrain.resolution;
  const c = terrain.cell;
  const bottom = -7;
  const positions = [];
  const colors = [];
  const top = new THREE.Color('#a48a78');
  const low = new THREE.Color('#7d6a62');
  const snowLip = new THREE.Color('#eef2f8');
  const edges = [
    (k) => [k * c, terrain._rawHeight(k, res), res * c], // near-left edge (z = max)
    (k) => [res * c, terrain._rawHeight(res, k), k * c], // near-right edge (x = max)
    (k) => [k * c, terrain._rawHeight(k, 0), 0],
    (k) => [0, terrain._rawHeight(0, k), k * c],
  ];
  const quad = (a, b) => {
    const lipA = [a[0], a[1] - 0.6, a[2]];
    const lipB = [b[0], b[1] - 0.6, b[2]];
    const botA = [a[0], bottom, a[2]];
    const botB = [b[0], bottom, b[2]];
    const tris = [
      [a, lipA, b, snowLip], [b, lipA, lipB, snowLip],
      [lipA, botA, lipB, top], [lipB, botA, botB, low],
    ];
    for (const [p1, p2, p3, color] of tris) {
      for (const v of [p1, p2, p3]) {
        positions.push(...v);
        colors.push(color.r, color.g, color.b);
      }
    }
  };
  edges.forEach((edge) => {
    for (let k = 0; k < res; k++) quad(edge(k), edge(k + 1));
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
}

function colored(geo, color) {
  const g = geo.toNonIndexed();
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

export class TreesView {
  constructor(terrain) {
    this.terrain = terrain;
    const lower = new THREE.ConeGeometry(1.0, 1.6, 6).translate(0, 1.3, 0);
    const upper = new THREE.ConeGeometry(0.72, 1.3, 6).translate(0, 2.2, 0);
    const cap = new THREE.ConeGeometry(0.38, 0.6, 6).translate(0, 2.75, 0);
    const trunk = new THREE.CylinderGeometry(0.14, 0.18, 0.7, 5).translate(0, 0.35, 0);
    const geo = mergeGeometries([
      colored(lower, '#2f6b55'),
      colored(upper, '#3b7d62'),
      colored(cap, '#eef3f8'),
      colored(trunk, '#6b4a36'),
    ]);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, terrain.trees.length);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    const color = new THREE.Color();
    terrain.trees.forEach((tree, i) => {
      const shade = 0.85 + ((i * 7919) % 100) / 100 * 0.2;
      this.mesh.setColorAt(i, color.setRGB(shade, shade, shade));
    });
    this.revision = -1;
    this.update(true);
  }

  update(force = false) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    this.terrain.trees.forEach((tree, i) => {
      const sc = tree.cleared ? 0 : tree.scale;
      q.setFromAxisAngle(up, (i * 2.399) % (Math.PI * 2));
      s.set(sc, sc * (0.9 + ((i * 31) % 10) / 40), sc);
      pos.set(tree.x, tree.y - 0.1, tree.z);
      m.compose(pos, q, s);
      this.mesh.setMatrixAt(i, m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (force && this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

export { colored };

/**
 * Height contour lines, traced across the same triangles as the terrain mesh so they
 * sit exactly on the surface. Every 5th line is a darker "major" line.
 */
export class ContoursView {
  constructor(terrain, interval = 4, majorEvery = 5) {
    const res = terrain.resolution;
    const c = terrain.cell;
    const h = (i, j) => terrain._rawHeight(i, j);
    const minor = [];
    const major = [];
    const lift = 0.06;

    const traceTri = (a, b, d) => {
      const lo = Math.min(a[1], b[1], d[1]);
      const hi = Math.max(a[1], b[1], d[1]);
      const first = Math.max(1, Math.ceil(lo / interval));
      for (let k = first; k * interval <= hi; k++) {
        const level = k * interval;
        const pts = [];
        for (const [p, q] of [[a, b], [b, d], [d, a]]) {
          if ((p[1] - level) * (q[1] - level) < 0) {
            const t = (level - p[1]) / (q[1] - p[1]);
            pts.push(p[0] + (q[0] - p[0]) * t, level + lift, p[2] + (q[2] - p[2]) * t);
          }
        }
        if (pts.length === 6) (k % majorEvery === 0 ? major : minor).push(...pts);
      }
    };

    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const v00 = [i * c, h(i, j), j * c];
        const v10 = [(i + 1) * c, h(i + 1, j), j * c];
        const v01 = [i * c, h(i, j + 1), (j + 1) * c];
        const v11 = [(i + 1) * c, h(i + 1, j + 1), (j + 1) * c];
        traceTri(v00, v11, v10);
        traceTri(v00, v01, v11);
      }
    }

    // Each segment becomes a thin flat strip, so lines keep their width on sharp screens.
    const make = (arr, color, width) => {
      const pos = [];
      const half = width / 2;
      for (let k = 0; k < arr.length; k += 6) {
        const ax = arr[k], ay = arr[k + 1] + 0.1, az = arr[k + 2];
        const bx = arr[k + 3], by = arr[k + 4] + 0.1, bz = arr[k + 5];
        let px = -(bz - az);
        let pz = bx - ax;
        const len = Math.hypot(px, pz) || 1;
        px = (px / len) * half;
        pz = (pz / len) * half;
        // Extend a touch past each end so neighboring strips overlap without gaps.
        const ex = (pz / half) * 0.12; // unit direction along the segment * overlap
        const ez = (-px / half) * 0.12;
        // Drape each corner onto the ground so the strip never dips under the snow.
        const v = (x, z) => [x, terrain.heightAt(x, z) + 0.2, z];
        const a1 = v(ax - px - ex, az - pz - ez);
        const a2 = v(ax + px - ex, az + pz - ez);
        const b1 = v(bx - px + ex, bz - pz + ez);
        const b2 = v(bx + px + ex, bz + pz + ez);
        void ay;
        void by;
        pos.push(...a1, ...b1, ...a2, ...a2, ...b1, ...b2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      // Solid (not see-through) so overlapping strip ends don't stack into dashes.
      // Strength is set by blending the color toward the snow instead.
      const mat = new THREE.MeshBasicMaterial({
        color,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -6,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = 1;
      return mesh;
    };
    this.minor = make(minor, '#6a82ae', 0.22);
    this.major = make(major, '#4a6090', 0.38);
    this.snow = new THREE.Color('#e6ecf5');
    this.minorInk = new THREE.Color('#6a82ae');
    this.majorInk = new THREE.Color('#4a6090');
    this.group = new THREE.Group();
    this.group.add(this.minor, this.major);
    this.setEmphasis(false);
  }

  /** Faint while exploring, stronger while building, when slope matters most. */
  setEmphasis(on) {
    this.minor.material.color.copy(this.snow).lerp(this.minorInk, on ? 0.55 : 0.25);
    this.major.material.color.copy(this.snow).lerp(this.majorInk, on ? 0.8 : 0.42);
  }
}
