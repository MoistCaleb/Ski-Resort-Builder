// Build-mode feedback: the trail being drawn, the lift being placed, and snap markers.

import * as THREE from 'three';
import { LIFT_TYPES, buildPath, localSlopes, resample, cablePoint } from '../sim/network.js';
import { ribbonGeometry, slopeColor } from './networkView.js';
import { BUILDINGS } from '../sim/town.js';

export class Overlays {
  constructor(world, scene) {
    this.world = world;
    this.group = new THREE.Group();
    this.group.renderOrder = 20;
    scene.add(this.group);
    this.markers = new THREE.Group();
    scene.add(this.markers);
    this.ribbonMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthTest: false });
    this.markerMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthTest: false });
    this.markerRevision = -1;
    this.markerMode = null;
  }

  clear() {
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      c.geometry?.dispose();
    }
    this.handle = null;
  }

  /** A paused trail: the line so far plus a pulsing ring to keep drawing from. */
  showDraft(points) {
    this.showTrail(points);
    const end = points[points.length - 1];
    this.handle = this._ring(end.x, end.z, '#ffffff', 2.6);
    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.9, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#e03c31', depthTest: false }),
    );
    dot.position.copy(this.handle.position);
    dot.renderOrder = 23;
    this.group.add(this.handle, dot);
  }

  /** Soft shading over the valley floor where the town can go. */
  _buildTownLand() {
    const t = this.world.terrain;
    const step = t.cell;
    const positions = [];
    for (let z = 0; z < t.size; z += step) {
      for (let x = 0; x < t.size; x += step) {
        if (!t.isTownLand(x + step / 2, z + step / 2)) continue;
        const v = (px, pz) => [px, t.heightAt(px, pz) + 0.15, pz];
        const a = v(x, z);
        const b = v(x + step, z);
        const c = v(x + step, z + step);
        const d = v(x, z + step);
        positions.push(...a, ...c, ...b, ...a, ...d, ...c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#5aa0e6', transparent: true, opacity: 0.2, depthWrite: false }));
    mesh.renderOrder = 2;
    return mesh;
  }

  /** Where a building would go: its lot, green if it fits, red if not. */
  showLot(type, plan) {
    this.clear();
    const s = BUILDINGS[type];
    const t = this.world.terrain;
    const color = plan.ok ? '#3fbf6a' : '#e5484d';
    const lot = new THREE.Mesh(
      new THREE.BoxGeometry(s.w, 1.2, s.d),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthTest: false }),
    );
    lot.position.set(plan.x, t.heightAt(plan.x, plan.z) + 0.6, plan.z);
    lot.rotation.y = Math.PI / 4;
    lot.renderOrder = 22;
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(s.w, 1.2, s.d)),
      new THREE.LineBasicMaterial({ color: '#ffffff', depthTest: false }),
    );
    edge.position.copy(lot.position);
    edge.rotation.y = Math.PI / 4;
    edge.renderOrder = 23;
    this.group.add(lot, edge);
  }

  /** Soft shading over the base area, where guests can walk. */
  _buildBaseArea() {
    const t = this.world.terrain;
    const step = t.cell;
    const positions = [];
    for (let z = 0; z < t.size; z += step) {
      for (let x = 0; x < t.size; x += step) {
        if (!t.isBaseArea(x + step / 2, z + step / 2)) continue;
        const v = (px, pz) => [px, t.heightAt(px, pz) + 0.15, pz];
        const a = v(x, z);
        const b = v(x + step, z);
        const c = v(x + step, z + step);
        const d = v(x, z + step);
        positions.push(...a, ...c, ...b, ...a, ...d, ...c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: '#e9b93a', transparent: true, opacity: 0.24, depthWrite: false }),
    );
    mesh.renderOrder = 2;
    return mesh;
  }

  /** Live preview of a trail while the finger is down (or waiting for confirm). */
  showTrail(points, invalid = false) {
    this.clear();
    if (points.length < 2) return;
    const terrain = this.world.terrain;
    const path = buildPath(terrain, resample(points, 1));
    if (path.length < 2) return;
    const slopes = localSlopes(path);
    const red = new THREE.Color('#e5484d');
    const colors = slopes.map((s) => (invalid ? red : slopeColor(s).clone()));
    // Stronger colors than the built trail so it reads as "in progress".
    for (const c of colors) if (!invalid) c.offsetHSL(0, 0.15, -0.12);
    const mesh = new THREE.Mesh(ribbonGeometry(terrain, path, 2.2, 0.35, colors), this.ribbonMat);
    mesh.renderOrder = 20;
    this.group.add(mesh);
  }

  /** First tap of a lift: a ring where the station will go. */
  showLiftStart(p) {
    this.clear();
    this.group.add(this._ring(p.x, p.z, '#ffffff', 2.2));
  }

  /** Full lift preview between two points. */
  showLift(plan, a, b) {
    this.clear();
    const ok = plan.ok;
    const color = ok ? '#ffffff' : '#e5484d';
    this.group.add(this._ring(a.x, a.z, color, 2.2), this._ring(b.x, b.z, color, 2.2));
    const terrain = this.world.terrain;
    let pts;
    if (ok) {
      const lift = plan.lift;
      pts = [];
      for (let k = 0; k <= 40; k++) {
        const c = cablePoint(lift, k / 40);
        pts.push(new THREE.Vector3(c.x, c.y, c.z));
      }
      const towerMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, depthTest: false });
      for (const t of lift.towers) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, t.height, 5), towerMat);
        m.position.set(t.x, t.ground + t.height / 2, t.z);
        m.renderOrder = 20;
        this.group.add(m);
      }
    } else {
      pts = [a, b].map((p) => new THREE.Vector3(p.x, terrain.heightAt(p.x, p.z) + 3, p.z));
    }
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineDashedMaterial({ color, dashSize: 1.2, gapSize: 0.8, depthTest: false }),
    );
    line.computeLineDistances();
    line.renderOrder = 21;
    this.group.add(line);
  }

  /** Adding a stop: the lift line carried on up and down, so you can see where to tap. */
  showExtendGuide(lift) {
    this.clear();
    const terrain = this.world.terrain;
    const pts = [];
    for (let d = -90; d <= lift.length + 90; d += 1.5) {
      const x = lift.bottom.x + lift.dirX * d;
      const z = lift.bottom.z + lift.dirZ * d;
      if (!terrain.inBounds(x, z, 2)) continue;
      // Only the parts beyond the stations: that's where a new one can go.
      if (d > -6 && d < lift.length + 6) {
        if (pts.length) this._dash(pts.splice(0));
        continue;
      }
      pts.push(new THREE.Vector3(x, terrain.heightAt(x, z) + 0.5, z));
    }
    if (pts.length) this._dash(pts);
    for (const st of [lift.bottom, ...(lift.stops || []), lift.top]) this.group.add(this._ring(st.x, st.z, '#ffffff', 2.2));
  }

  _dash(pts) {
    if (pts.length < 2) return;
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineDashedMaterial({ color: '#ffffff', dashSize: 1.2, gapSize: 0.8, depthTest: false }),
    );
    line.computeLineDistances();
    line.renderOrder = 21;
    this.group.add(line);
  }

  _ring(x, z, color, r) {
    const terrain = this.world.terrain;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r * 0.75, r, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false }),
    );
    ring.position.set(x, terrain.heightAt(x, z) + 0.3, z);
    ring.renderOrder = 22;
    return ring;
  }

  /** In trail mode, pulse markers at lift tops so players know where trails can start. */
  updateMarkers(mode) {
    const world = this.world;
    if (this.markerRevision !== world.revision || this.markerMode !== mode) {
      for (const c of [...this.markers.children]) {
        this.markers.remove(c);
        if (c !== this.baseArea && c !== this.townLand) c.geometry?.dispose();
      }
      if (mode === 'lift' || mode === 'trail') {
        this.baseArea = this.baseArea || this._buildBaseArea();
        this.markers.add(this.baseArea);
      }
      if (mode === 'town') {
        this.townLand = this.townLand || this._buildTownLand();
        this.markers.add(this.townLand);
      }
      if (mode === 'trail') {
        for (const lift of world.lifts.values()) {
          for (const st of [...(lift.stops || []), lift.top]) {
            const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 3, 28).rotateX(-Math.PI / 2), this.markerMat);
            ring.position.set(st.x, st.y + 0.3, st.z);
            ring.renderOrder = 15;
            this.markers.add(ring);
          }
        }
      }
      this.markerRevision = world.revision;
      this.markerMode = mode;
    }
    const pulse = 1 + Math.sin(performance.now() / 260) * 0.12;
    for (const m of this.markers.children) if (m !== this.baseArea) m.scale.setScalar(pulse);
    if (this.handle) this.handle.scale.setScalar(1 + Math.sin(performance.now() / 200) * 0.18);
  }
}

export const LIFT_SPEC = LIFT_TYPES.double;
