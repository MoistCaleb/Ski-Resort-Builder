// Generated mountain terrain: a heightmap plus helpers to sample it.
//
// World layout: x and z run from 0 to `size` (world units, 1 unit = 10 m).
// The summit ridge is at the far corner (0, 0) and the flat valley is at the
// near corner (size, size), so the skiable face points toward the camera.

import { mulberry32, Rng } from './rng.js';
import { createNoise2D, fbm } from './noise.js';

export const METERS_PER_UNIT = 10;

/** World units per side of the map. The mountain keeps the same depth; the rest is valley for the town. */
export const MAP_SIZE = 208;
/** Along-the-diagonal distance (in units of (x+z)/2) from the summit corner to the foot of the mountain. */
const MOUNTAIN_DEPTH = 118.4;
/** Where the summit ridge starts. */
const RIDGE_START = 16;
/** Depth of the base area band at the foot of the mountain, where lifts start and trails finish. */
const BASE_BELOW_FOOT = 16;
const BASE_ABOVE_FOOT = 24;

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Map types: recipes for the generator. `classic` is the original mountain.
 * height: summit height; steep: profile exponent (lower = steeper all the way down);
 * ridge: how much peaks vary along the top; shoulders: how much the sides drop away;
 * gully: fall-line ridges and gullies; lump: general bumpiness;
 * trees: forest amount; treeline: fraction of the height trees grow up to.
 */
export const MAP_TYPES = {
  classic: {
    name: 'Classic peak',
    blurb: 'One proud summit over a friendly bowl. A bit of everything.',
    height: 62, steep: 1.55, ridge: 0.22, ridgeFreq: 2.2, shoulders: 0.32, gully: 11, lump: 3.2, trees: 1, treeline: 0.62,
  },
  big: {
    name: 'Big mountain',
    blurb: 'Tall and broad with long runs. Room for a huge resort.',
    height: 80, steep: 1.35, ridge: 0.16, ridgeFreq: 1.8, shoulders: 0.2, gully: 14, lump: 3.6, trees: 0.9, treeline: 0.55,
  },
  hills: {
    name: 'Gentle hills',
    blurb: 'Low, rolling and wooded. Great for beginners, short on thrills.',
    height: 32, steep: 1.9, ridge: 0.32, ridgeFreq: 3.2, shoulders: 0.22, gully: 6, lump: 3, trees: 1.5, treeline: 1.1,
  },
  ridge: {
    name: 'Long ridge',
    blurb: 'An even wall from side to side. Many parallel runs.',
    height: 58, steep: 1.5, ridge: 0.08, ridgeFreq: 2.2, shoulders: 0.04, gully: 13, lump: 3, trees: 1, treeline: 0.62,
  },
  twin: {
    name: 'Twin peaks',
    blurb: 'Two summits with a saddle between. Lifts on both sides.',
    height: 66, steep: 1.5, ridge: 0.1, ridgeFreq: 2.2, shoulders: 0.1, gully: 11, lump: 3.2, trees: 1, treeline: 0.6, twin: true,
  },
  alps: {
    name: 'Steep alpine',
    blurb: 'Jagged, rocky and high. Experts love it; beginners need care.',
    height: 98, steep: 1.12, ridge: 0.3, ridgeFreq: 3, shoulders: 0.3, gully: 16, lump: 4.6, trees: 0.65, treeline: 0.42,
  },
};

