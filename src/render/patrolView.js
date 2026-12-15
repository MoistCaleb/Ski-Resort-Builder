// Ski patrol on the mountain: patrollers in red, the toboggan, patrol huts at lift tops
// and the first-aid post at the base, "closed" signs on trails waiting for avalanche
// control, the puff when a trail is cleared, and debris where a slide came down.

import * as THREE from 'three';
import { basePost, hutSpot } from '../sim/patrol.js';

const lambert = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });
const RED = '#d7263d';

function patroller() {
  const g = new THREE.Group();
  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.55, 0.3).translate(0, 0.3, 0), lambert('#22252e'));
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.58, 0.36).translate(0, 0.84, 0), lambert(RED));
  // The white cross on the back.
  const crossA = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.02).translate(0, 0.9, -0.19), lambert('#ffffff'));
  const crossB = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.3, 0.02).translate(0, 0.9, -0.19), lambert('#ffffff'));
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.21, 0).translate(0, 1.3, 0), lambert('#f1c7a5'));
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.23, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.36, 0), lambert('#f4f4f4'));
  const skis = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 1.5).translate(0, 0.02, 0.1), lambert('#ffd23f'));
  g.add(legs, body, crossA, crossB, head, helmet, skis);
  g.scale.setScalar(1.2);
  for (const m of g.children) m.castShadow = true;
  return g;
}

function toboggan() {
  const g = new THREE.Group();
  const tub = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 2.3).translate(0, 0.15, 0), lambert('#ff7a1a'));
  const lip = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.3).translate(0, 0.32, 1.1), lambert('#ff7a1a'));
  g.add(tub, lip);
  return g;
}

/** A little red patrol hut with a white cross. */
export function patrolHut(scale = 1) {
  const g = new THREE.Group();
  const walls = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.8, 2.2).translate(0, 0.9, 0), lambert(RED));
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 1.95, 1.0, 4, 1).rotateY(Math.PI / 4).translate(0, 2.3, 0), lambert('#e9eef5'));
  roof.scale.set(1, 1, 0.85);
  roof.name = 'snow';
  const roofDark = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 1.95, 1.0, 4, 1).rotateY(Math.PI / 4).translate(0, 2.29, 0), lambert('#5c3a2e'));
  roofDark.scale.set(0.99, 0.98, 0.84);
  const crossA = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.26, 0.04).translate(0, 1.1, 1.12), lambert('#ffffff'));
  const crossB = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.9, 0.04).translate(0, 1.1, 1.12), lambert('#ffffff'));
  g.add(walls, roofDark, roof, crossA, crossB);
  g.scale.setScalar(scale);
  for (const m of g.children) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  return g;
}

/** An orange-and-black "closed" sign with a rope, for a trail waiting for control. */
function closedSign() {
  const g = new THREE.Group();
  const poleMat = lambert('#2a2a2a');
  for (const x of [-1.6, 1.6]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 5).translate(x, 0.8, 0), poleMat);
    g.add(pole);
  }
  const rope = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.06, 0.06).translate(0, 1.2, 0), lambert('#ff7a1a'));
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 0.08).translate(0, 1.0, 0.05), lambert('#ff7a1a'));
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 0.09).translate(0, 1.0, 0.05), lambert('#1d1f24'));
  g.add(rope, board, stripe);
  return g;
}

export class PatrolView {
  constructor(world, parent) {
    this.world = world;
    this.group = new THREE.Group();
    parent.add(this.group);
    this.people = new Map(); // unit id -> mesh
    this.sleds = new Map(); // unit id -> toboggan mesh
    this.huts = new THREE.Group();
    this.signs = new THREE.Group();
    this.debris = new THREE.Group();
    this.puffs = [];
    this.seenBlasts = new Set();
    this.group.add(this.huts, this.signs, this.debris);
    this.key = '';
    this.debrisKey = '';
    this.puffGeo = new THREE.IcosahedronGeometry(1, 1);
  }

  setRoofSnow(on) {
    this.roofs = on;
    this.huts.traverse((o) => {
      if (o.name === 'snow') o.visible = on;
    });
  }

  _rebuildStatic() {
    const w = this.world;
    const t = w.terrain;
    this.huts.clear();
    this.signs.clear();
    // The first-aid post at the base, and a hut at each lift that has one.
    const base = basePost(w);
    const post = patrolHut(1);
    post.position.set(base.x, t.heightAt(base.x, base.z), base.z);
    post.rotation.y = Math.PI / 4;
    this.huts.add(post);
    for (const lift of w.lifts.values()) {
      if (!lift.hut) continue;
      const p = hutSpot(w, lift);
      const hut = patrolHut(0.9);
      hut.position.set(p.x, t.heightAt(p.x, p.z) - 0.1, p.z);
      hut.rotation.y = Math.atan2(lift.dirX, lift.dirZ) + Math.PI;
      this.huts.add(hut);
    }
    for (const trail of w.trails.values()) {
      if (trail.avy !== 'closed' && trail.avy !== 'working' && trail.avy !== 'slid') continue;
      const a = trail.path[Math.min(3, trail.path.length - 1)];
      const b = trail.path[Math.min(6, trail.path.length - 1)];
      const sign = closedSign();
      sign.position.set(a.x, t.heightAt(a.x, a.z), a.z);
      sign.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
      this.signs.add(sign);
    }
    this.setRoofSnow(this.roofs ?? true);
  }

