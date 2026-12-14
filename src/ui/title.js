// Title screen and the new-resort setup: resort name, map type, map number and rules.

import { MAP_TYPES, Terrain } from '../sim/terrain.js';
import { DEFAULT_RULES, RULE_OPTIONS, cleanName, randomResortName } from '../sim/rules.js';
import { drawPreview } from '../render/preview.js';
import { posterSvg } from './art.js';
import { esc } from './hud.js';
import { hashString } from '../sim/rng.js';

const STORE = 'ski-resort-builder.setup';

const DICE =
  '<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="3.5" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="8.5" cy="8.5" r="1.6" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.6" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.6" fill="currentColor"/></svg>';
const BACK =
  '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function randomSeed() {
  return String(Math.floor(Math.random() * 900000) + 100000);
}

function loadSetup() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORE) || '{}') || {};
  } catch {
    saved = {};
  }
  return {
    resortName: randomResortName(),
    mapType: MAP_TYPES[saved.mapType] ? saved.mapType : 'classic',
    seed: randomSeed(),
    rules: { ...DEFAULT_RULES, ...(saved.rules || {}) },
  };
}

function saveSetup(setup) {
  try {
    localStorage.setItem(STORE, JSON.stringify({ mapType: setup.mapType, rules: setup.rules }));
  } catch {
    // Storage can be unavailable (private mode, sandboxed frames); the defaults still work.
  }
}

