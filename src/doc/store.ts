import type { MapDocument } from './document';

/**
 * Toute modification enregistrée de la carte passe par une commande réversible.
 * C'est ce qui rend l'annulation / le rétablissement fiables.
 */
export interface Command {
  label: string;
  apply(doc: MapDocument): void;
  revert(doc: MapDocument): void;
}

type Listener = (doc: MapDocument) => void;

const MAX_HISTORY = 200;

export class Store {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private listeners = new Set<Listener>();
  /** Augmente à chaque modification enregistrée (pour savoir s'il reste des changements non sauvegardés). */
  revision = 0;

  constructor(public doc: MapDocument) {}

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Remplace tout le document (nouvelle carte, ouverture) et vide l'historique. */
  replace(doc: MapDocument): void {
    this.doc = doc;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.revision++;
    this.emit();
  }

  /** Applique une commande et l'enregistre dans l'historique. */
  execute(cmd: Command): void {
    cmd.apply(this.doc);
    this.undoStack.push(cmd);
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack.length = 0;
    this.revision++;
    this.emit();
  }

  /** Modification temporaire (ex. pendant qu'on glisse un curseur), non enregistrée. */
  preview(mutate: (doc: MapDocument) => void): void {
    mutate(this.doc);
    this.emit();
  }

  undo(): void {
    const cmd = this.undoStack.pop();
    if (!cmd) return;
    cmd.revert(this.doc);
    this.redoStack.push(cmd);
    this.revision++;
    this.emit();
  }

  redo(): void {
    const cmd = this.redoStack.pop();
    if (!cmd) return;
    cmd.apply(this.doc);
    this.undoStack.push(cmd);
    this.revision++;
    this.emit();
  }

  get canUndo(): boolean { return this.undoStack.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }
  get undoLabel(): string | undefined { return this.undoStack.at(-1)?.label; }
  get redoLabel(): string | undefined { return this.redoStack.at(-1)?.label; }

  private emit(): void {
    for (const fn of this.listeners) fn(this.doc);
  }
}

/** Commande générique : remplace une valeur par une autre (avant → après). */
export function setCommand<T>(
  label: string,
  write: (doc: MapDocument, value: T) => void,
  before: T,
  after: T,
): Command {
  return {
    label,
    apply: (doc) => write(doc, after),
    revert: (doc) => write(doc, before),
  };
}

/** Regroupe plusieurs commandes en une seule entrée d'historique. */
export function batchCommand(label: string, commands: Command[]): Command {
  return {
    label,
    apply: (doc) => { for (const c of commands) c.apply(doc); },
    revert: (doc) => { for (const c of [...commands].reverse()) c.revert(doc); },
  };
}
