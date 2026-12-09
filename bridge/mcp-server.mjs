#!/usr/bin/env node
/**
 * Pont MCP de VWF Fantasy Map (identifiant technique conservé : designer-de-map).
 *
 * Claude (Claude Code ou Claude Desktop) lance ce programme et lui parle en MCP (stdio).
 * L'éditeur ouvert dans le navigateur s'y connecte en WebSocket (127.0.0.1:5174, local uniquement).
 * Chaque outil MCP est transmis tel quel à l'éditeur, qui l'exécute (src/ai/mapApi.ts) et renvoie le résultat.
 *
 * Important : stdout est réservé au protocole MCP ; les messages de diagnostic vont sur stderr.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { z } from 'zod';

const PORT = Number(process.env.DESIGNER_MAP_BRIDGE_PORT ?? 5174);
const TIMEOUT_MS = 180_000;
const log = (...a) => console.error('[designer-de-map]', ...a);

// ---------- Côté éditeur (WebSocket) ----------
//
// Plusieurs sessions Claude peuvent être configurées en même temps (Claude Code, Claude Desktop…) : chacune lance
// son propre pont, mais un seul peut écouter sur le port. Règle : la session qui utilise un outil prend la main.
// Elle demande au pont en place de céder (POST /takeover), qui ferme alors son port ; l'éditeur se reconnecte au nouveau.

let editor = null; // page de l'éditeur reliée
let listening = false; // ce pont occupe-t-il le port ?
let bridge = null; // { http, wss } quand ce pont occupe le port
let nextId = 1;
const pending = new Map();
let editorWaiters = [];

// Navigateur en local, ou application de bureau (Tauri : http://tauri.localhost sous Windows, tauri://localhost ailleurs).
const localOrigin = (origin) =>
  !origin || /^https?:\/\/(localhost|127\.0\.0\.1|tauri\.localhost)(:\d+)?$/.test(origin) || origin.startsWith('tauri://');

function onEditorConnection(ws) {
  // Une seule page pilotée à la fois : la première connectée garde la main (jamais de bascule silencieuse
  // vers un autre onglet). Les autres sont refusées et réessaieront quand la place sera libre.
  if (editor && editor.readyState === editor.OPEN) {
    ws.close(4001, 'busy');
    log('autre page refusée : un éditeur est déjà relié');
    return;
  }
  editor = ws;
  log('éditeur connecté');
  for (const w of editorWaiters) w();
  editorWaiters = [];
  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(String(data)); } catch { return; }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) p.reject(new Error(msg.error));
    else p.resolve(msg.result);
  });
  ws.on('close', () => {
    if (editor === ws) editor = null;
    log('éditeur déconnecté');
  });
}

/** Cède le port à une autre session : l'éditeur est prévenu (code 4002) et se reconnecte aussitôt au nouveau pont. */
function release() {
  if (!bridge) return;
  log('pont cédé à une autre session Claude');
  for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('Le pont a été repris par une autre session Claude.')); }
  pending.clear();
  if (editor) editor.close(4002, 'handover');
  editor = null;
  const s = bridge;
  bridge = null;
  listening = false;
  s.wss.close();
  s.http.close();
  s.http.closeAllConnections?.();
}

/** Essaie d'écouter sur le port. Résout true si c'est fait, false s'il est déjà pris. */
function listen() {
  return new Promise((resolve) => {
    const httpServer = http.createServer((req, res) => {
      // Passation entre ponts : uniquement en local et jamais depuis une page web (qui enverrait un en-tête Origin).
      if (req.method === 'POST' && req.url === '/takeover' && !req.headers.origin && req.headers['x-designer-map'] === 'bridge') {
        res.writeHead(200).end('ok');
        setTimeout(release, 50);
        return;
      }
      res.writeHead(404).end();
    });
    const wss = new WebSocketServer({ server: httpServer, verifyClient: ({ origin }) => localOrigin(origin) });
    wss.on('connection', onEditorConnection);
    wss.on('error', () => {}); // ws relaie les erreurs du serveur HTTP : elles sont traitées ci-dessous
    httpServer.once('error', (err) => {
      wss.close();
      if (err.code !== 'EADDRINUSE') log(`Erreur du pont : ${err.message}`);
      resolve(false);
    });
    httpServer.listen(PORT, '127.0.0.1', () => {
      bridge = { http: httpServer, wss };
      listening = true;
      log(`en attente de l'éditeur sur ws://127.0.0.1:${PORT}`);
      httpServer.on('error', (err) => log(`Erreur du pont : ${err.message}`));
      resolve(true);
    });
  });
}