  _rebuildDebris() {
    const w = this.world;
    const t = w.terrain;
    this.debris.clear();
    const mat = lambert('#f4f7fc');
    const geo = new THREE.IcosahedronGeometry(1, 0);
    for (const trail of w.trails.values()) {
      if (trail.avy !== 'slid') continue;
      // A tongue of snow blocks over the lower part of the run.
      const n = trail.path.length;
      let seed = trail.id * 97;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = Math.floor(n * 0.35); i < n; i += 2) {
        const p = trail.path[i];
        const q = trail.path[Math.min(n - 1, i + 1)];
        const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
        const px = -(q.z - p.z) / len;
        const pz = (q.x - p.x) / len;
        for (let k = 0; k < 3; k++) {
          const off = (rnd() - 0.5) * trail.width * 1.3;
          const x = p.x + px * off;
          const z = p.z + pz * off;
          const m = new THREE.Mesh(geo, mat);
          const s = 0.35 + rnd() * 0.55;
          m.scale.set(s, s * 0.7, s);
          m.rotation.set(rnd() * 3, rnd() * 3, 0);
          m.position.set(x, t.heightAt(x, z) + s * 0.3, z);
          m.castShadow = true;
          this.debris.add(m);
        }
      }
    }
  }

  update(dt) {
    const w = this.world;
    const P = w.patrol;
    if (!P) return;
    const t = w.terrain;
    const key = `${w.revision}:${[...w.lifts.values()].map((l) => (l.hut ? l.id : '')).join(',')}:${[...w.trails.values()].map((x) => x.avy || '').join(',')}`;
    if (key !== this.key) {
      this.key = key;
      this._rebuildStatic();
    }
    const debrisKey = [...w.trails.values()].filter((x) => x.avy === 'slid').map((x) => x.id).join(',');
    if (debrisKey !== this.debrisKey) {
      this.debrisKey = debrisKey;
      this._rebuildDebris();
    }

    // Patrollers: in winter, out on the hill or standing by at their post.
    const seen = new Set();
    const show = !w.inSummer;
    for (const u of P.units) {
      if (!show) break;
      seen.add(u.id);
      let mesh = this.people.get(u.id);
      if (!mesh) {
        mesh = patroller();
        this.group.add(mesh);
        this.people.set(u.id, mesh);
      }
      let x = u.x;
      let z = u.z;
      if (u.state === 'ready') {
        // Stand beside the hut door.
        x += 1.6 * Math.cos(u.id);
        z += 1.6 * Math.sin(u.id);
      }
      mesh.position.set(x, t.heightAt(x, z), z);
      if (u.to && u.state !== 'ready' && u.state !== 'treating' && u.state !== 'avy') {
        mesh.rotation.y = Math.atan2(u.to.x - u.from.x, u.to.z - u.from.z);
      }
      mesh.visible = true;
      let sled = this.sleds.get(u.id);
      if (u.state === 'sled') {
        if (!sled) {
          sled = toboggan();
          this.group.add(sled);
          this.sleds.set(u.id, sled);
        }
        const dx = Math.sin(mesh.rotation.y);
        const dz = Math.cos(mesh.rotation.y);
        const sx = u.x - dx * 1.6;
        const sz = u.z - dz * 1.6;
        sled.position.set(sx, t.heightAt(sx, sz), sz);
        sled.rotation.y = mesh.rotation.y;
        sled.visible = true;
      } else if (sled) sled.visible = false;
    }
    for (const [id, mesh] of this.people) {
      if (seen.has(id)) continue;
      this.group.remove(mesh);
      this.people.delete(id);
      const sled = this.sleds.get(id);
      if (sled) {
        this.group.remove(sled);
        this.sleds.delete(id);
      }
    }
    this.huts.visible = true;
    this.signs.visible = show;

    // A puff of snow where a trail was just cleared.
    for (const b of P.blasts) {
      const k = `${w.day}:${b.at.toFixed(2)}:${b.x.toFixed(1)}`;
      if (this.seenBlasts.has(k)) continue;
      this.seenBlasts.add(k);
      if (w.minutes - b.at > 10) continue;
      const mesh = new THREE.Mesh(this.puffGeo, new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, flatShading: true }));
      mesh.position.set(b.x, t.heightAt(b.x, b.z) + 1, b.z);
      this.group.add(mesh);
      this.puffs.push({ mesh, age: 0 });
    }
    for (const p of this.puffs) {
      p.age += dt;
      const f = p.age / 2.2;
      p.mesh.scale.setScalar(1 + f * 7);
      p.mesh.position.y += dt * 1.5;
      p.mesh.material.opacity = Math.max(0, 0.9 * (1 - f));
    }
    for (const p of this.puffs.filter((x) => x.age > 2.2)) {
      this.group.remove(p.mesh);
      p.mesh.material.dispose();
    }
    this.puffs = this.puffs.filter((x) => x.age <= 2.2);
  }
}