export class Terrain {
  /**
   * @param {object} opts
   * @param {number} opts.seed
   * @param {number} [opts.resolution] grid cells per side
   * @param {number} [opts.size] world units per side
   */
  constructor({ seed, type = 'classic', resolution = 124, size = MAP_SIZE, trees = true }) {
    this.seed = seed;
    this.type = MAP_TYPES[type] ? type : 'classic';
    this.shape = MAP_TYPES[this.type];
    this.resolution = resolution;
    this.size = size;
    this.cell = size / resolution;
    this.maxHeight = this.shape.height;
    this.valleyStart = MOUNTAIN_DEPTH / size; // along-diagonal fraction where the valley floor begins
    this.ridgeStart = RIDGE_START / size;
    this.baseFrom = this.valleyStart - BASE_BELOW_FOOT / size;
    this.baseTo = this.valleyStart + BASE_ABOVE_FOOT / size;
    const n = resolution + 1;
    this.heights = new Float32Array(n * n);
    this._generate();
    this.trees = trees ? this._placeTrees() : [];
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
    const S = this.shape;
    // Ridge line: a few peaks along the top.
    const peakPhase = rand() * 100;

    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = i * this.cell;
        const z = j * this.cell;
        const u = this.along(x, z);
        const v = this.across(x, z);

        // Concave profile: steep near the top, gentle near the bottom.
        const s = Math.min(1, Math.max(0, (u - this.ridgeStart) / (this.valleyStart - this.ridgeStart)));
        let profile = Math.pow(1 - s, S.steep);

        // Peaks along the ridge and lower shoulders at the edges.
        let ridge = 1 - S.ridge + S.ridge * noiseA(v * S.ridgeFreq + peakPhase, 0.5);
        if (S.twin) {
          const peak = (c) => Math.exp(-(((v - c) / 0.3) ** 2));
          ridge *= 0.55 + 0.45 * Math.max(peak(-0.42), peak(0.42));
        }
        const shoulders = 1 - S.shoulders * v * v;
        let h = H * profile * ridge * shoulders;

        // Ridges and gullies that run down the fall line (stretched noise).
        const gully = fbm(noiseB, v * 3.6, u * 1.4, 3);
        h += profile * S.gully * gully;

        // General lumpiness, stronger higher up.
        h += (0.25 + profile) * S.lump * fbm(noiseC, x * 0.035, z * 0.035, 4);

        // Flatten the valley floor so there is room for the base and town.
        const valley = smoothstep(this.valleyStart - 9.6 / this.size, this.valleyStart + 6.4 / this.size, u);
        // The far valley rises very gently toward the map edge, like a real valley floor.
        const out = Math.max(0, u - this.valleyStart) * this.size;
        const floor = 0.4 + 0.35 * fbm(noiseC, x * 0.02 + 40, z * 0.02, 2) + 0.012 * out;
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

  /** The open valley beyond the base area: room for the town. */
  isTownLand(x, z) {
    if (!this.inBounds(x, z, 2)) return false;
    return this.along(x, z) > this.baseTo && this.slopeAt(x, z) < 10;
  }

  /**
   * The base area: a band at the foot of the mountain, valley floor plus the gentle ground just above it.
   * Guests can walk anywhere in here, so lifts that start here are reachable on foot
   * and trails that end here bring skiers home.
   */
  isBaseArea(x, z) {
    if (!this.inBounds(x, z, 1)) return false;
    const u = this.along(x, z);
    return u > this.baseFrom && u < this.baseTo && this.heightAt(x, z) < 5 && this.slopeAt(x, z) < 16;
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
    const noise = createNoise2D(() => rng.next());
    const trees = [];
    const treeline = this.maxHeight * this.shape.treeline;
    const more = this.shape.trees - 1;
    const attempts = Math.round(9000 * (this.size / 160) ** 2);
    for (let k = 0; k < attempts; k++) {
      const x = rng.range(1, this.size - 1);
      const z = rng.range(1, this.size - 1);
      const h = this.heightAt(x, z);
      if (h > treeline) continue;
      if (h < 1.6) {
        // Out in the town valley: only a few windbreaks of pines toward the sides.
        if (this.along(x, z) < this.baseTo + 0.03 || Math.abs(this.across(x, z)) < 0.22) continue;
        if (noise(x * 0.06 + 20, z * 0.06) < 0.3 || rng.next() > 0.6) continue;
        trees.push({ x, z, y: h, scale: rng.range(0.8, 1.2), cleared: false });
        continue;
      }
      if (this.slopeAt(x, z) > 40) continue;
      // Forests in clear patches with open meadows between, thinning toward the treeline.
      const patch = noise(x * 0.045, z * 0.045) + 0.35 * noise(x * 0.13 + 50, z * 0.13);
      const edge = 0.12 + (h / treeline) * 0.35 - more * 0.22;
      if (patch < edge) continue;
      const density = Math.min(0.9, (patch - edge) * 3.2 * (1 + more * 0.3));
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
    // Base area: right at the foot of the mountain, so the valley beyond stays open for the town.
    const foot = this.valleyStart * this.size;
    const at = (d) => ({ x: d, z: d, y: this.heightAt(d, d) });
    return {
      lodge: at(foot + 7),
      parking: at(foot + 18),
    };
  }
}
