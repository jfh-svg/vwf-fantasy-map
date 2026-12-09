import type { EditorState } from '../editor';
import { ApiError, type MapApi } from './mapApi';

/**
 * Adresse du petit serveur local qui relie Claude (MCP) à l'éditeur (voir bridge/mcp-server.mjs).
 * ?bridge=5175 dans l'adresse de la page permet d'utiliser un autre port (tests).
 */
const BRIDGE_PORT = Number(new URLSearchParams(location.search).get('bridge')) || 5174;
const BRIDGE_URL = `ws://127.0.0.1:${BRIDGE_PORT}`;

interface Request { id: number; tool: string; args?: Record<string, unknown> }

/**
 * Se connecte au pont MCP s'il tourne, et s'y reconnecte tout seul.
 * Les commandes reçues sont exécutées une par une, dans l'ordre.
 */
export function connectAiBridge(api: MapApi, editor: EditorState): { whenIdle: () => Promise<void> } {
  const status = document.getElementById('ai-status')!;
  let delay = 2000;
  let queue = Promise.resolve();

  const connect = () => {
    const ws = new WebSocket(BRIDGE_URL);
    ws.onopen = () => {
      delay = 2000;
      status.hidden = false;
      status.classList.remove('other');
      status.textContent = '● IA connectée';
      editor.notify('IA connectée : elle peut maintenant modifier la carte (Ctrl+Z annule ses actions).');
    };
    ws.onmessage = (ev) => {
      let req: Request;
      try { req = JSON.parse(String(ev.data)); } catch { return; }
      queue = queue.then(async () => {
        status.classList.add('busy');
        status.textContent = '● IA au travail…';
        try {
          const result = await api.call(req.tool, req.args ?? {});
          ws.send(JSON.stringify({ id: req.id, result }));
        } catch (err) {
          if (!(err instanceof ApiError)) console.error(`IA : échec de ${req.tool}`, err);
          ws.send(JSON.stringify({ id: req.id, error: err instanceof Error ? err.message : String(err) }));
        } finally {
          status.classList.remove('busy');
          status.textContent = '● IA connectée';
        }
      });
    };
    ws.onclose = (ev) => {
      if (ev.code === 4002) {
        // Une autre session Claude reprend la main : son pont s'ouvre dans un instant, on s'y reconnecte aussitôt.
        delay = 2000;
        setTimeout(connect, 300);
        return;
      }
      if (ev.code === 4001) {
        // Le pont pilote déjà un autre onglet de l'éditeur.
        status.hidden = false;
        status.classList.add('other');
        status.textContent = '○ IA reliée à un autre onglet';
        setTimeout(connect, 10000);
        return;
      }
      status.classList.remove('other');
      status.textContent = '● IA connectée';
      if (!status.hidden) editor.notify('IA déconnectée.');
      status.hidden = true;
      setTimeout(connect, delay);
      delay = Math.min(5000, delay * 1.5); // le pont n'est pas lancé : on réessaie de moins en moins souvent
    };
  };
  connect();
  // Attend que la commande en cours soit finie (et celles déjà reçues).
  return { whenIdle: () => queue };
}