export class TitleScreen {
  /** handlers: {start(setup), resume(), help()} */
  constructor(root, handlers) {
    this.h = handlers;
    this.el = document.createElement('div');
    this.el.className = 'title-screen hidden';
    root.append(this.el);
    this.setup = loadSetup();
    this.canResume = false;
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('input', (e) => this.onInput(e));
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.target.blur();
    });
  }

  get open() {
    return !this.el.classList.contains('hidden');
  }

  hide() {
    this.el.classList.add('hidden');
  }

  /** The front page: poster, sign, buttons. */
  showTitle() {
    this.page = 'title';
    this.el.classList.remove('hidden');
    this.el.innerHTML = `
      <div class="title-art">${posterSvg({ sky: 150, fit: 'xMidYMax slice' })}</div>
      <div class="title-front">
        <div class="trailhead">
          <h1>Ski Resort<br>Builder</h1>
          <div class="trailhead-syms"><i class="sym green"></i><i class="sym blue"></i><i class="sym black"></i><i class="sym double"></i></div>
        </div>
        <div class="title-buttons">
          ${this.canResume ? '<button class="btn primary" data-act="resume">Continue</button>' : ''}
          <button class="btn ${this.canResume ? '' : 'primary'}" data-act="setup">New resort</button>
          <button class="btn" data-act="help">How to play</button>
        </div>
      </div>`;
  }

  /** Choose a name, a map and the rules. */
  showSetup() {
    this.page = 'setup';
    this.el.classList.remove('hidden');
    const s = this.setup;
    const tiles = Object.entries(MAP_TYPES)
      .map(
        ([id, t]) => `<button class="map-tile ${s.mapType === id ? 'on' : ''}" data-act="map" data-id="${id}" aria-pressed="${s.mapType === id}">
          <canvas data-map="${id}" aria-hidden="true"></canvas>
          <b>${esc(t.name)}</b><small>${esc(t.blurb)}</small></button>`,
      )
      .join('');
    this.el.innerHTML = `
      <div class="title-art dim">${posterSvg({ sky: 230, fit: 'xMidYMax slice' })}</div>
      <div class="setup">
        <div class="setup-head">
          <button class="icon-plain" data-act="back" aria-label="Back to the title screen">${BACK}</button>
          <h2>New resort</h2>
        </div>
        <div class="setup-body">
          <label class="field-label" for="setup-name">Resort name</label>
          <div class="field">
            <input id="setup-name" maxlength="32" autocomplete="off" spellcheck="false" value="${esc(s.resortName)}">
            <button class="icon-plain" data-act="name-dice" aria-label="Random name">${DICE}</button>
          </div>

          <div class="setup-title">Mountain</div>
          <div class="map-grid">${tiles}</div>
          <label class="field-label" for="setup-seed">Map number</label>
          <div class="field">
            <input id="setup-seed" maxlength="24" autocomplete="off" spellcheck="false" inputmode="text" value="${esc(s.seed)}">
            <button class="icon-plain" data-act="seed-dice" aria-label="New map number">${DICE}</button>
          </div>
          <p class="field-help">Same number and type, same mountain. Share it with a friend.</p>

          <div class="setup-title">Rules</div>
          <div class="rules">${this.rulesHtml()}</div>
        </div>
        <div class="setup-foot">
          <button class="btn primary" data-act="start">Open the resort</button>
        </div>
      </div>`;
    this.drawPreviews();
  }

  rulesHtml() {
    const r = this.setup.rules;
    return RULE_OPTIONS.filter((o) => !o.money || r.money)
      .map((o) => {
        const current = o.choices.find((c) => c.value === r[o.key]) || o.choices[0];
        const buttons = o.choices
          .map(
            (c, i) =>
              `<button data-act="rule" data-key="${o.key}" data-i="${i}" class="${c === current ? 'on' : ''}" aria-pressed="${c === current}">${esc(c.label)}</button>`,
          )
          .join('');
        return `<div class="rule"><div class="rule-label">${esc(o.label)}</div>
          <div class="segmented">${buttons}</div>
          ${current.help ? `<div class="field-help">${esc(current.help)}</div>` : ''}</div>`;
      })
      .join('');
  }

  drawPreviews() {
    clearTimeout(this.previewTimer);
    // Let the layout settle so each canvas has its size.
    this.previewTimer = setTimeout(() => {
      const seed = this.seedNumber();
      for (const canvas of this.el.querySelectorAll('canvas[data-map]')) {
        const terrain = new Terrain({ seed, type: canvas.dataset.map, resolution: 40 });
        drawPreview(canvas, terrain);
      }
    }, 30);
  }

  /** The same seed the world will use for this text. */
  seedNumber() {
    const text = String(this.setup.seed).trim() || '1';
    return /^\d+$/.test(text) ? Number(text) >>> 0 : hashString(text);
  }

  onInput(e) {
    if (e.target.id === 'setup-name') this.setup.resortName = e.target.value;
    if (e.target.id === 'setup-seed') {
      this.setup.seed = e.target.value;
      this.drawPreviews();
    }
  }

  onClick(e) {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act;
    const s = this.setup;
    if (act === 'resume') this.h.resume();
    else if (act === 'help') this.h.help();
    else if (act === 'setup') this.showSetup();
    else if (act === 'back') this.showTitle();
    else if (act === 'name-dice') {
      s.resortName = randomResortName();
      this.el.querySelector('#setup-name').value = s.resortName;
    } else if (act === 'seed-dice') {
      s.seed = randomSeed();
      this.el.querySelector('#setup-seed').value = s.seed;
      this.drawPreviews();
    } else if (act === 'map') {
      s.mapType = t.dataset.id;
      for (const tile of this.el.querySelectorAll('.map-tile')) {
        tile.classList.toggle('on', tile === t);
        tile.setAttribute('aria-pressed', String(tile === t));
      }
    } else if (act === 'rule') {
      const opt = RULE_OPTIONS.find((o) => o.key === t.dataset.key);
      const value = opt.choices[Number(t.dataset.i)].value;
      s.rules[opt.key] = value;
      // Free play is about building: unlock everything by default.
      if (opt.key === 'money') s.rules.unlockAll = !value;
      this.el.querySelector('.rules').innerHTML = this.rulesHtml();
    } else if (act === 'start') {
      saveSetup(s);
      this.h.start({
        resortName: cleanName(s.resortName) || randomResortName(),
        mapType: s.mapType,
        seed: String(s.seed).trim() || randomSeed(),
        rules: { ...s.rules },
      });
      // Next time, offer a fresh map and name.
      this.setup = { ...s, seed: randomSeed(), resortName: randomResortName(), rules: { ...s.rules } };
    }
  }
}

