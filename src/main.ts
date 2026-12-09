import { Application, RendererType } from 'pixi.js';
import { FontRegistry } from './assets/fonts';
import { AssetLibrary } from './assets/library';
import { connectAiBridge } from './ai/bridge';
import { MapApi } from './ai/mapApi';
import { createDocument } from './doc/document';
import { Store } from './doc/store';
import { MapRenderer } from './render/renderer';
import { Viewport } from './render/viewport';
import { EditorState } from './editor';
import { FileManager } from './io/fileManager';
import { ToolManager } from './tools/toolManager';
import { setupAssetPanel } from './ui/assetPanel';
import { setupFileUI } from './ui/fileUI';
import { LabelEditor } from './ui/labelEditor';
import { setupLandPanel } from './ui/landPanel';
import { setupPaintPanel } from './ui/paintPanel';
import { setupTintPanel } from './ui/tintPanel';
import { setupPathPanel } from './ui/pathPanel';
import { setupTextPanel } from './ui/textPanel';
import { setupLayersPanel } from './ui/layersPanel';
import { setupNewMapDialog } from './ui/newMapDialog';
import { setupPanelResizer } from './ui/panelResizer';
import { setupUI } from './ui/ui';
import { setupLangSwitch, startTranslation } from './i18n';

async function main() {
  startTranslation();
  setupPanelResizer();
  const stage = document.getElementById('stage')!;

  const app = new Application();
  await app.init({
    resizeTo: stage,
    background: '#16181d',
    antialias: true,
    autoDensity: true,
    resolution: window.devicePixelRatio || 1,
  });
  stage.appendChild(app.canvas);
  if (app.renderer.type === RendererType.CANVAS) {
    // WebGL indisponible : Pixi se rabat sur un rendu simplifié où les masques (textures, côtes) ne marchent pas.
    setTimeout(() => alert("L'accélération graphique (WebGL) n'est pas disponible dans ce navigateur : la carte s'affichera mal (textures et côtes).\nEssaie Chrome ou Edge à jour, avec l'accélération matérielle activée."), 500);
  }
  // resizeTo ne suit que la fenêtre : on suit aussi la zone (ex. panneau redimensionné).
  new ResizeObserver(() => app.resize()).observe(stage);

  const store = new Store(createDocument());
  const library = new AssetLibrary();
  const renderer = new MapRenderer(store, library);
  app.stage.addChild(renderer.world);
  renderer.trackView(app.renderer);

  const viewport = new Viewport(renderer.world, app.canvas, () => store.doc);
  const editor = new EditorState(store);
  setupUI(store, viewport, stage);
  const files = new FileManager(store, editor, viewport);
  setupNewMapDialog(store, viewport, () => files.detach());
  setupFileUI(files, store, editor, app, renderer, stage);
  setupLangSwitch(async () => { await bridge?.whenIdle(); await files.saveSessionNow(); });
  setupAssetPanel(store, editor, library);
  setupLayersPanel(store, editor, library, viewport);
  setupLandPanel(store, editor);
  const fonts = new FontRegistry();
  setupPathPanel(store, editor);
  setupPaintPanel(editor);
  setupTintPanel(store, editor);
  setupTextPanel(store, editor, fonts, renderer);
  const labelEditor = new LabelEditor(stage, viewport);
  new ToolManager({ store, editor, viewport, renderer, library, labelEditor }, app.canvas);
  void fonts.restore();
  void library.restoreFolder();
  // Pilotage par une IA (Claude via MCP) : actif seulement si le pont local est lancé.
  const ai = new MapApi({ store, editor, library, renderer, app, files, viewport });
  const bridge = connectAiBridge(ai, editor);
  // Nouveaux tampons dans /assets (développement) : on enregistre la session, puis on recharge pour les voir.
  if (import.meta.hot) {
    let timer = 0;
    import.meta.hot.on('map-assets-changed', (data: { file: string }) => {
      editor.notify(`Nouvel asset détecté (${data.file}) : rechargement de la bibliothèque…`);
      clearTimeout(timer);
      timer = window.setTimeout(async () => {
        await bridge.whenIdle();
        await files.saveSessionNow();
        location.reload();
      }, 1500); // plusieurs fichiers copiés d'un coup → un seul rechargement
    });
  }

  const statusMessage = document.getElementById('status-message')!;
  editor.onChange(() => { statusMessage.textContent = editor.message; });
  // Reprend la dernière session (sauvegarde automatique), sinon vue d'ensemble de la nouvelle carte.
  requestAnimationFrame(async () => {
    if (!(await files.restoreAutosave())) viewport.fit();
  });

  // Accès pratique depuis la console du navigateur pour déboguer.
  Object.assign(window, { app, store, viewport, editor, renderer, library, files, ai });
}

main();