/** Prend la main sur le port (en demandant au pont en place de céder si besoin). */
async function acquire() {
  if (listening) return;
  for (let attempt = 0; attempt < 6; attempt++) {
    if (await listen()) return;
    try {
      await fetch(`http://127.0.0.1:${PORT}/takeover`, { method: 'POST', headers: { 'x-designer-map': 'bridge' } });
    } catch { /* l'autre pont vient peut-être de se fermer */ }
    await new Promise((r) => setTimeout(r, 300 + attempt * 200));
  }
  throw new Error(`Le port ${PORT} est occupé par un autre programme que le pont VWF Fantasy Map.`);
}

function waitForEditor(ms) {
  if (editor && editor.readyState === editor.OPEN) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); resolve(true); };
    const t = setTimeout(() => { editorWaiters = editorWaiters.filter((w) => w !== done); resolve(false); }, ms);
    editorWaiters.push(done);
  });
}

async function callEditor(tool, args) {
  if (!listening) {
    await acquire();
    log('pont repris par cette session');
  }
  // Après une passation (ou si l'onglet vient d'être ouvert), on laisse à l'éditeur le temps de se reconnecter.
  if (!(await waitForEditor(12_000))) {
    throw new Error(
      "L'éditeur n'est pas ouvert ou pas connecté. Demande à l'utilisateur de lancer « npm run dev » dans le dossier du projet " +
      "et d'ouvrir http://localhost:5173 (l'indicateur « IA connectée » apparaît alors dans la barre du haut).",
    );
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Pas de réponse de l'éditeur après ${TIMEOUT_MS / 1000} s.`)); }, TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    editor.send(JSON.stringify({ id, tool, args }));
  });
}

// Au démarrage, on prend le port seulement s'il est libre : une session qui démarre ne vole pas la main à une autre.
void listen().then((ok) => { if (!ok) log("un autre pont occupe le port : cette session prendra la main dès qu'elle utilisera un outil"); });

// ---------- Côté Claude (MCP) ----------

