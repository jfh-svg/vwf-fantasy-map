import type { Container } from 'pixi.js';

const MIN_SCALE = 0.02;
const MAX_SCALE = 8;

type Listener = () => void;

/** Zoom et déplacement de la vue (n'affecte pas le document). */
export class Viewport {
  scale = 1;
  x = 0;
  y = 0;
  /** Position du curseur en pixels de carte, ou null s'il est hors du canvas. */
  cursor: { x: number; y: number } | null = null;

  /** Si elle renvoie true, la molette est utilisée par un outil au lieu de zoomer. */
  wheelInterceptor: ((e: WheelEvent) => boolean) | null = null;

  private spaceHeld = false;
  private pan: { pointerId: number; sx: number; sy: number; ox: number; oy: number } | null = null;
  private listeners = new Set<Listener>();

  constructor(
    private target: Container,
    private el: HTMLElement,
    private mapSize: () => { width: number; height: number },
  ) {
    el.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    el.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    el.addEventListener('pointermove', (e) => this.onPointerMove(e));
    el.addEventListener('pointerup', (e) => this.endPan(e));
    el.addEventListener('pointercancel', (e) => this.endPan(e));
    el.addEventListener('pointerleave', () => { this.cursor = null; this.emit(); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // Empêche le défilement automatique du navigateur au clic molette.
    el.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !isTyping(e)) {
        e.preventDefault();
        if (!this.spaceHeld) { this.spaceHeld = true; this.updateCursorStyle(); }
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') { this.spaceHeld = false; this.updateCursorStyle(); }
    });
    window.addEventListener('blur', () => { this.spaceHeld = false; this.updateCursorStyle(); });
  }

  get isPanning(): boolean { return this.pan !== null; }
  get isSpaceHeld(): boolean { return this.spaceHeld; }

  onChange(fn: Listener): void {
    this.listeners.add(fn);
  }

  fit(): void {
    const { width, height } = this.mapSize();
    const r = this.el.getBoundingClientRect();
    const pad = 40;
    const s = Math.min((r.width - pad * 2) / width, (r.height - pad * 2) / height);
    this.scale = clamp(s, MIN_SCALE, MAX_SCALE);
    this.x = (r.width - width * this.scale) / 2;
    this.y = (r.height - height * this.scale) / 2;
    this.apply();
  }

  /** Zoome en gardant fixe le point (sx, sy) de l'écran. */
  zoomAt(factor: number, sx: number, sy: number): void {
    const next = clamp(this.scale * factor, MIN_SCALE, MAX_SCALE);
    const mx = (sx - this.x) / this.scale;
    const my = (sy - this.y) / this.scale;
    this.scale = next;
    this.x = sx - mx * next;
    this.y = sy - my * next;
    this.apply();
  }

  zoomCenter(factor: number): void {
    const r = this.el.getBoundingClientRect();
    this.zoomAt(factor, r.width / 2, r.height / 2);
  }

  setScaleCentered(scale: number): void {
    this.zoomCenter(scale / this.scale);
  }

  /** Centre la vue sur un point de la carte (sans changer le zoom). */
  centerOn(mx: number, my: number): void {
    const r = this.el.getBoundingClientRect();
    this.x = r.width / 2 - mx * this.scale;
    this.y = r.height / 2 - my * this.scale;
    this.apply();
  }

  mapToScreen(mx: number, my: number): { x: number; y: number } {
    return { x: mx * this.scale + this.x, y: my * this.scale + this.y };
  }

  screenToMap(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.x) / this.scale, y: (sy - this.y) / this.scale };
  }

  private apply(): void {
    this.target.position.set(this.x, this.y);
    this.target.scale.set(this.scale);
    this.emit();
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private local(e: MouseEvent): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    if (this.wheelInterceptor?.(e)) return;
    const p = this.local(e);
    // deltaMode 1 = lignes (souris classique sous Firefox) : on convertit en pixels.
    const delta = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
    this.zoomAt(Math.exp(-delta * 0.0015), p.x, p.y);
  }

  private onPointerDown(e: PointerEvent): void {
    const wantsPan = e.button === 1 || (e.button === 0 && this.spaceHeld);
    if (!wantsPan) return;
    e.preventDefault();
    this.el.setPointerCapture(e.pointerId);
    this.pan = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, ox: this.x, oy: this.y };
    this.updateCursorStyle();
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.pan && e.pointerId === this.pan.pointerId) {
      this.x = this.pan.ox + (e.clientX - this.pan.sx);
      this.y = this.pan.oy + (e.clientY - this.pan.sy);
      this.target.position.set(this.x, this.y);
    }
    const p = this.local(e);
    this.cursor = this.screenToMap(p.x, p.y);
    this.emit();
  }

  private endPan(e: PointerEvent): void {
    if (!this.pan || e.pointerId !== this.pan.pointerId) return;
    this.pan = null;
    this.updateCursorStyle();
  }

  /** Curseur souhaité par l'outil actif (hors déplacement de la vue). */
  set cursorStyle(c: string) {
    this.toolCursor = c;
    this.updateCursorStyle();
  }
  private toolCursor = 'default';

  private updateCursorStyle(): void {
    this.el.style.cursor = this.pan ? 'grabbing' : this.spaceHeld ? 'grab' : this.toolCursor;
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  if (t.isContentEditable) return true;
  if (t.tagName === 'TEXTAREA') return true;
  if (t.tagName === 'INPUT') {
    const type = (t as HTMLInputElement).type;
    return type === 'text' || type === 'number' || type === 'search';
  }
  return false;
}
