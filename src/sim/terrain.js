// Generated mountain terrain: a heightmap plus helpers to sample it.
//
// World layout: x and z run from 0 to `size` (world units, 1 unit = 10 m).
// The summit ridge is at the far corner (0, 0) and the flat valley is at the
// near corner (size, size), so the skiable face points toward the camera.

import { mulberry32, Rng } from './rng.js';
import { createNoise2D, fbm } from './noise.js';

export const METERS_PER_UNIT = 10;

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Terrain {
  /**
   * @param {object} opts
   * @param {number} opts.seed
   * @param {number} [opts.resolution] grid cells per side
   * @param {number} [opts.size] world units per side
   */
  constructor({ seed, resolution = 96, size = 160 }) {
    this.seed = seed;
    this.resolution = resolution;
    this.size = size;
    this.cell = size / resolution;
    this.maxHeight = 62;
    this.valleyStart = 0.74; // along-diagonal fraction where the valley floor begins
    const n = resolution + 1;
    this.heights = new Float32Array(n * n);
    this._generate();
    this.trees = this._placeTrees();
    this.base = this._placeBase();
  }

  /** 0 at the summit corner, 1 at the valley corner. */
  along(x, z) {
    return (x + z) / (2 * this.size);
  }

  /** -1..1 across the mountain (left to right as seen from the camera). */
  across(x, z) {
    return (x - z) / this.size;
  }

  _generate() {
    const rand = mulberry32(this.seed);
    const noiseA = createNoise2D(rand);
    const noiseB = createNoise2D(rand);
    const noiseC = createNoise2D(rand);
    const n = this.resolution + 1;
    const H = this.maxHeight;
    // Ridge line: a few peaks along the top.
    const peakPhase = rand() * 100;

    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = i * this.cell;
        const z = j * this.cell;
        const u = this.along(x, z);
        const v = this.across(x, z);

        // Concave profile: steep near the top, gentle near the bottom.
        const s = Math.min(1, Math.max(0, (u - 0.1) / (this.valleyStart - 0.1)));
        let profile = Math.pow(1 - s, 1.55);

        // Peaks along the ridge and lower shoulders at the edges.
        const ridge = 0.78 + 0.22 * noiseA(v * 2.2 + peakPhase, 0.5);
        const shoulders = 1 - 0.32 * v * v;
        let h = H * profile * ridge * shoulders;

        // Ridges and gullies that run down the fall line (stretched noise).
        const gully = fbm(noiseB, v * 3.6, u * 1.4, 3);
        h += profile * 11 * gully;

        // General lumpiness, stronger higher up.
        h += (0.25 + profile) * 3.2 * fbm(noiseC, x * 0.035, z * 0.035, 4);

        // Flatten the valley floor so there is room for the base and town.
        const valley = smoothstep(this.valleyStart - 0.06, this.valleyStart + 0.04, u);
        const floor = 0.4 + 0.35 * fbm(noiseC, x * 0.02 + 40, z * 0.02, 2);
        h = h * (1 - valley) + floor * valley;

        this.heights[j * n + i] = Math.max(0, h);
      }
    }
  }

  _rawHeight(i, j) {
    const n = this.resolution + 1;
    i = Math.min(this.resolution, Math.max(0, i));
    j = Math.min(this.resolution, Math.max(0, j));
    return this.heights[j * n + i];
  }

  /** Height at a world position, matching the rendered triangles. */
  heightAt(x, z) {
    const fx = Math.min(this.resolution - 1e-6, Math.max(0, x / this.cell));
    const fz = Math.min(this.resolution - 1e-6, Math.max(0, z / this.cell));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const h00 = this._rawHeight(i, j);
    const h10 = this._rawHeight(i + 1, j);
    const h01 = this._rawHeight(i, j + 1);
    const h11 = this._rawHeight(i + 1, j + 1);
    // Same triangle split as the render mesh (diagonal from (0,0) to (1,1)).
    if (tx >= tz) {
      return h00 + (h10 - h00) * tx + (h11 - h10) * tz;
    }
    return h00 + (h11 - h01) * tx + (h01 - h00) * tz;
  }

  /** Steepness of the ground in degrees. */
  slopeAt(x, z) {
    const e = this.cell;
    const dx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const dz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    return (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI;
  }

  inBounds(x, z, margin = 0) {
    return x >= margin && z >= margin && x <= this.size - margin && z <= this.size - margin;
  }

  /** The flat valley floor where the base area and town go. */
  isValley(x, z) {
    return this.along(x, z) > this.valleyStart && this.heightAt(x, z) < 2;
  }

  /**
   * The base area: the valley floor plus the gentle ground just above it.
   * Guests can walk anywhere in here, so lifts that start here are reachable on foot
   * and trails that end here bring skiers home.
   */
  isBaseArea(x, z) {
    if (!this.inBounds(x, z, 1)) return false;
    return this.along(x, z) > this.valleyStart - 0.1 && this.heightAt(x, z) < 5 && this.slopeAt(x, z) < 16;
  }

  /**
   * Intersect a ray with the terrain. Returns {x, y, z} or null.
   * origin and dir are plain {x, y, z} objects.
   */
  raycast(origin, dir) {
    // Clip to the box containing the terrain.
    let tMin = 0;
    let tMax = Infinity;
    const lo = [0, -1, 0];
    const hi = [this.size, this.maxHeight * 1.6, this.size];
    const o = [origin.x, origin.y, origin.z];
    const d = [dir.x, dir.y, dir.z];
    for (let a = 0; a < 3; a++) {
      if (Math.abs(d[a]) < 1e-9) {
        if (o[a] < lo[a] || o[a] > hi[a]) return null;
      } else {
        let t1 = (lo[a] - o[a]) / d[a];
        let t2 = (hi[a] - o[a]) / d[a];
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) return null;
      }
    }
    const step = this.cell * 0.5;
    const at = (t) => ({ x: o[0] + d[0] * t, y: o[1] + d[1] * t, z: o[2] + d[2] * t });
    let prevT = tMin;
    let p = at(prevT);
    if (p.y <= this.heightAt(p.x, p.z)) return { ...p, y: this.heightAt(p.x, p.z) };
    for (let t = tMin + step; t <= tMax + step; t += step) {
      const tc = Math.min(t, tMax);
      p = at(tc);
      if (p.y <= this.heightAt(p.x, p.z)) {
        // Refine between prevT and tc.
        let a = prevT;
        let b = tc;
        for (let k = 0; k < 20; k++) {
          const m = (a + b) / 2;
          const q = at(m);
          if (q.y <= this.heightAt(q.x, q.z)) b = m;
          else a = m;
        }
        const q = at(b);
        return { x: q.x, y: this.heightAt(q.x, q.z), z: q.z };
      }
      prevT = tc;
      if (tc >= tMax) break;
    }
    return null;
  }

  _placeTrees() {
    const rng = new Rng(this.seed ^ 0x9e3779b9);
    const noise = createNoise2D(rng.next);
    const trees = [];
    const treeline = this.maxHeight * 0.62;
    const attempts = 9000;
    for (let k = 0; k < attempts; k++) {
      const x = rng.range(1, this.size - 1);
      const z = rng.range(1, this.size - 1);
      const h = this.heightAt(x, z);
      if (h < 1.6 || h > treeline) continue;
      if (this.slopeAt(x, z) > 40) continue;
      // Forests in clear patches with open meadows between, thinning toward the treeline.
      const patch = noise(x * 0.045, z * 0.045) + 0.35 * noise(x * 0.13 + 50, z * 0.13);
      const edge = 0.12 + (h / treeline) * 0.35;
      if (patch < edge) continue;
      const density = Math.min(0.9, (patch - edge) * 3.2);
      if (rng.next() > density) continue;
      trees.push({
        x,
        z,
        y: h,
        scale: rng.range(0.75, 1.35) * (1 - (h / treeline) * 0.3),
        cleared: false,
      });
    }
    return trees;
  }

  _placeBase() {
    // Base area: the middle of the valley, a bit in from the corner.
    const u = this.valleyStart + 0.1;
    const x = this.size * u;
    const z = this.size * u;
    return {
      lodge: { x: x - 4, z: z - 4, y: this.heightAt(x - 4, z - 4) },
      parking: { x: x + 8, z: z + 8, y: this.heightAt(x + 8, z + 8) },
    };
  }
}