const INSTRUCTIONS = `
Tu pilotes « VWF Fantasy Map », un éditeur de cartes de fantasy ouvert dans le navigateur de l'utilisateur.
Tout ce que tu fais apparaît en direct dans sa carte ; chaque appel d'outil = une étape d'historique (l'utilisateur peut faire Ctrl+Z).

Repère : pixels de carte, x vers la droite, y vers le bas, origine en haut à gauche. Les cartes font souvent 8192 × 8192.
Ordres de grandeur pour une carte de 8192 px : continent 3000–6000 px, île 300–1500 px, tampon de montagne 250–450 px,
arbre 150–260 px, ville 200–350 px, texte de royaume ~280 px, ville ~100 px. Adapte proportionnellement aux autres tailles.

Méthode conseillée pour créer une carte à partir d'une histoire :
1. get_map pour l'état actuel (calques, contenu existant, calques verrouillés). Ne détruis pas le travail existant sans accord.
   Si un croquis existe, regarde-le avec view(overlay: true) et suis-le.
2. Lis l'histoire et fais un plan : régions, reliefs, forêts, fleuves (de la source vers la mer), villes, routes, noms.
3. Terre : land avec des polygones (8–25 points pour une ébauche ; smooth et wobble rendent les côtes naturelles). Ajoute les îles,
   creuse golfes, lacs et mers intérieures avec mode "remove". Vérifie avec view.
   Pour une côte précise (forme imposée par l'utilisateur, détails) : polygones de 50–300 points avec smooth false et wobble 0,
   puis retouches au pinceau (land brush, petit rayon, add ou remove) en zoomant avec view region. Aucune limite de points.
   Archipels, îlots et rochers en mer (une carte riche en a beaucoup) : land islets sur une zone de mer, en un seul appel
   (count 15–60 ; minRadius petit pour des rochers). Places-en le long des côtes découpées et entre les îles.
4. Textures : paint par grandes zones. Deux familles : « parchemin » (teintes pâles) et « peint » (couleurs vives assorties
   aux tampons Anima peints). Avec des tampons Anima, utilise la famille « peint » et couvre bien toute la terre et la mer.
5. Reliefs et forêts : scatter_stamps (line pour une chaîne de montagnes, polygon pour une forêt). Regarde les assets
   avec view_assets avant de choisir ; les assets du dossier de l'utilisateur (source "folder") sont les siens : préfère-les quand ils conviennent.
   Falaises et plateaux (catégories « Falaises… ») : seuls, ils ressemblent à des murs. Couvre toujours le dessus d'un plateau
   (forêt dense avec scatter_stamps, ou au minimum quelques arbres et rochers) pour qu'on lise un relief.
   Forêts denses et variées : plusieurs scatter_stamps qui se recouvrent en partie, chacun avec 3–6 assets mêlés (bosquets,
   forêts denses, lisières), spacing 0.3–0.4 × size pour que les cimes se touchent ; varie les essences par région
   (forêt sombre au cœur, bosquets clairs en lisière) et laisse des clairières. Couvre de grandes surfaces.
6. Fleuves et routes : add_paths (preset river / road / trail / border). Les fleuves partent de la source (fin) vers l'embouchure (large).
   Rivières naturelles : meander 0.5–0.8 (elles serpentent d'elles-mêmes entre tes points) ; donne aussi des affluents
   (petits river qui rejoignent le fleuve) et des deltas (plusieurs bras à l'embouchure).
   Falaises, plateaux, côtes escarpées, canyons : add_paths preset cliff. Le tracé suit le BORD DU HAUT du plateau ; une bande
   de terre translucide s'y accole vers le bas de la carte (flip: true pour l'autre côté ; tracé fermé = vers l'extérieur).
   width = largeur de la bande, 100–250 sur 8192 px. Garnis le dessus (forêt, arbres).
   Failles, crevasses, terre fendue : add_paths preset fissure (trait irrégulier et ramifié, 4–10 points suffisent ; width 15–40 sur 8192 px).
   Brume (vallées, marais, côtes, sommets) : add_paths preset mist, à poser en dernier sur un calque au-dessus des tampons.
   Nuages (ciel au-dessus de la carte) : add_paths preset cloud, sur le même calque du dessus ; quelques bancs
   épars (bords de carte, au-dessus des mers, accrochés aux sommets), pas une couverture uniforme. Mer lumineuse : land_style preset navy.
7. Villes et lieux : place_stamps. 8. Noms : add_labels avec les presets (royaume, region, ville, village, mer, montagne, foret, lieu).
Après chaque étape, appelle view (vue d'ensemble, ou region pour zoomer) pour vérifier le rendu et corriger.
Les calques verrouillés appartiennent à l'utilisateur : n'y touche pas. N'enregistre pas le fichier : l'utilisateur le fera.
`.trim();

const server = new McpServer({ name: 'designer-de-map', version: '0.1.0' }, { instructions: INSTRUCTIONS });

// Tableau de 2 nombres plutôt qu'un tuple : certains clients (Claude Desktop) refusent les schémas « items » en tableau.
const point = z.array(z.number()).length(2).describe('[x, y] en pixels de carte');
const points = z.array(point);
const layer = z.string().optional().describe('Nom ou id du calque (par défaut : le calque adapté)');
const circle = z.object({ x: z.number(), y: z.number(), radius: z.number() });

function register(name, description, shape) {
  server.registerTool(name, { description, inputSchema: shape }, async (args) => {
    try {
      const result = await callEditor(name, args ?? {});
      const content = [{ type: 'text', text: result.text }];
      if (result.image) content.push({ type: 'image', data: result.image, mimeType: 'image/jpeg' });
      return { content };
    } catch (err) {
      return { content: [{ type: 'text', text: err.message }], isError: true };
    }
  });
}

register('get_map', "État de la carte : taille, calques (type, verrouillage, contenu), textes, tracés. stamps:true liste aussi chaque tampon (avec id).", {
  stamps: z.boolean().optional(),
});

register('view', "Image de la carte telle qu'elle sera exportée, avec une grille de coordonnées rouge (désactivable). region pour zoomer sur une zone ; overlay:true montre le croquis de l'utilisateur.", {
  region: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).optional(),
  size: z.number().optional().describe("Plus grand côté de l'image (256–1568, défaut 1024)"),
  overlay: z.boolean().optional(),
  grid: z.boolean().optional(),
});

