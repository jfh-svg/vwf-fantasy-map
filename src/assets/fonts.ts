import { loadFontsData, saveFontData } from './handleStore';

/** Polices fournies avec l'application (dossier assets/fonts, licence OFL). */
export const BUILTIN_FONTS = ['IM Fell English', 'IM Fell English SC', 'Cinzel', 'MedievalSharp', 'Uncial Antiqua'];
/** Polices courantes de Windows (utilisées si présentes). */
export const SYSTEM_FONTS = ['Georgia', 'Palatino Linotype', 'Book Antiqua', 'Garamond', 'Times New Roman', 'Segoe UI'];

type Listener = () => void;

export class FontRegistry {
  user: string[] = [];
  private listeners = new Set<Listener>();

  onChange(fn: Listener): void { this.listeners.add(fn); }

  /** Recharge les polices importées lors des sessions précédentes. */
  async restore(): Promise<void> {
    for (const { name, data } of await loadFontsData()) await this.register(name, data);
    this.emit();
  }

  /** Importe un fichier .ttf / .otf / .woff / .woff2 ; retourne le nom de la police. */
  async addFile(file: File): Promise<string> {
    const name = file.name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[-_]+/g, ' ').trim();
    const data = await file.arrayBuffer();
    await this.register(name, data);
    await saveFontData(name, data);
    this.emit();
    return name;
  }

  private async register(name: string, data: ArrayBuffer): Promise<void> {
    try {
      const face = new FontFace(name, data);
      await face.load();
      document.fonts.add(face);
      if (!this.user.includes(name)) this.user.push(name);
    } catch (err) {
      console.warn(`Police illisible : ${name}`, err);
    }
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
