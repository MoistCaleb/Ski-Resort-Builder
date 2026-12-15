// Night skiing lights: lamp posts along lit trails and at lit lift stations. After dark
// the bulbs glow, and a warm wash of light lies over the lit runs.

import * as THREE from 'three';
import { ribbonGeometry } from './networkView.js';

const LAMP_GAP = 16;

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,240,200,1)');
  grad.addColorStop(0.25, 'rgba(255,220,150,0.55)');
  grad.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class NightView {
  constructor(world, parent) {
    this.world = world;
    this.group = new THREE.Group();
    parent.add(this.group);
    this.key = '';
    this.poleMat = new THREE.MeshLambertMaterial({ color: '#4b4f5c', flatShading: true });
    this.bulbMat = new THREE.MeshBasicMaterial({ color: '#8d8a80' });
    this.glowMat = new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    this.washMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2 });
    this.poleGeo = new THREE.CylinderGeometry(0.07, 0.09, 4.2, 5).translate(0, 2.1, 0);
    this.armGeo = new THREE.BoxGeometry(0.08, 0.08, 0.9).translate(0, 4.15, 0.4);
    this.bulbGeo = new THREE.BoxGeometry(0.34, 0.16, 0.34).translate(0, 4.08, 0.8);
  }

  _lamp(x, z, facing) {
    const t = this.world.terrain;
    const g = new THREE.Group();
    const pole = new THREE.Mesh(this.poleGeo, this.poleMat);
    pole.castShadow = true;
    const arm = new THREE.Mesh(this.armGeo, this.poleMat);
    const bulb = new THREE.Mesh(this.bulbGeo, this.bulbMat);
    const glow = new THREE.Sprite(this.glowMat);
    glow.position.set(0, 4.0, 0.8);
    glow.scale.setScalar(7);
    g.add(pole, arm, bulb, glow);
    g.position.set(x, t.heightAt(x, z), z);
    g.rotation.y = facing;
    this.group.add(g);
  }

  _rebuild() {
    const w = this.world;
    const t = w.terrain;
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      if (c.isMesh && c.geometry !== this.poleGeo) c.geometry.dispose();
    }
    const warm = new THREE.Color('#ffcf8a');
    for (const trail of w.trails.values()) {
      if (!trail.lights) continue;
      const path = trail.path;
      // Poles every LAMP_GAP along the edge, alternating sides, leaning over the run.
      let side = 1;
      for (let s = 4; s < path.length - 2; s += LAMP_GAP) {
        const i = Math.round(s);
        const a = path[Math.max(0, i - 1)];
        const b = path[Math.min(path.length - 1, i + 1)];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const px = -(b.z - a.z) / len;
        const pz = (b.x - a.x) / len;
        const off = trail.width / 2 + 0.9;
        const x = path[i].x + px * off * side;
        const z = path[i].z + pz * off * side;
        this._lamp(x, z, Math.atan2(-px * side, -pz * side));
        side = -side;
      }
      const wash = new THREE.Mesh(ribbonGeometry(t, path, trail.width + 2.4, 0.2, path.map(() => warm)), this.washMat);
      wash.renderOrder = 3;
      this.group.add(wash);
    }
    for (const lift of w.lifts.values()) {
      if (!lift.lights) continue;
      for (const st of [lift.bottom, ...(lift.stops || []), lift.top]) {
        const x = st.x - lift.dirZ * 3.2;
        const z = st.z + lift.dirX * 3.2;
        this._lamp(x, z, Math.atan2(lift.dirZ, -lift.dirX));
      }
    }
  }

  update() {
    const w = this.world;
    const key = `${[...w.trails.values()].map((t) => (t.lights ? `${t.id}:${t.path.length}:${t.width}` : '')).join(',')}|${[...w.lifts.values()].map((l) => (l.lights ? `${l.id}:${(l.stops || []).length}` : '')).join(',')}`;
    if (key !== this.key) {
      this.key = key;
      this._rebuild();
    }
    // The lights come on as the sun goes down, on evenings with night skiing.
    const dark = w.nightToday && !w.inSummer ? Math.min(1, Math.max(0, (w.minutes - 16.4 * 60) / 70)) : 0;
    const on = dark > 0 && w.minutes < 20 * 60 + 40;
    const k = on ? dark : 0;
    this.glowMat.opacity = k * 0.95;
    this.washMat.opacity = k * 0.32;
    this.bulbMat.color.set(k > 0.05 ? '#fff1c9' : '#8d8a80');
  }
}