register('list_assets', "Catégories de tampons (intégrés et dossier de l'utilisateur) ; avec category/search/source, la liste des assets et leur clé.", {
  category: z.string().optional(),
  search: z.string().optional(),
  source: z.enum(['builtin', 'folder']).optional(),
});

register('view_assets', "Planche d'aperçus numérotés des tampons (48 par page) pour voir à quoi ils ressemblent.", {
  category: z.string().optional(),
  search: z.string().optional(),
  source: z.enum(['builtin', 'folder']).optional(),
  keys: z.array(z.string()).optional(),
  page: z.number().optional(),
});

register('new_map', "Crée une nouvelle carte vide (calques par défaut). Si la carte actuelle a du contenu, l'utilisateur doit confirmer.", {
  width: z.number().optional(),
  height: z.number().optional(),
});

register('add_layer', 'Ajoute un calque.', {
  kind: z.enum(['land', 'stamps', 'paths', 'text', 'tint']).describe('tint = calque Lumière & ombre (pinceau tint)'),
  name: z.string().optional(),
  above: z.string().optional().describe('Placer au-dessus de ce calque'),
  below: z.string().optional().describe('Placer en dessous de ce calque'),
});

register('clear_layer', "Vide un calque (éléments, textes, tracés, et terre pour un calque Terre & mer).", {
  layer: z.string(),
});

register('undo', 'Annule les dernières actions (les tiennes comme celles de l\'utilisateur : vérifie avec get_map).', {
  steps: z.number().optional(),
});

register('land', "Ajoute de la terre (mode add) ou creuse la mer (mode remove). Forme : islets (archipel : semis de petites îles et rochers dans une zone de mer, en un seul appel), polygon (contour, autant de points que nécessaire : 8–25 pour une ébauche, 50–300 pour suivre une côte précise), circle, ou brush (bande le long de points, ex. isthme ou détroit). smooth (défaut true) arrondit le polygone ; wobble 0–1 (défaut 0.35) le rend irrégulier et naturel ; seed pour reproduire. Pour un contrôle précis : smooth false + wobble 0, la forme suit exactement les points donnés. Retouche fine d'une côte (cap, anse, crique, estuaire, lisser un bord) : brush avec un petit rayon (10–80 px sur 8192) le long du bord, en add pour gagner sur la mer et en remove pour grignoter la terre, wobble 0–0.15 ; vérifie avec view (region) zoomé sur la zone. Le découpage visuel des côtes vient en plus de land_style.roughness.", {
  mode: z.enum(['add', 'remove']).optional(),
  polygon: points.optional(),
  circle: circle.optional(),
  brush: z.object({ points, radius: z.number() }).optional(),
  islets: z.object({
    polygon: points.optional(),
    circle: circle.optional(),
    count: z.number().optional().describe("Nombre d'îlots (défaut 25)"),
    minRadius: z.number().optional().describe('Rayon des plus petits (rochers), défaut 18 px sur 8192'),
    maxRadius: z.number().optional().describe('Rayon des plus grands, défaut 140 px sur 8192'),
  }).optional().describe('Archipel : petites îles et rochers semés en mer dans la zone, sans toucher la terre ni se chevaucher'),
  smooth: z.boolean().optional(),
  wobble: z.number().optional(),
  seed: z.number().optional(),
  layer,
});

