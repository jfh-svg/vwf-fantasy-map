import type { Viewport } from '../render/viewport';

/** Champ de saisie flottant, posé sur la carte, pour écrire ou corriger un texte. */
export class LabelEditor {
  private input = document.createElement('input');
  private onCommit: ((text: string) => void) | null = null;

  constructor(stage: HTMLElement, private viewport: Viewport) {
    this.input.className = 'label-editor';
    this.input.type = 'text';
    this.input.hidden = true;
    this.input.placeholder = 'Nom…';
    stage.appendChild(this.input);
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.close(true);
      if (e.key === 'Escape') this.close(false);
    });
    this.input.addEventListener('blur', () => this.close(true));
  }

  get isOpen(): boolean {
    return !this.input.hidden;
  }

  open(at: { x: number; y: number }, initial: string, onCommit: (text: string) => void): void {
    this.close(true);
    this.onCommit = onCommit;
    const s = this.viewport.mapToScreen(at.x, at.y);
    this.input.style.left = `${s.x}px`;
    this.input.style.top = `${s.y}px`;
    this.input.value = initial;
    this.input.hidden = false;
    // Laisse le clic se terminer avant de prendre le focus.
    requestAnimationFrame(() => { this.input.focus(); this.input.select(); });
  }

  private close(commit: boolean): void {
    if (this.input.hidden) return;
    const cb = this.onCommit;
    this.onCommit = null;
    this.input.hidden = true;
    const text = this.input.value.trim();
    if (commit && cb && text) cb(text);
  }
}
