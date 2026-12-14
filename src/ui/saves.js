// Where saved games live. Always in this browser's localStorage when it's available;
// when the game runs as a claude.ai artifact, also in the player's own private
// database rows, so saves follow them to other devices. Each resort has one slot.

import { saveSummary } from '../sim/save.js';

const INDEX = 'ski-resort-builder.saves';
const SLOT = 'ski-resort-builder.save.';
// Database documents are capped at 256 KiB, so long saves are split into parts.
const PART_CHARS = 160000;
const CLOUD_WAIT_MS = 8000;

function readIndex() {
  try {
    const list = JSON.parse(localStorage.getItem(INDEX) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeIndex(list) {
  localStorage.setItem(INDEX, JSON.stringify(list));
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
}

export function newSaveId() {
  return `r${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export class SaveStore {
  constructor() {
    this.cloud = null;
    this.cloudReady = this._connect();
  }

  async _connect() {
    try {
      if (!window.claude?.use) return null;
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      if (!db || !user) return null;
      const uid = await user.id();
      if (!uid) return null;
      this.cloud = { db, uid };
      return this.cloud;
    } catch {
      return null;
    }
  }

  /** The cloud store if it answers soon, else null. */
  async _cloud() {
    if (this.cloud) return this.cloud;
    return withTimeout(this.cloudReady, CLOUD_WAIT_MS);
  }

  _metaRef(cloud, id) {
    return cloud.db.collection(`data/users/${cloud.uid}`).doc(id);
  }

  /** All saves, newest first: [{id, resortName, day, cash, ...}]. */
  async list() {
    const byId = new Map();
    for (const meta of readIndex()) byId.set(meta.id, { ...meta, where: 'device' });
    const cloud = await this._cloud();
    if (cloud) {
      try {
        const snap = await cloud.db.collection(`data/users/${cloud.uid}`).get();
        for (const doc of snap.docs) {
          const meta = doc.data()?.meta;
          if (!meta) continue;
          const local = byId.get(doc.id);
          if (!local || (meta.savedAt || 0) > (local.savedAt || 0)) byId.set(doc.id, { ...meta, id: doc.id, where: 'cloud' });
        }
      } catch {
        // Offline or not allowed: the local list still works.
      }
    }
    return [...byId.values()].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  }

  /**
   * Save `json` (a string from saveToJson) under `id`.
   * Returns {device, cloud, error?}: where it was stored.
   */
  async save(id, json, { cloud: useCloud = true } = {}) {
    const meta = { id, ...saveSummary(JSON.parse(json)) };
    const result = { device: false, cloud: false };
    try {
      localStorage.setItem(SLOT + id, json);
      writeIndex([meta, ...readIndex().filter((m) => m.id !== id)]);
      result.device = true;
    } catch {
      // Full or unavailable. Make room by dropping this slot's stale copy so a load can't pick it.
      try {
        localStorage.removeItem(SLOT + id);
        writeIndex(readIndex().filter((m) => m.id !== id));
      } catch {
        /* nothing more to do */
      }
    }
    if (useCloud) {
      const cloud = await this._cloud();
      if (cloud) {
        try {
          await this._cloudWrite(cloud, id, json, meta);
          result.cloud = true;
        } catch (e) {
          result.error = e?.code || 'unavailable';
        }
      }
    }
    return result;
  }

  async _cloudWrite(cloud, id, json, meta) {
    const ref = this._metaRef(cloud, id);
    const parts = Math.ceil(json.length / PART_CHARS);
    const stamp = meta.savedAt;
    // Parts first, then the header that points at them, so a half-finished save is never read.
    for (let i = 0; i < parts; i++) {
      await ref.collection('parts').doc(String(i)).set({ stamp, text: json.slice(i * PART_CHARS, (i + 1) * PART_CHARS) });
    }
    await ref.set({ meta, parts, stamp });
  }

  async _cloudRead(cloud, id) {
    const ref = this._metaRef(cloud, id);
    const head = await ref.get();
    if (!head.exists) return null;
    const { parts, stamp } = head.data();
    let json = '';
    for (let i = 0; i < parts; i++) {
      const part = await ref.collection('parts').doc(String(i)).get();
      if (!part.exists || part.data().stamp !== stamp) return null;
      json += part.data().text;
    }
    return { json, savedAt: stamp };
  }

  /** The saved JSON for `id`, newest copy wherever it is, or null. */
  async load(id) {
    let local = null;
    try {
      const json = localStorage.getItem(SLOT + id);
      const meta = readIndex().find((m) => m.id === id);
      if (json) local = { json, savedAt: meta?.savedAt || 0 };
    } catch {
      local = null;
    }
    let remote = null;
    const cloud = await this._cloud();
    if (cloud) {
      try {
        remote = await this._cloudRead(cloud, id);
      } catch {
        remote = null;
      }
    }
    if (remote && (!local || remote.savedAt > local.savedAt)) return remote.json;
    return local ? local.json : null;
  }

  async remove(id) {
    try {
      localStorage.removeItem(SLOT + id);
      writeIndex(readIndex().filter((m) => m.id !== id));
    } catch {
      /* ignore */
    }
    const cloud = await this._cloud();
    if (!cloud) return;
    try {
      const ref = this._metaRef(cloud, id);
      const head = await ref.get();
      const parts = head.exists ? head.data().parts || 0 : 0;
      await ref.delete();
      for (let i = 0; i < parts; i++) await ref.collection('parts').doc(String(i)).delete();
    } catch {
      /* ignore */
    }
  }
}