register('land_style', "Style de la terre et de la mer (seules les valeurs données changent). preset applique d'abord une ambiance de mer complète (couleur, opacité, halo, nuages), que les autres valeurs ajustent : parchment (pâle, défaut), navy (bleu marine saturé, halo turquoise, nuages éclairés : rendu lumineux et peint), lagoon (mers chaudes), northern (mer froide), night (nuit). Halo côtier doux : shallow (intensité) + shallowColor + shallowWidth ; volume de l'eau : seaClouds.", {
  preset: z.enum(['parchment', 'navy', 'lagoon', 'northern', 'night']).optional(),
  seaColor: z.string().optional(),
  seaOpacity: z.number().optional(),
  coastColor: z.string().optional(),
  coastWidth: z.number().optional(),
  roughness: z.number().optional().describe('0 = côtes lisses, 1 = très découpées'),
  waveCount: z.number().optional(),
  waveSpacing: z.number().optional(),
  innerShade: z.number().optional(),
  shallow: z.number().optional().describe('Halo clair le long des côtes, côté mer (0–1)'),
  shallowColor: z.string().optional().describe('Couleur du halo côtier (#rrggbb ; turquoise #7fd6d2 pour un rendu lumineux)'),
  shallowWidth: z.number().optional().describe('Largeur du halo en px (≈ 60 discret, 200–350 large et doux, sur 8192 px)'),
  seaClouds: z.number().optional().describe('Nuages et reflets éclairés sur la mer, creux plus sombres (0–1 ; 0.4–0.6 conseillé sur mer sombre)'),
  grain: z.number().optional().describe("Grain fin sur la terre et la mer, casse l'effet lisse (0–1, défaut 0.5)"),
  grid: z.number().optional().describe('Quadrillage discret sur la mer (0–1, opacité ; 0 = aucun)'),
  rhumb: z.number().optional().describe('Lignes de navigation rayonnantes sur la mer, façon portulan (0–1 ; 0 = aucune)'),
  layer,
});

register('paint', "Peint une texture. Style parchemin (pâle) — terre : grass (prairie), woods (sous-bois), sand (sable), rock (roche), snow (neige), marsh (marais) ; mer : deep (eaux profondes), lagoon (lagon). Style peint (couleurs vives des tampons Anima) — terre : meadow (herbe vive), forestfloor (sous-bois vert), moss (lande moussue), autumn (herbes d'automne), dunes (sable doré), palesand (sable clair), redsand (sable rouge), arid (terre aride), snowvivid (neige éclatante), ash (roche volcanique), darkwood (sol de forêt sombre) ; mer : tropical (eaux turquoise), abyss (mer sombre). Style peint, teintes naturelles marbrées — terre : gravel (gravier), olivegrass (prairie olive), patchygrass (prairie pelée), lime (herbe tendre), steppe (steppe sombre), savanna (savane), humus (terre noire), dirt (terre battue), loam (terre sableuse), rubble (rocaille), khaki (sable kaki), clay (argile ocre), orangesand (sable orangé), slate (ardoise), lichen (lichen), blackrock (roche noire marbrée), jade (herbe de jade) ; mer : coldsea (mer froide), greysea (eaux grises), packice (banquise), glacier (glace bleue). Une texture recouvre les autres du même domaine. Par traits (strokes) ou en remplissant un polygone ; erase pour effacer. Le remplissage d'un polygone a un bord fondu et irrégulier (feather, défaut = 2 × radius) : la texture s'estompe vers le bord, ce qui donne des transitions naturelles entre régions. Pour une région, fais déborder un peu le polygone sur ses voisines ; pour couvrir jusqu'à la côte, fais-le dépasser dans la mer (la texture de terre s'arrête d'elle-même à la côte) ou mets feather 0. Transitions dessinées (lisière, piémont, rive de marais) : par-dessus, quelques strokes de la texture voisine avec strength 0.25–0.45, hardness 0 et un grand rayon, pour mêler les deux sans frontière nette.", {
  texture: z.enum(['grass', 'woods', 'sand', 'rock', 'snow', 'marsh', 'deep', 'lagoon',
    'meadow', 'forestfloor', 'moss', 'autumn', 'dunes', 'palesand', 'redsand', 'arid', 'snowvivid', 'ash', 'darkwood', 'tropical', 'abyss',
    'gravel', 'olivegrass', 'patchygrass', 'lime', 'steppe', 'savanna', 'humus', 'dirt', 'loam', 'rubble', 'khaki',
    'clay', 'orangesand', 'slate', 'lichen', 'blackrock', 'jade', 'coldsea', 'greysea', 'packice', 'glacier']),
  strokes: z.array(points).optional(),
  polygon: points.optional(),
  feather: z.number().optional().describe('Remplissage de polygon : largeur du bord fondu en px (défaut = 2 × radius ; 0 = bord net)'),
  radius: z.number().optional().describe('Rayon du pinceau en px de carte (défaut 400 pour 8192)'),
  hardness: z.number().optional().describe('0 = bords très doux, 1 = nets (défaut 0.35)'),
  strength: z.number().optional().describe('Opacité de chaque touche (défaut 0.8)'),
  erase: z.boolean().optional(),
  layer,
});

