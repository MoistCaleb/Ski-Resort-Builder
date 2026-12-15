// Build-mode feedback: the trail being drawn, the lift being placed, and snap markers.

import * as THREE from 'three';
import { LIFT_TYPES, buildPath, localSlopes, resample, cablePoint } from '../sim/network.js';
import { ribbonGeometry, slopeColor } from './networkView.js';
import { BUILDINGS, doorOf, fromUV, toUV, roadPoints } from '../sim/town.js';
import { LOT_DEPTH, PARKING_TIERS } from '../sim/transport.js';
import { OFFICE } from '../sim/site.js';
import { PATH_WIDTH } from '../sim/paths.js';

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
    const color = plan.ok ? '#3fbf6a' : plan.same ? '#5aa0e6' : '#e5484d';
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

  /** A flat box in the rotated frame (w across, d toward the camera), green or red. */
  _box(x, z, w, d, ok, h = 1.2) {
    const t = this.world.terrain;
    const color = ok ? '#3fbf6a' : '#e5484d';
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthTest: false }),
    );
    box.position.set(x, t.heightAt(x, z) + h / 2, z);
    box.rotation.y = Math.PI / 4;
    box.renderOrder = 22;
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d)), new THREE.LineBasicMaterial({ color: '#ffffff', depthTest: false }));
    edge.position.copy(box.position);
    edge.rotation.y = Math.PI / 4;
    edge.renderOrder = 23;
    this.group.add(box, edge);
  }

  /** Setup: where the ticket office would go. */
  showOffice(plan) {
    this.clear();
    this._box(plan.x, plan.z, OFFICE.w, OFFICE.d, plan.ok, 2.4);
  }

  /** Setup: the parking lot, the room it grows into (dashed), and the road out. */
  showParking(plan) {
    this.clear();
    const t = this.world.terrain;
    this._box(plan.x, plan.z, PARKING_TIERS[0].w, LOT_DEPTH, plan.ok, 0.6);
    const c = toUV(plan.x, plan.z);
    const W = PARKING_TIERS[PARKING_TIERS.length - 1].w / 2;
    const D = LOT_DEPTH / 2;
    const corners = [[-D, -W], [-D, W], [D, W], [D, -W], [-D, -W]].map(([du, dv]) => {
      const p = fromUV(c.u + du, c.v + dv);
      return new THREE.Vector3(p.x, t.heightAt(p.x, p.z) + 0.4, p.z);
    });
    this._dash(corners);
    // The gate: where the road will leave the lot.
    if (plan.ok && plan.gate) this.group.add(this._ribbon(plan.gate, 3.6, '#ffffff', 0.7));
  }

  /**
   * Setup: the road laid so far (smoothed, as it will be built), a ring at each tap,
   * and the stretch to the latest tap, red when it can't go there.
   */
  showRoad(line, taps, leg = null) {
    this.clear();
    if (line.length >= 2) this.group.add(this._ribbon(line, 3.6, taps.length ? '#7d7f8a' : '#ffffff', taps.length ? 0.9 : 0.75));
    for (const p of taps) this.group.add(this._ring(p.x, p.z, '#ffffff', 1.6));
    if (leg) {
      this.group.add(this._ribbon([leg.a, leg.b], 3.6, leg.ok ? '#3fbf6a' : '#e5484d', 0.75));
      this.group.add(this._ring(leg.b.x, leg.b.z, leg.ok ? '#ffffff' : '#e5484d', 1.6));
    }
  }

  /** A flat band of the given width along a polyline, drawn over the ground. */
  _ribbon(pts, width, color, opacity) {
    const t = this.world.terrain;
    const dense = [];
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) {
        dense.push(pts[0]);
        continue;
      }
      const a = pts[i - 1];
      const b = pts[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
      for (let k = 1; k <= n; k++) dense.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
    }
    const half = width / 2;
    const at = (i, s) => {
      const a = dense[Math.max(0, i - 1)];
      const b = dense[Math.min(dense.length - 1, i + 1)];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const x = dense[i].x + ((b.z - a.z) / len) * half * s;
      const z = dense[i].z - ((b.x - a.x) / len) * half * s;
      return [x, t.heightAt(x, z) + 0.3, z];
    };
    const pos = [];
    for (let i = 0; i < dense.length - 1; i++) {
      const A = at(i, -1);
      const B = at(i, 1);
      const C = at(i + 1, 1);
      const D = at(i + 1, -1);
      pos.push(...A, ...B, ...C, ...A, ...C, ...D);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, side: THREE.DoubleSide }));
    mesh.renderOrder = 21;
    return mesh;
  }

  /** Path drawing: the start ring, and the stretch to the next tap. */
  showPathStart(p) {
    this.clear();
    this.handle = this._ring(p.x, p.z, '#ffffff', 1.8);
    this.group.add(this.handle);
  }

  showPathPlan(plan) {
    this.clear();
    const t = this.world.terrain;
    const a = plan.a;
    const b = plan.b;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = ((b.z - a.z) / len) * (PATH_WIDTH / 2);
    const nz = (-(b.x - a.x) / len) * (PATH_WIDTH / 2);
    const steps = Math.max(1, Math.ceil(len / 1.5));
    const pos = [];
    for (let k = 0; k < steps; k++) {
      const p0 = { x: a.x + ((b.x - a.x) * k) / steps, z: a.z + ((b.z - a.z) * k) / steps };
      const p1 = { x: a.x + ((b.x - a.x) * (k + 1)) / steps, z: a.z + ((b.z - a.z) * (k + 1)) / steps };
      const v = (p, s) => [p.x + nx * s, t.heightAt(p.x + nx * s, p.z + nz * s) + 0.25, p.z + nz * s];
      const A = v(p0, -1);
      const B = v(p0, 1);
      const C = v(p1, 1);
      const D = v(p1, -1);
      pos.push(...A, ...B, ...C, ...A, ...C, ...D);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: plan.ok ? '#3fbf6a' : '#e5484d', transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide }));
    mesh.renderOrder = 22;
    this.group.add(mesh, this._ring(a.x, a.z, '#ffffff', 1.4), this._ring(b.x, b.z, plan.ok ? '#ffffff' : '#e5484d', 1.4));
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
      if (mode === 'lift' || mode === 'trail' || mode === 'setup' || mode === 'town') {
        this.baseArea = this.baseArea || this._buildBaseArea();
        this.markers.add(this.baseArea);
      }
      if (mode === 'town') {
        this.townLand = this.townLand || this._buildTownLand();
        this.markers.add(this.townLand);
      }
      if (mode === 'town') {
        // Every building's door: green when a path links it up, red when it doesn't.
        for (const b of world.town.values()) {
          const door = doorOf(b);
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(0.9, 1.3, 24).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: b.connected === false ? '#e5484d' : '#3fbf6a', transparent: true, opacity: 0.95, depthTest: false }),
          );
          ring.position.set(door.x, world.terrain.heightAt(door.x, door.z) + 0.3, door.z);
          ring.renderOrder = 15;
          this.markers.add(ring);
        }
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
    for (const m of this.markers.children) if (m !== this.baseArea && m !== this.townLand) m.scale.setScalar(pulse);
    if (this.handle) this.handle.scale.setScalar(1 + Math.sin(performance.now() / 200) * 0.18);
  }
}

export const LIFT_SPEC = LIFT_TYPES.double;
