import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/** Fabrication de l'application de bureau (Tauri) : les tampons ne sont pas intégrés à l'exe. */
const isDesktopBuild = !!process.env.TAURI_ENV_PLATFORM;

/**
 * Ajouter un tampon dans /assets ferait recharger la page d'un coup (perte de l'historique, voire du travail
 * pas encore sauvegardé). À la place, on prévient la page, qui enregistre la session puis se recharge elle-même.
 */
function assetsWatcher(): Plugin {
  return {
    name: 'designer-de-map:assets',
    enforce: 'post',
    hotUpdate({ file, type }) {
      const normalized = file.replace(/\\/g, '/');
      if (!normalized.includes('/assets/')) return;
      // La liste des assets (import.meta.glob) doit être recalculée au prochain chargement.
      for (const mod of this.environment.moduleGraph.getModulesByFile(file) ?? []) this.environment.moduleGraph.invalidateModule(mod);
      const library = [...this.environment.moduleGraph.idToModuleMap.values()].filter((m) => m.id?.replace(/\\/g, '/').endsWith('/src/assets/library.ts'));
      for (const mod of library) this.environment.moduleGraph.invalidateModule(mod);
      this.environment.hot.send({ type: 'custom', event: 'map-assets-changed', data: { file: normalized.split('/assets/').pop(), type } });
      return [];
    },
  };
}

export default defineConfig({
  plugins: [assetsWatcher()],
  clearScreen: false,
  resolve: {
    // Application de bureau : liste d'assets réduite (voir src/assets/builtinAssets.app.ts).
    alias: isDesktopBuild
      ? [{ find: /^\.\/builtinAssets$/, replacement: fileURLToPath(new URL('./src/assets/builtinAssets.app.ts', import.meta.url)) }]
      : [],
  },
});
