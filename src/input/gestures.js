// Touch and mouse gestures: tap, one-finger drag (draw or pan), two-finger pinch and pan, wheel zoom.

const TAP_SLOP = 9; // pixels a finger can wobble and still count as a tap

export class Gestures {
  /**
   * handlers: {
   *   tap(x, y), dragStart(x, y) -> bool (true = this drag draws instead of panning),
   *   dragMove(x, y), dragEnd(x, y), dragCancel(), pan(fromX, fromY, toX, toY), zoom(factor, x, y)
   * }
   */
  constructor(element, handlers) {
    this.el = element;
    this.h = handlers;
    this.pointers = new Map();
    this.mode = 'idle'; // idle | pending | draw | pan | pinch | done
    element.addEventListener('pointerdown', (e) => this._down(e));
    element.addEventListener('pointermove', (e) => this._move(e));
    element.addEventListener('pointerup', (e) => this._up(e));
    element.addEventListener('pointercancel', (e) => this._up(e, true));
    element.addEventListener('wheel', (e) => this._wheel(e), { passive: false });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _down(e) {
    this.el.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    if (this.pointers.size === 1) {
      this.mode = 'pending';
    } else if (this.pointers.size === 2) {
      if (this.mode === 'draw') this.h.dragCancel?.();
      this.mode = 'pinch';
      const [a, b] = [...this.pointers.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      this.pinchMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }

  _move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const prev = { x: p.x, y: p.y };
    p.x = e.clientX;
    p.y = e.clientY;

    if (this.mode === 'pending' && this.pointers.size === 1) {
      if (Math.hypot(p.x - p.sx, p.y - p.sy) > TAP_SLOP) {
        this.mode = this.h.dragStart?.(p.sx, p.sy) ? 'draw' : 'pan';
        if (this.mode === 'draw') this.h.dragMove?.(p.x, p.y);
        else this.h.pan?.(p.sx, p.sy, p.x, p.y);
      }
      return;
    }
    if (this.mode === 'draw') {
      this.h.dragMove?.(p.x, p.y);
    } else if (this.mode === 'pan') {
      this.h.pan?.(prev.x, prev.y, p.x, p.y);
    } else if (this.mode === 'pinch' && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (this.pinchDist > 0) this.h.zoom?.(dist / this.pinchDist, mid.x, mid.y);
      this.h.pan?.(this.pinchMid.x, this.pinchMid.y, mid.x, mid.y);
      this.pinchDist = dist;
      this.pinchMid = mid;
    }
  }

  _up(e, cancelled = false) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    if (this.mode === 'pending' && !cancelled) this.h.tap?.(p.x, p.y);
    if (this.mode === 'draw') {
      if (cancelled) this.h.dragCancel?.();
      else this.h.dragEnd?.(p.x, p.y);
    }
    if (this.pointers.size === 0) this.mode = 'idle';
    else this.mode = 'done'; // one finger left after a pinch: ignore it until lifted
  }

  _wheel(e) {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.0015);
    this.h.zoom?.(factor, e.clientX, e.clientY);
  }
}