register('tint', "Pinceau Lumière & ombre sur un calque tint (créé avec add_layer kind tint ; juste au-dessus de la terre = relief du terrain, au-dessus des tampons = ambiance qui touche aussi villes et forêts). mode shadow : ombre teintée bleu nuit (produit), pour l'ombre des reliefs toujours du même côté (ex. soleil au nord-ouest : ombre au sud-est des montagnes), forêts denses, abysses, bords de carte. mode light : lumière crème (versants au soleil, sanctuaires). mode glow : lueur additive de couleur libre (lave #ff6a1a, cristaux #5fd8ff, magie #a66bff). Bords très doux ; garde une faible intensité (0.15–0.35) et superpose plusieurs passes.", {
  mode: z.enum(['shadow', 'light', 'glow']),
  strokes: z.array(points).optional(),
  polygon: points.optional(),
  color: z.string().optional().describe('#rrggbb ; défaut selon le mode'),
  radius: z.number().optional().describe('Rayon en px de carte (défaut 600 pour 8192)'),
  hardness: z.number().optional().describe('0 = très doux (défaut), 1 = net'),
  strength: z.number().optional().describe('Opacité visée (défaut 0.25)'),
  erase: z.boolean().optional().describe('Efface ombre, lumière et lueurs'),
  layer,
});

register('place_stamps', "Pose des tampons à des positions précises (villes, tours, ruines…). asset = clé (voir list_assets) ou nom exact.", {
  asset: z.string().optional().describe('Asset par défaut pour tous les items'),
  size: z.number().optional().describe('Taille par défaut (plus grand côté, px de carte)'),
  items: z.array(z.object({
    asset: z.string().optional(),
    x: z.number(),
    y: z.number(),
    size: z.number().optional(),
    rotation: z.number().optional(),
    flipX: z.boolean().optional(),
  })),
  layer,
});

register('scatter_stamps', "Disperse des tampons de façon naturelle dans une zone : polygon (forêt), circle, ou line { points, width } (chaîne de montagnes). Tirés au hasard parmi assets, espacés d'au moins spacing, uniquement sur terrain (land par défaut). Les tampons sont empilés du haut vers le bas de la carte (les plus bas devant). Chaîne continue : line avec spacing petit (0.3–0.4 × size) pour que les montagnes se chevauchent, sizeJitter 0.35–0.5, plusieurs assets mêlés ; line s'effile aux deux bouts (taper, défaut true).", {
  assets: z.array(z.string()),
  polygon: points.optional(),
  circle: circle.optional(),
  line: z.object({
    points,
    width: z.number().optional(),
    taper: z.boolean().optional().describe('Tampons plus petits aux deux bouts de la ligne (défaut true)'),
    taperMin: z.number().optional().describe('Taille relative aux bouts, 0.1–1 (défaut 0.5)'),
  }).optional(),
  count: z.number().optional().describe('Nombre voulu (défaut : remplir la zone)'),
  size: z.number().optional(),
  sizeJitter: z.number().optional().describe('Variation de taille 0–0.9 (défaut 0.25)'),
  spacing: z.number().optional().describe('Distance minimale entre centres (défaut 0.55 × size)'),
  terrain: z.enum(['land', 'sea', 'any']).optional(),
  flip: z.boolean().optional().describe('Retourner au hasard (défaut true)'),
  rotationJitter: z.number().optional().describe('Rotation aléatoire max en degrés (défaut 0)'),
  avoidExisting: z.boolean().optional().describe('Éviter les tampons déjà présents sur le calque (défaut true)'),
  seed: z.number().optional(),
  layer,
});

