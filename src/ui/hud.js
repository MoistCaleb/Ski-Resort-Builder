// On-screen UI: top bar, tool bar, hints, info cards, toasts and the day summary.

import { winterDateLabel } from '../sim/seasons.js';

export const ICONS = {
  star: '<svg viewBox="0 0 24 24"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill="currentColor"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  flag: '<svg viewBox="0 0 24 24"><path d="M7 21V3.5M7 4.5h11l-3.2 4.2L18 13H7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/></svg>',
  pencil: '<svg viewBox="0 0 24 24"><path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19z M13.5 7l3.5 3.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  explore:
    '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm3.5 5.5-2 5-5 2 2-5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  lift:
    '<svg viewBox="0 0 24 24"><path d="M3 5 21 3M12 4v7M7 11h10v3a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM8 16v4M16 16v4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  trail:
    '<svg viewBox="0 0 24 24"><path d="M6 3c4 2 8 3 7 6s-8 3-7 6 7 3 11 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  town: '<svg viewBox="0 0 24 24"><path d="M3 20V11l5-4 5 4v9M13 20v-6l4-3.2 4 3.2v6M2 20h20M7 20v-4h2v4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>',
  remove:
    '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
  people:
    '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3" fill="currentColor"/><circle cx="17" cy="9" r="2.4" fill="currentColor" opacity=".7"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6zM14 20c0-3 1.5-4.6 3-4.6S21 17 21 20z" fill="currentColor"/></svg>',
  turnLeft: '<svg viewBox="0 0 24 24"><path d="M8.5 6.5H4.5V2.5M4.8 6.3A8.2 8.2 0 1 1 3.8 13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  turnRight: '<svg viewBox="0 0 24 24"><path d="M15.5 6.5h4V2.5M19.2 6.3A8.2 8.2 0 1 0 20.2 13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  coin: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="currentColor"/><path d="M14.8 9.2c-.5-.9-1.5-1.4-2.8-1.4-1.6 0-2.7.8-2.7 2 0 2.8 5.6 1.4 5.6 4.3 0 1.2-1.2 2.1-2.9 2.1-1.4 0-2.5-.6-3-1.6M12 6.2v1.6M12 16.2v1.6" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>',
  leaf: '<svg viewBox="0 0 24 24"><path d="M5 19c0-8 5-14 15-15-1 10-7 15-15 15z" fill="currentColor"/><path d="M4 20l8-8" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>',
  flake: '<svg viewBox="0 0 24 24"><path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6M9.5 3.8 12 6.2l2.5-2.4M9.5 20.2 12 17.8l2.5 2.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cloud: '<svg viewBox="0 0 24 24"><path d="M7 18.5a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 9.5a4.5 4.5 0 0 1-.5 9z" fill="currentColor"/></svg>',
  snowing:
    '<svg viewBox="0 0 24 24"><path d="M7 14.5a4 4 0 0 1-.4-8A5.6 5.6 0 0 1 17.4 6.7a4 4 0 0 1-.4 7.8z" fill="currentColor"/><circle cx="8" cy="18" r="1.3" fill="currentColor"/><circle cx="12" cy="20.5" r="1.3" fill="currentColor"/><circle cx="16" cy="18" r="1.3" fill="currentColor"/></svg>',
  storm:
    '<svg viewBox="0 0 24 24"><path d="M7 13.5a4 4 0 0 1-.4-8A5.6 5.6 0 0 1 17.4 5.7a4 4 0 0 1-.4 7.8z" fill="currentColor"/><path d="M3 16.5h11M6 19.5h12M9 22h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  thaw:
    '<svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="3.6" fill="currentColor"/><path d="M9 2.5v1.6M2.5 9h1.6M4.4 4.4l1.1 1.1M13.6 4.4l-1.1 1.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M16.5 11.5c2 2.6 3 4.3 3 5.6a3 3 0 0 1-6 0c0-1.3 1-3 3-5.6z" fill="currentColor"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

export function weatherIcon(type) {
  return { sun: ICONS.sun, cloud: ICONS.cloud, snow: ICONS.snowing, storm: ICONS.storm, thaw: ICONS.thaw }[type] || ICONS.flake;
}

export function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

export class Hud {
  constructor(root, handlers) {
    this.h = handlers;
    this.root = root;

    // Top bar
    const top = el('div', 'topbar');
    this.clock = el('div', 'pill clock', '');
    this.people = el('div', 'pill people', '');
    this.moneyBtn = el('button', 'pill money', '');
    this.moneyBtn.setAttribute('aria-label', 'Resort finances, research and goals');
    this.moneyBtn.addEventListener('click', () => this.h.openResort());
    const left = el('div', 'top-left');
    left.append(this.clock, this.moneyBtn, this.people);
    const speeds = el('div', 'pill speeds');
    this.speedButtons = [0, 1, 2, 3].map((s) => {
      const b = el('button', 'speed', s === 0 ? ICONS.pause : `${s}×`);
      b.setAttribute('aria-label', s === 0 ? 'Pause' : `Speed ${s}`);
      b.addEventListener('click', () => this.h.setSpeed(s));
      speeds.append(b);
      return b;
    });
    const menuBtn = el('button', 'pill icon-btn', ICONS.menu);
    menuBtn.setAttribute('aria-label', 'Menu');
    menuBtn.addEventListener('click', () => this.h.openMenu());
    const right = el('div', 'top-right');
    right.append(speeds, menuBtn);
    top.append(left, right);

    // Hint + toast
    this.hint = el('div', 'hint');
    this.toastEl = el('div', 'toast');

    // Info card (bottom sheet)
    this.card = el('div', 'card hidden');

    // Tool bar
    const tools = el('div', 'toolbar');
    this.toolButtons = {};
    for (const [mode, label] of [['explore', 'Explore'], ['lift', 'Lift'], ['trail', 'Trail'], ['town', 'Town'], ['remove', 'Remove']]) {
      const b = el('button', 'tool', `${ICONS[mode]}<span>${label}</span>`);
      b.addEventListener('click', () => this.h.setMode(mode));
      tools.append(b);
      this.toolButtons[mode] = b;
    }

    // Turn the camera a step left or right.
    const turns = el('div', 'turns');
    this.turnButtons = [-1, 1].map((d) => {
      const b = el('button', 'pill icon-btn', d < 0 ? ICONS.turnLeft : ICONS.turnRight);
      b.setAttribute('aria-label', d < 0 ? 'Turn the view left' : 'Turn the view right');
      b.addEventListener('click', () => this.h.turn(d));
      turns.append(b);
      return b;
    });

    this.modal = el('div', 'modal hidden');
    root.append(top, this.hint, this.toastEl, this.card, tools, turns, this.modal);

    // Buttons inside cards and panels carry data-act; one listener handles them all.
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-act]');
      if (t && root.contains(t) && !t.disabled) this.h.action(t.dataset.act, t.dataset, t);
    });
  }

  /** Grey out the turn button that has no further step. */
  setTurn(step) {
    this.turnButtons[0].disabled = step <= -1;
    this.turnButtons[1].disabled = step >= 1;
  }

  setMode(mode) {
    for (const [m, b] of Object.entries(this.toolButtons)) b.classList.toggle('active', m === mode);
  }

  /** action: optional {label, act} for a button under the text. */
  /** action: one {label, act}, or a list of them shown side by side. */
  setHint(text, action = null) {
    const actions = Array.isArray(action) ? action : action ? [action] : [];
    const key = `${text}|${actions.map((a) => a.label).join('|')}`;
    if (key === this._hintKey) return;
    this._hintKey = key;
    this.hint.textContent = text || '';
    if (actions.length) {
      const row = el('div', 'hint-acts');
      for (const a of actions) {
        const b = el('button', `btn hint-btn${a.kind ? ` ${a.kind}` : ''}`, esc(a.label));
        b.dataset.act = a.act;
        row.append(b);
      }
      this.hint.append(row);
    }
    this.hint.classList.toggle('hidden', !text);
  }

  /** kind: info, good, error or milestone. */
  toast(text, kind = 'info', ms = 2600) {
    // Sit just under the top bar, however many rows it wrapped into.
    const bar = this.root.querySelector('.topbar');
    if (bar) this.toastEl.style.top = `${bar.getBoundingClientRect().bottom + 8}px`;
    this.toastEl.textContent = text;
    this.toastEl.className = `toast show ${kind}`;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  update(world) {
    let clock;
    if (world.inSummer) {
      const n = world.monthsToOpening;
      const progress = Math.min(100, (world.season.clock / world.monthSeconds) * 100);
      const month = world.monthName.slice(0, 3);
      clock = `${ICONS.leaf}<b>${month}</b><span>${n <= 1 ? 'opening next' : `${n} mo to opening`}</span><i class="month-bar" style="width:${progress.toFixed(1)}%"></i>`;
    } else {
      const evening = world.minutes >= 16 * 60 && !(world.nightToday && world.liftsOpen);
      const night = world.nightToday && world.liftsOpen && world.minutes >= 16 * 60;
      const date = world.seasonsOn ? winterDateLabel(world.hemisphere, world.season.day) : `Day ${world.day}`;
      const holiday = world.seasonsOn && world.todayDemand.holiday;
      const note = evening ? '<em>closed</em>' : night ? '<b class="night-note">night skiing</b>' : world.liftsOpen ? (holiday ? '<em>holidays</em>' : '') : '<em>opens 9 AM</em>';
      const wx = world.weather?.today?.type;
      const icon = wx ? weatherIcon(wx) : world.seasonsOn ? ICONS.flake : ICONS.sun;
      clock = `<i class="wx wx-${wx || 'none'}">${icon}</i><b>${date}</b><span>${world.clockText()}</span>${note}`;
    }
    if (this.clock.innerHTML !== clock) this.clock.innerHTML = clock;
    this.clock.classList.toggle('summer', world.inSummer);
    this.people.classList.toggle('hidden', world.inSummer);
    this.people.innerHTML = `${ICONS.people}<b>${world.skiers.size}</b><span>on the mountain</span>`;
    const cash = Math.round(world.cash);
    const money = `${cash < 0 ? '-' : ''}$${Math.abs(cash).toLocaleString('en-US')}`;
    const label = world.rules?.money === false ? 'Free play' : money;
    const html = `<b class="${cash < 0 ? 'neg' : ''}">${label}</b><span class="stars">${ICONS.star}${world.reputation.toFixed(1)}</span>`;
    if (this.moneyBtn.innerHTML !== html) this.moneyBtn.innerHTML = html;
    this.speedButtons.forEach((b, s) => b.classList.toggle('active', world.speed === s));
  }

  /**
   * Show the bottom card. body: HTML string (already escaped).
   * buttons: [{label, kind: 'primary'|'danger'|'ghost', onClick}]
   */
  showCard(body, buttons = [], { closable = true, actions = '', rename = null } = {}) {
    this.card.innerHTML = '';
    this.card.classList.toggle('has-rename', !!rename);
    if (rename) {
      const b = el('button', 'card-rename', ICONS.pencil);
      b.setAttribute('aria-label', 'Rename');
      b.addEventListener('click', rename);
      this.card.append(b);
    }
    if (closable) {
      const close = el('button', 'card-close', ICONS.close);
      close.setAttribute('aria-label', 'Close');
      close.addEventListener('click', () => this.h.closeCard());
      this.card.append(close);
    }
    const scroll = el('div', 'card-scroll');
    this.card.append(scroll);
    this.cardBody = el('div', 'card-body', body);
    scroll.append(this.cardBody);
    // Actions don't refresh with the live stats, so a button can't vanish under a finger.
    this.cardActions = el('div', 'card-actions', actions);
    scroll.append(this.cardActions);
    if (buttons.length) {
      const row = el('div', 'card-buttons');
      for (const btn of buttons) {
        const b = el('button', `btn ${btn.kind || 'ghost'}`, esc(btn.label));
        b.addEventListener('click', btn.onClick);
        row.append(b);
      }
      scroll.append(row);
    }
    this.card.classList.remove('hidden');
    document.body.classList.add('card-open');
  }

  updateCardBody(body) {
    if (this.cardBody && this.cardBody.innerHTML !== body) this.cardBody.innerHTML = body;
  }

  setCardActions(html) {
    if (this.cardActions) this.cardActions.innerHTML = html;
  }

  hideCard() {
    this.card.classList.add('hidden');
    document.body.classList.remove('card-open');
    this.cardBody = null;
  }

  get cardOpen() {
    return !this.card.classList.contains('hidden');
  }

  showModal(html, buttons, cls = '') {
    this.modal.innerHTML = '';
    const box = el('div', `modal-box ${cls}`, html);
    const row = el('div', 'card-buttons');
    for (const btn of buttons) {
      const b = el('button', `btn ${btn.kind || 'ghost'}`, esc(btn.label));
      b.addEventListener('click', btn.onClick);
      row.append(b);
    }
    box.append(row);
    this.modal.append(box);
    this.modal.classList.remove('hidden');
  }

  /** Replace the modal's content (keeps its buttons). */
  updateModal(html) {
    const box = this.modal.querySelector('.modal-box');
    const row = box?.querySelector(':scope > .card-buttons');
    if (!box) return;
    const top = box.scrollTop;
    box.innerHTML = html;
    if (row) box.append(row);
    box.scrollTop = top;
  }

  hideModal() {
    this.modal.classList.add('hidden');
  }

  get modalOpen() {
    return !this.modal.classList.contains('hidden');
  }
}
