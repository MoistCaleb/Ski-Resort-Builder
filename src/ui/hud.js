// On-screen UI: top bar, tool bar, hints, info cards, toasts and the day summary.

const ICONS = {
  explore:
    '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm3.5 5.5-2 5-5 2 2-5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  lift:
    '<svg viewBox="0 0 24 24"><path d="M3 5 21 3M12 4v7M7 11h10v3a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM8 16v4M16 16v4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  trail:
    '<svg viewBox="0 0 24 24"><path d="M6 3c4 2 8 3 7 6s-8 3-7 6 7 3 11 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  remove:
    '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
  people:
    '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3" fill="currentColor"/><circle cx="17" cy="9" r="2.4" fill="currentColor" opacity=".7"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6zM14 20c0-3 1.5-4.6 3-4.6S21 17 21 20z" fill="currentColor"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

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
    const left = el('div', 'top-left');
    left.append(this.clock, this.people);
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
    for (const [mode, label] of [['explore', 'Explore'], ['lift', 'Lift'], ['trail', 'Trail'], ['remove', 'Remove']]) {
      const b = el('button', 'tool', `${ICONS[mode]}<span>${label}</span>`);
      b.addEventListener('click', () => this.h.setMode(mode));
      tools.append(b);
      this.toolButtons[mode] = b;
    }

    this.modal = el('div', 'modal hidden');
    root.append(top, this.hint, this.toastEl, this.card, tools, this.modal);
  }

  setMode(mode) {
    for (const [m, b] of Object.entries(this.toolButtons)) b.classList.toggle('active', m === mode);
  }

  setHint(text) {
    this.hint.textContent = text || '';
    this.hint.classList.toggle('hidden', !text);
  }

  toast(text, kind = 'info', ms = 2600) {
    this.toastEl.textContent = text;
    this.toastEl.className = `toast show ${kind}`;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  update(world) {
    const evening = world.minutes >= 16 * 60;
    this.clock.innerHTML = `${ICONS.sun}<b>Day ${world.day}</b><span>${world.clockText()}</span>${
      evening ? '<em>closed</em>' : world.liftsOpen ? '' : '<em>opens 9 AM</em>'
    }`;
    this.people.innerHTML = `${ICONS.people}<b>${world.skiers.size}</b><span>on the mountain</span>`;
    this.speedButtons.forEach((b, s) => b.classList.toggle('active', world.speed === s));
  }

  /**
   * Show the bottom card. body: HTML string (already escaped).
   * buttons: [{label, kind: 'primary'|'danger'|'ghost', onClick}]
   */
  showCard(body, buttons = [], { closable = true } = {}) {
    this.card.innerHTML = '';
    if (closable) {
      const close = el('button', 'card-close', '×');
      close.setAttribute('aria-label', 'Close');
      close.addEventListener('click', () => this.h.closeCard());
      this.card.append(close);
    }
    this.cardBody = el('div', 'card-body', body);
    this.card.append(this.cardBody);
    if (buttons.length) {
      const row = el('div', 'card-buttons');
      for (const btn of buttons) {
        const b = el('button', `btn ${btn.kind || 'ghost'}`, esc(btn.label));
        b.addEventListener('click', btn.onClick);
        row.append(b);
      }
      this.card.append(row);
    }
    this.card.classList.remove('hidden');
    document.body.classList.add('card-open');
  }

  updateCardBody(body) {
    if (this.cardBody && this.cardBody.innerHTML !== body) this.cardBody.innerHTML = body;
  }

  hideCard() {
    this.card.classList.add('hidden');
    document.body.classList.remove('card-open');
    this.cardBody = null;
  }

  get cardOpen() {
    return !this.card.classList.contains('hidden');
  }

  showModal(html, buttons) {
    this.modal.innerHTML = '';
    const box = el('div', 'modal-box', html);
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

  hideModal() {
    this.modal.classList.add('hidden');
  }

  get modalOpen() {
    return !this.modal.classList.contains('hidden');
  }
}