register('add_paths', "Ajoute des tracés. preset : river (fleuve, s'élargit du premier au dernier point : de la source vers l'embouchure), road, trail, border, cliff (falaise : le tracé est le bord haut du plateau, bande de terre accolée vers le bas, flip pour l'autre côté, width = largeur), fissure (faille : gouffre sombre irrégulier, large au milieu, pointu aux bouts, ramifications si branches ≠ false), mist (brume : ligne ouverte = banc de brume le long du tracé, width = largeur du banc 150–400 ; closed: true = nappe qui remplit la zone, width = taille des volutes), cloud (nuages : cumulus éclairés avec ventre ombré et ombre portée, qui chevauchent terre et mer ; ligne = traînée, closed = banc ; width = taille d'un amas 250–600 sur 8192 ; densité et taille varient d'eux-mêmes, à poser sur un calque au-dessus des tampons, en bordure de carte ou au-dessus des mers). Tracés lissés automatiquement. Les fleuves (river) creusent la terre : on voit la mer dessous, berges ombrées (carve: false pour un fleuve simplement peint).", {
  paths: z.array(z.object({
    points,
    preset: z.enum(['river', 'road', 'trail', 'border', 'fissure', 'cliff', 'mist', 'cloud']).optional(),
    closed: z.boolean().optional(),
    color: z.string().optional(),
    width: z.number().optional(),
    dash: z.array(z.number()).optional().describe("Tirets en multiples de l'épaisseur, [] = continu"),
    taper: z.boolean().optional(),
    smooth: z.boolean().optional(),
    opacity: z.number().optional(),
    branches: z.boolean().optional().describe('Faille : ramifications (défaut true)'),
    flip: z.boolean().optional().describe("Falaise : bande de l'autre côté du tracé"),
    carve: z.boolean().optional().describe('Fleuve : creuse la terre (défaut true pour river)'),
    meander: z.number().optional().describe('Méandres 0–1 (river) : fait serpenter le fleuve entre tes points, bouts fixes. 0.5–0.8 = rivière de plaine sinueuse ; 0 = suit tes points'),
    seed: z.number().optional(),
    layer,
  })),
  layer,
});

register('add_labels', "Ajoute des textes centrés sur (x, y). preset : royaume, region, ville, village, mer, montagne, foret, lieu. curve en degrés (arc, positif = bombé vers le haut), rotation en degrés. path : le texte suit cette ligne (3–8 points le long d'un fleuve, d'une chaîne de montagnes, d'une mer), centré sur sa mi-longueur ; x et y sont alors ignorés. Polices : IM Fell English, IM Fell English SC, Cinzel, MedievalSharp, Uncial Antiqua.", {
  labels: z.array(z.object({
    text: z.string(),
    x: z.number().optional(),
    y: z.number().optional(),
    preset: z.enum(['royaume', 'region', 'ville', 'village', 'mer', 'montagne', 'foret', 'lieu']).optional(),
    path: points.optional().describe('Ligne que suit le texte (de gauche à droite)'),
    rotation: z.number().optional(),
    curve: z.number().optional(),
    size: z.number().optional(),
    font: z.string().optional(),
    color: z.string().optional(),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    uppercase: z.boolean().optional(),
    letterSpacing: z.number().optional(),
    haloWidth: z.number().optional(),
    haloColor: z.string().optional(),
    opacity: z.number().optional(),
    branches: z.boolean().optional().describe('Faille : ramifications (défaut true)'),
    flip: z.boolean().optional().describe("Falaise : bande de l'autre côté du tracé"),
    layer,
  })),
  layer,
});

register('remove_items', 'Supprime des tampons, textes ou tracés par id (ids visibles dans get_map).', {
  ids: z.array(z.string()),
});

register('move_items', "Déplace des tampons, textes ou tracés vers un autre calque, sans les modifier (forme, style et points intacts). Par ids, ou par filtre : from (calque d'origine), kind, pathType. Ex. toutes les brumes au-dessus des tampons : { to: 'Brume', pathType: 'mist' }. Types de tracé (visibles dans get_map) : mist (brume), cloud (nuages), cliff (falaise), fissure (faille), river (rivière, s'affine), dashed (route, sentier, frontière), line (trait continu).", {
  to: z.string().describe('Calque de destination (nom ou id)'),
  ids: z.array(z.string()).optional(),
  from: z.string().optional().describe("Seulement depuis ce calque"),
  kind: z.enum(['stamps', 'labels', 'paths']).optional(),
  pathType: z.union([z.enum(['mist', 'cloud', 'cliff', 'fissure', 'river', 'dashed', 'line']), z.array(z.enum(['mist', 'cloud', 'cliff', 'fissure', 'river', 'dashed', 'line']))]).optional(),
});

await server.connect(new StdioServerTransport());
log('serveur MCP prêt');
