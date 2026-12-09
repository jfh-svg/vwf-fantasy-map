/**
 * Traduction de l'interface (français → anglais).
 *
 * Le code et index.html restent écrits en français. En anglais, un observateur traduit à la volée tout texte
 * et toute bulle d'aide (title, placeholder) qui apparaît dans la page, d'après le dictionnaire ci-dessous ;
 * les messages construits avec des valeurs (« Calque actif : « Forêts » ») passent par des modèles.
 * Le contenu de l'utilisateur (noms de calques, textes de la carte) est exclu avec l'attribut data-no-i18n.
 */

export type Lang = 'fr' | 'en';
const STORAGE_KEY = 'designer-map-lang';

export const lang: Lang = (() => {
  try {
    // ?lang=en dans l'adresse force la langue (pratique pour tester), sinon le dernier choix.
    const v = new URLSearchParams(location.search).get('lang') ?? localStorage.getItem(STORAGE_KEY);
    if (v === 'fr' || v === 'en') return v;
  } catch { /* stockage indisponible */ }
  return 'fr';
})();

export function setLang(next: Lang): void {
  try { localStorage.setItem(STORAGE_KEY, next); } catch { /* stockage indisponible */ }
}

// ---------- Dictionnaire : texte exact ----------

const EN: Record<string, string> = {
  // Barre du haut
  'Nouvelle carte': 'New map',
  'Nouvelle…': 'New…',
  'Ouvrir une carte (Ctrl+O)': 'Open a map (Ctrl+O)',
  'Ouvrir…': 'Open…',
  'Enregistrer (Ctrl+S)': 'Save (Ctrl+S)',
  'Enregistrer': 'Save',
  'Enregistrer sous (Ctrl+Maj+S)': 'Save as (Ctrl+Shift+S)',
  'Enregistrer sous…': 'Save as…',
  'Exporter une image PNG / JPEG (Ctrl+E)': 'Export a PNG / JPEG image (Ctrl+E)',
  "Exporter l'image…": 'Export image…',
  "Une IA (Claude) est reliée à l'éditeur et peut modifier la carte. Ctrl+Z annule ses actions.":
    'An AI (Claude) is connected to the editor and can modify the map. Ctrl+Z undoes its actions.',
  '● IA connectée': '● AI connected',
  '● IA au travail…': '● AI working…',
  '○ IA reliée à un autre onglet': '○ AI linked to another tab',
  'IA connectée : elle peut maintenant modifier la carte (Ctrl+Z annule ses actions).':
    'AI connected: it can now modify the map (Ctrl+Z undoes its actions).',
  'IA déconnectée.': 'AI disconnected.',
  'Annuler (Ctrl+Z)': 'Undo (Ctrl+Z)',
  'Rétablir (Ctrl+Y)': 'Redo (Ctrl+Y)',
  'Dézoomer (-)': 'Zoom out (-)',
  'Taille réelle (1)': 'Actual size (1)',
  'Zoomer (+)': 'Zoom in (+)',
  "Ajuster à l'écran (0)": 'Fit to screen (0)',
  'Ajuster': 'Fit',
  'Sans titre': 'Untitled',
  'Modifications non enregistrées dans le fichier': 'Unsaved changes in the file',
  'Enregistré': 'Saved',
  'Français': 'French',
  'Anglais': 'English',

  // Outils
  'Outils': 'Tools',
  'Sélectionner et déplacer (V)': 'Select and move (V)',
  'Poser des éléments (B)': 'Place elements (B)',
  'Effacer des tampons, tracés et textes (E)': 'Erase stamps, paths and texts (E)',
  'Dessiner la terre et la mer (T)': 'Draw land and sea (T)',
  'Rivières, routes, frontières (P)': 'Rivers, roads, borders (P)',
  'Noms et textes (A)': 'Names and texts (A)',
  'Peindre des textures (X)': 'Paint textures (X)',
  'Ombres, lumières et lueurs (L)': 'Shadows, lights and glows (L)',
  'Sélection': 'Select',
  'Tampon': 'Stamp',
  'Gomme': 'Eraser',
  'Terre': 'Land',
  'Tracé': 'Path',
  'Texte': 'Text',
  'Textures': 'Textures',
  'Lumière': 'Light',
  'Mer': 'Sea',
  'Peindre': 'Paint',
  'Effacer': 'Erase',
  'Taille du pinceau': 'Brush size',
  'Dureté du bord': 'Edge hardness',
  'Intensité': 'Strength',
  "Les textures de terre restent sur la terre, celles de mer dans la mer : peins large sans te soucier des côtes. Une texture recouvre les autres là où elle est peinte. Alt : effacer le temps d'un tracé · Maj+molette ou [ ] : taille.":
    'Land textures stay on land, sea textures in the sea: paint broadly without minding the coasts. A texture covers the others where it is painted. Alt: erase for one stroke · Shift+wheel or [ ]: size.',

  // Lumière & ombre
  'Ombre': 'Shadow',
  'Lueur': 'Glow',
  'Couleur': 'Color',
  'Défaut': 'Default',
  'Assombrit (produit) : relief, forêts denses, abysses': 'Darkens (multiply): relief, dense forests, abysses',
  'Éclaircit (superposition claire) : versants au soleil, sanctuaires': 'Lightens (screen): sunlit slopes, sanctuaries',
  'Lueur additive : lave, cristaux, magie': 'Additive glow: lava, crystals, magic',
  'Revenir à la teinte par défaut de ce mode': "Back to this mode's default tint",
  'Profondeur du calque': 'Layer depth',
  'Sous les tampons': 'Under stamps',
  'Au-dessus': 'Above',
  "Juste au-dessus de la terre : n'assombrit ou n'éclaire que le terrain": 'Just above the land: only darkens or lights the terrain',
  'Sous les textes : éclaire aussi les villes et les forêts': 'Under the texts: also lights cities and forests',
  "Calque à part : l'opacité du calque règle l'effet d'ensemble, l'œil le masque. Bâtis l'effet en plusieurs passes, toujours du même côté des reliefs pour une lumière directionnelle. L'effacement agit sur l'ombre, la lumière et les lueurs. Alt : effacer le temps d'un tracé · Maj+molette ou [ ] : taille.":
    'Separate layer: the layer opacity sets the overall effect, the eye hides it. Build the effect in several passes, always on the same side of the relief for a directional light. Erasing removes shadow, light and glows. Alt: erase for one stroke · Shift+wheel or [ ]: size.',
  'Lave': 'Lava',
  'Feu doré': 'Golden fire',
  'Cristal': 'Crystal',
  'Arcane': 'Arcane',
  'Spectral': 'Spectral',
  'Sang': 'Blood',
  'Clair de lune': 'Moonlight',
  'Effacer lumière & ombre': 'Erase light & shadow',

  // Tracés
  'Motif': 'Pattern',
  'Continu': 'Solid',
  'Tirets': 'Dashes',
  'Pointillés': 'Dots',
  'Tiret-point': 'Dash-dot',
  'Épaisseur': 'Width',
  'Opacité': 'Opacity',
  'Lisser': 'Smooth',
  "S'affine (rivière)": 'Tapers (river)',
  'Creuse la terre': 'Carves the land',
  'La rivière creuse la terre : on voit la mer dessous, avec des berges ombrées.': 'The river carves the land: the sea shows underneath, with shaded banks.',
  'Faille': 'Fissure',
  'Ramifications': 'Branches',
  'Falaise': 'Cliff',
  'Autre côté': 'Other side',
  'Brume': 'Mist',
  'Nuages': 'Clouds',
  'Rivière': 'River',
  'Route': 'Road',
  'Sentier': 'Trail',
  'Frontière': 'Border',
  'Contour': 'Outline',
  'Clic : ajouter un point · glisser : main levée · double-clic ou Entrée : terminer · clic sur le 1er point : fermer · Retour arrière : retirer · Échap : annuler. Avec la Sélection : glisser les points, double-clic pour en ajouter, Alt+clic pour en retirer.':
    'Click: add a point · drag: freehand · double-click or Enter: finish · click on the 1st point: close · Backspace: remove · Esc: cancel. With Select: drag points, double-click to add one, Alt+click to remove one.',
  'Couleur du tracé': 'Path color',
  'Épaisseur du tracé': 'Path width',
  'Opacité du tracé': 'Path opacity',
  'Motif du tracé': 'Path pattern',
  'Lissage': 'Smoothing',
  'Affinement': 'Tapering',
  'Côté de la falaise': 'Cliff side',
  'Rivière creusée': 'Carved river',
  'Ajouter un tracé': 'Add a path',

  // Texte
  'Texte droit': 'Straight text',
  'Le texte ne suit plus sa ligne': 'The text no longer follows its line',
  'Hiérarchie des noms : même style pour tous les textes d\'un même rang.': 'Name hierarchy: same style for all texts of the same rank.',
  'Police': 'Font',
  'Ajouter une police (.ttf, .otf)…': 'Add a font (.ttf, .otf)…',
  'Taille': 'Size',
  'Épaisseur du contour': 'Outline width',
  'Espacement': 'Spacing',
  'Courbure': 'Curve',
  'Gras': 'Bold',
  'Italique': 'Italic',
  'Majuscules': 'Capitals',
  'Clic : nouveau texte · glisser : texte qui suit la ligne dessinée · clic sur un texte : le modifier (ou double-clic avec la Sélection) · R ou Alt+molette : pivoter · [ ] : taille.':
    'Click: new text · drag: text following the drawn line · click on a text: edit it (or double-click with Select) · R or Alt+wheel: rotate · [ ]: size.',
  'Taille du texte': 'Text size',
  'Couleur du texte': 'Text color',
  'Couleur du contour': 'Outline color',
  'Contour du texte': 'Text outline',
  'Espacement des lettres': 'Letter spacing',
  'Courbure du texte': 'Text curve',
  'Opacité du texte': 'Text opacity',
  'Modifier le texte': 'Edit text',
  'Ajouter un texte': 'Add a text',
  'Ajouter un texte sur tracé': 'Add a text along a path',
  'Fournies': 'Included',
  'Mes polices': 'My fonts',
  'Système': 'System',
  'Nom…': 'Name…',
  'Royaume': 'Kingdom',
  'Région': 'Region',
  'Ville': 'City',
  'Village': 'Village',
  'Montagnes': 'Mountains',
  'Forêt': 'Forest',
  'Lieu': 'Place',

  // Sélection
  'Glisser dans le vide (ou Ctrl+glisser) : sélection rectangulaire · Ctrl/Maj+clic : ajouter/retirer · Ctrl+A : tout le calque actif · Suppr : effacer · Ctrl+D : dupliquer':
    'Drag on empty space (or Ctrl+drag): box selection · Ctrl/Shift+click: add/remove · Ctrl+A: whole active layer · Del: delete · Ctrl+D: duplicate',

  // Terre & mer
  'Peindre de la terre': 'Paint land',
  'Creuser la mer': 'Dig the sea',
  'Ajouter terre': 'Add land',
  'Creuser mer': 'Dig sea',
  'Pinceau': 'Brush',
  'Lasso': 'Lasso',
  'Alt : inverse terre / mer le temps d\'un tracé · Maj+molette ou [ ] : taille': 'Alt: swap land / sea for one stroke · Shift+wheel or [ ]: size',
  'Remplir toute la carte de terre': 'Fill the whole map with land',
  'Effacer toute la terre': 'Erase all the land',
  'Tout en terre': 'All land',
  'Tout en mer': 'All sea',
  'Style des côtes': 'Coast style',
  'Trait': 'Line',
  'Opacité de la mer': 'Sea opacity',
  'Côtes découpées': 'Jagged coasts',
  'Épaisseur du trait': 'Line width',
  'Lignes de vagues': 'Wave lines',
  'Espacement des vagues': 'Wave spacing',
  'Ombre côtière': 'Coastal shade',
  'Eau peu profonde': 'Shallow water',
  'Halo': 'Glow',
  'Largeur du halo': 'Glow width',
  'Nuages sur la mer': 'Sea clouds',
  'Parchemin': 'Parchment',
  'Marine': 'Navy',
  'Mer du Nord': 'Northern sea',
  'Nuit': 'Night',
  'Grain': 'Grain',
  'Quadrillage de la mer': 'Sea grid',
  'Lignes de navigation': 'Rhumb lines',
  'Couleur de la mer': 'Sea color',
  'Couleur du trait de côte': 'Coastline color',
  'Ajouter de la terre': 'Add land',

  // Gomme
  'Taille de la gomme': 'Eraser size',
  'Seulement le calque actif': 'Active layer only',
  'Efface les tampons, tracés et textes touchés, sur tous les calques non verrouillés. Pour les textures : outil Textures › Effacer. Maj+molette ou [ ] : taille de la gomme. Ctrl+Z restaure tout un passage.':
    'Erases the stamps, paths and texts touched, on all unlocked layers. For textures: Textures tool › Erase. Shift+wheel or [ ]: eraser size. Ctrl+Z restores a whole pass.',
  'Aucun calque modifiable.': 'No editable layer.',
  'Effacer un élément': 'Erase an element',

  // Tampons
  'Éléments': 'Elements',
  'Réglages du tampon': 'Stamp settings',
  'Rotation': 'Rotation',
  'Miroir': 'Mirror',
  'Variation aléatoire': 'Random variation',
  'Intérieur opaque': 'Opaque interior',
  'Écart de taille': 'Size variation',
  'Dispersion': 'Scatter',
  'Espacement en glissant': 'Spacing when dragging',
  'Effiler les bouts du trait': 'Taper stroke ends',
  '(chaînes)': '(ranges)',
  'Glisser : peindre plusieurs éléments': 'Drag: paint several elements',
  'Maj+molette ou [ ] : taille': 'Shift+wheel or [ ]: size',
  'Alt+molette ou R : rotation': 'Alt+wheel or R: rotation',
  'Mon dossier d\'assets': 'My asset folder',
  'Ajouter mon dossier…': 'Add my folder…',
  'Changer de dossier…': 'Change folder…',
  'Oublier': 'Forget',
  'Ne plus utiliser ce dossier': 'Stop using this folder',
  'Rechercher…': 'Search…',
  'Toutes les catégories': 'All categories',
  'Bibliothèque intégrée': 'Built-in library',
  'Biblio': 'Library',
  'Mon dossier': 'My folder',
  'Aucun élément.': 'No element.',
  'Le navigateur demande ta permission pour relire ce dossier.': 'The browser asks for your permission to read this folder again.',
  'Choisis un dossier de PNG transparents ; ses sous-dossiers deviendront des catégories.': 'Choose a folder of transparent PNGs; its subfolders will become categories.',
  "Choisis d'abord un élément dans la liste à gauche.": 'First choose an element in the list on the left.',
  "Sélectionne un calque d'éléments (▲) pour poser des tampons.": 'Select an elements layer (▲) to place stamps.',
  'Poser un élément': 'Place an element',

  // Calques
  'Calques': 'Layers',
  '+ Nouveau calque…': '+ New layer…',
  'Ajouter un calque au-dessus du calque actif': 'Add a layer above the active layer',
  'Monter le calque': 'Move layer up',
  'Descendre le calque': 'Move layer down',
  'Supprimer le calque': 'Delete layer',
  'Opacité du calque': 'Layer opacity',
  'Double-clic sur un nom pour le renommer, glisser pour réordonner. La flèche déplie un calque : clic pour sélectionner un élément, double-clic pour le centrer, glisser pour changer son ordre ou le déposer sur un autre calque.':
    'Double-click a name to rename it, drag to reorder. The arrow unfolds a layer: click to select an element, double-click to center it, drag to change its order or drop it on another layer.',
  'Terre & mer': 'Land & sea',
  'Tracés': 'Paths',
  'Lumière & ombre': 'Light & shadow',
  'Reliefs': 'Relief',
  'Forêts': 'Forests',
  'Rivières & routes': 'Rivers & roads',
  'Villes': 'Cities',
  'Calque': 'Layer',
  'Déplier : voir et réordonner les éléments du calque': "Unfold: see and reorder the layer's elements",
  'Afficher / masquer': 'Show / hide',
  'Renommer (double-clic sur le nom, ou F2)': 'Rename (double-click the name, or F2)',
  'Verrouiller': 'Lock',
  'Double-clic pour renommer': 'Double-click to rename',
  'Calque vide': 'Empty layer',
  'Masquer le calque': 'Hide layer',
  'Afficher le calque': 'Show layer',
  'Déverrouiller le calque': 'Unlock layer',
  'Verrouiller le calque': 'Lock layer',
  'Renommer le calque': 'Rename layer',
  'Ordre manuel des tampons': 'Manual stamp order',
  'Réordonner': 'Reorder',
  'Automatique : les tampons plus bas sur la carte passent devant (relief, forêts). Décoché : ordre de la liste.':
    'Automatic: stamps lower on the map come in front (relief, forests). Unchecked: list order.',
  'Profondeur auto': 'Auto depth',
  'Profondeur automatique': 'Automatic depth',
  "Ombre douce au pied de chaque tampon, pour l'ancrer dans le décor.": 'Soft shadow at the foot of each stamp, to ground it in the scenery.',
  'Ombres de contact': 'Contact shadows',
  'Sans ombres de contact': 'No contact shadows',
  'Clic : sélectionner (Ctrl/Maj : ajouter) · Double-clic : centrer la vue · Glisser : réordonner ou changer de calque':
    'Click: select (Ctrl/Shift: add) · Double-click: center the view · Drag: reorder or change layer',
  'Les éléments des calques verrouillés sont ignorés.': 'Elements on locked layers are ignored.',
  'Redimensionner': 'Resize',
  'Pivoter': 'Rotate',
  'Dupliquer': 'Duplicate',
  'Supprimer un élément': 'Delete an element',
  'Déplacer un élément': 'Move an element',
  'Déplacer un point': 'Move a point',
  'Ajouter un point': 'Add a point',
  'Retirer un point': 'Remove a point',
  'Glisser pour redimensionner': 'Drag to resize',

  // Croquis, navigation
  'Croquis à décalquer': 'Sketch to trace',
  'Aucun croquis chargé': 'No sketch loaded',
  'Charger une image…': 'Load an image…',
  'Retirer': 'Remove',
  'Visible': 'Visible',
  'Astuce : tu peux aussi glisser-déposer une image sur la carte.': 'Tip: you can also drag and drop an image onto the map.',
  'Charger le croquis': 'Load the sketch',
  'Retirer le croquis': 'Remove the sketch',
  'Visibilité du croquis': 'Sketch visibility',
  'Opacité du croquis': 'Sketch opacity',
  'Navigation': 'Navigation',
  'Molette : zoom sur le curseur': 'Wheel: zoom at the cursor',
  'Clic molette ou Espace + glisser : déplacer': 'Middle click or Space + drag: pan',
  '0 : ajuster · 1 : 100 %': '0: fit · 1: 100 %',

  // Nouvelle carte, export
  'Format': 'Format',
  'Largeur (px)': 'Width (px)',
  'Hauteur (px)': 'Height (px)',
  'La carte actuelle sera remplacée : pense à l’enregistrer avant si besoin.': 'The current map will be replaced: save it first if needed.',
  'Annuler': 'Cancel',
  'Créer': 'Create',
  "Exporter l'image": 'Export image',
  'PNG (sans perte, plus lourd)': 'PNG (lossless, heavier)',
  'JPEG (plus léger)': 'JPEG (lighter)',
  'Inclure le croquis à décalquer': 'Include the sketch to trace',
  'Fermer': 'Close',
  'Exporter': 'Export',
  'Personnalisé': 'Custom',
  'Écriture du fichier…': 'Writing the file…',
  'Image': 'Image',
  'Carte': 'Map',

  // Fichiers, messages
  'Impossible d\'enregistrer': 'Could not save',
  'Impossible d\'ouvrir ce fichier': 'Could not open this file',
  'La carte actuelle a des modifications non enregistrées. Ouvrir quand même ?': 'The current map has unsaved changes. Open anyway?',
  'La session précédente était illisible : nouvelle carte.': 'The previous session was unreadable: new map.',
  'Session précédente restaurée.': 'Previous session restored.',
  "Ce fichier n'est pas une carte valide (JSON illisible).": 'This file is not a valid map (unreadable JSON).',
  "Ce fichier n'est pas une carte VWF Fantasy Map.": 'This file is not a VWF Fantasy Map map.',
  'Cette carte a été créée par une version plus récente du logiciel.': 'This map was created by a newer version of the software.',
  'Carte incomplète : dimensions ou calques manquants.': 'Incomplete map: missing size or layers.',
  'Mémoire insuffisante pour créer une image de cette taille.': 'Not enough memory to create an image of this size.',
  "L'encodage de l'image a échoué (mémoire insuffisante ?).": 'Image encoding failed (not enough memory?).',
  "L'accélération graphique (WebGL) n'est pas disponible dans ce navigateur : la carte s'affichera mal (textures et côtes).\nEssaie Chrome ou Edge à jour, avec l'accélération matérielle activée.":
    'Graphics acceleration (WebGL) is not available in this browser: the map will display poorly (textures and coasts).\nTry an up-to-date Chrome or Edge, with hardware acceleration enabled.',

  // Textures
  'Prairie': 'Grassland', 'Sous-bois': 'Undergrowth', 'Sable': 'Sand', 'Roche': 'Rock', 'Neige': 'Snow', 'Marais': 'Marsh',
  'Eaux profondes': 'Deep water', 'Lagon': 'Lagoon', 'Herbe vive': 'Bright grass', 'Sous-bois vert': 'Green undergrowth',
  'Lande moussue': 'Mossy moor', "Herbes d'automne": 'Autumn grass', 'Sable doré': 'Golden sand', 'Sable clair': 'Pale sand',
  'Sable rouge': 'Red sand', 'Terre aride': 'Arid land', 'Neige éclatante': 'Bright snow', 'Roche volcanique': 'Volcanic rock',
  'Sol de forêt sombre': 'Dark forest floor', 'Eaux turquoise': 'Turquoise water', 'Mer sombre': 'Dark sea', 'Gravier': 'Gravel',
  'Prairie olive': 'Olive grassland', 'Prairie pelée': 'Patchy grassland', 'Herbe tendre': 'Fresh grass', 'Steppe sombre': 'Dark steppe',
  'Savane': 'Savanna', 'Terre noire': 'Black soil', 'Terre battue': 'Packed dirt', 'Terre sableuse': 'Sandy loam', 'Rocaille': 'Rubble',
  'Sable kaki': 'Khaki sand', 'Argile ocre': 'Ochre clay', 'Sable orangé': 'Orange sand', 'Ardoise': 'Slate', 'Lichen': 'Lichen',
  'Roche noire marbrée': 'Marbled black rock', 'Herbe de jade': 'Jade grass', 'Mer froide': 'Cold sea', 'Eaux grises': 'Grey water',
  'Banquise': 'Pack ice', 'Glace bleue': 'Blue ice',

  // Catégories de tampons intégrées
  'Camps et avant-postes': 'Camps and outposts', 'Ciel et vents': 'Sky and winds', 'Cités marchandes': 'Merchant cities',
  'Collines Anima': 'Anima hills', 'Divers Anima': 'Anima misc.', 'Falaises Anima': 'Anima cliffs', 'Falaises de grès': 'Sandstone cliffs',
  'Falaises herbeuses': 'Grassy cliffs', 'Forêts Anima': 'Anima forests', 'Forêts sombres': 'Dark forests', 'Habillage': 'Decorations',
  'Monstres': 'Monsters', 'Monstres sur socle': 'Monsters on bases', 'Montagnes Anima': 'Anima mountains', 'Mystique': 'Mystic',
  'Navires nains': 'Dwarven ships', 'PNJ elfes': 'Elf NPCs', 'PNJ humains': 'Human NPCs', 'Ports nains': 'Dwarven ports',
  'Villages humains': 'Human villages', 'Villes drakens': 'Draken cities', 'Villes elfiques': 'Elven cities', 'Villes humaines': 'Human cities',
  'Villes lythos': 'Lythos cities', 'Villes naines': 'Dwarven cities', 'Villes ondines': 'Ondine cities',
};

// ---------- Modèles : textes construits avec des valeurs ({x} = valeur, elle-même traduite si possible) ----------

const PATTERNS: [string, string][] = [
  ['Annuler : {a} (Ctrl+Z)', 'Undo: {a} (Ctrl+Z)'],
  ['Rétablir : {a} (Ctrl+Y)', 'Redo: {a} (Ctrl+Y)'],
  ['IA : nouvelle carte {a}', 'AI: new map {a}'],
  ['IA : {a}', 'AI: {a}'],
  ['Calque actif : « {a} »', 'Active layer: “{a}”'],
  ['Ajoute un calque « {a} » d\'abord.', 'Add a “{a}” layer first.'],
  ['Ajoute un calque « Terre & mer » pour dessiner la terre.', 'Add a “Land & sea” layer to draw land.'],
  ['Le calque « {a} » est verrouillé ou masqué.', 'The “{a}” layer is locked or hidden.'],
  ['Le calque « {a} » est verrouillé.', 'The “{a}” layer is locked.'],
  ['Le calque « {a} » est masqué.', 'The “{a}” layer is hidden.'],
  ['« {a} » passe sous les tampons', '“{a}” moves under the stamps'],
  ['« {a} » passe au-dessus des tampons', '“{a}” moves above the stamps'],
  ['« {a} » passe en ordre manuel (case « Profondeur auto » pour revenir au rangement automatique).', '“{a}” switches to manual order (“Auto depth” box to go back to automatic ordering).'],
  ['« {a} » ouverte.', '“{a}” opened.'],
  ['Carte enregistrée dans « {a} » ({b}).', 'Map saved to “{a}” ({b}).'],
  ['Opacité de « {a} »', 'Opacity of “{a}”'],
  ['Ajouter « {a} »', 'Add “{a}”'],
  ['Supprimer « {a} »', 'Delete “{a}”'],
  ['Déplacer « {a} »', 'Move “{a}”'],
  ['Déplacer {n} éléments vers « {a} »', 'Move {n} elements to “{a}”'],
  ['Déplacer {n} élément(s) vers « {a} »', 'Move {n} element(s) to “{a}”'],
  ['Déplacer vers « {a} »', 'Move to “{a}”'],
  ['Déplacer {n} éléments', 'Move {n} elements'],
  ['Supprimer {n} éléments', 'Delete {n} elements'],
  ['Supprimer {n} élément(s)', 'Delete {n} element(s)'],
  ['Effacer {n} éléments', 'Erase {n} elements'],
  ['Dupliquer {n} éléments', 'Duplicate {n} elements'],
  ['Poser {n} éléments', 'Place {n} elements'],
  ['{n} éléments sélectionnés dans « {a} »', '{n} elements selected in “{a}”'],
  ['{n} élément — cliquer pour déplier', '{n} element — click to unfold'],
  ['{n} élément — cliquer pour replier', '{n} element — click to fold'],
  ['{n} éléments — cliquer pour déplier', '{n} elements — click to unfold'],
  ['{n} éléments — cliquer pour replier', '{n} elements — click to fold'],
  ['Style « {a} »', 'Style “{a}”'],
  ['Peindre : {a}', 'Paint: {a}'],
  ['Effacer : {a}', 'Erase: {a}'],
  ['Peindre {a}', 'Paint {a}'],
  ['Effacer {a}', 'Erase {a}'],
  ['Police « {a} » ajoutée.', 'Font “{a}” added.'],
  ['Police illisible : {a}', 'Unreadable font: {a}'],
  ['Dossier « {a} »', 'Folder “{a}”'],
  ['Reconnecter « {a} »', 'Reconnect “{a}”'],
  ['« {a} » : {n} images. Ses sous-dossiers deviennent des catégories.', '“{a}”: {n} images. Its subfolders become categories.'],
  ['Nouvel asset détecté ({a}) : rechargement de la bibliothèque…', 'New asset detected ({a}): reloading the library…'],
  ['Carte {a}', 'Map {a}'],
  ['Image de {a} px. Le rendu se fait par tuiles ; une grande image peut prendre un moment.', 'Image of {a} px. Rendering is done in tiles; a large image may take a while.'],
  ['{a} px : trop grand pour le navigateur. Choisis une taille plus petite.', '{a} px: too large for the browser. Choose a smaller size.'],
  ['Image trop grande pour le navigateur ({a}). Choisis une taille plus petite.', 'Image too large for the browser ({a}). Choose a smaller size.'],
  ['Rendu de la tuile {a}…', 'Rendering tile {a}…'],
  ['Image exportée : {a} ({b}).', 'Image exported: {a} ({b}).'],
  ["Échec de l'export : {a}", 'Export failed: {a}'],
  ['Carré {a}', 'Square {a}'],
  ['Paysage {a}', 'Landscape {a}'],
  ['A4 paysage {a}', 'A4 landscape {a}'],
  ['{a} px (largeur)', '{a} px (width)'],
  ['{a} :\n{b}', '{a}:\n{b}'],
  ['{a} ({b})', '{a} ({b})'], // nom d'asset (catégorie) : seule la catégorie est traduite
];

const norm = (s: string) => s.replace(/[  ]/g, ' ');
const NORM_EN = new Map(Object.entries(EN).map(([k, v]) => [norm(k), v]));
const COMPILED = PATTERNS.map(([fr, en]) => {
  const names: string[] = [];
  const re = norm(fr).replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w)\}/g, (_, n: string) => { names.push(n); return '([\\s\\S]+?)'; });
  return { re: new RegExp(`^${re}$`), names, en };
});

/** Traduit un texte français (exact ou modèle). Sans traduction connue, le texte est rendu tel quel. */
export function t(fr: string, depth = 0): string {
  if (lang === 'fr' || !fr) return fr;
  const key = norm(fr);
  const exact = NORM_EN.get(key);
  if (exact !== undefined) return exact;
  if (depth > 2) return fr;
  for (const p of COMPILED) {
    const m = p.re.exec(key);
    if (!m) continue;
    let out = p.en;
    p.names.forEach((n, i) => { out = out.replace(`{${n}}`, t(m[i + 1], depth + 1)); });
    return out;
  }
  return fr;
}

// ---------- Traduction de la page ----------

const ATTRS = ['title', 'placeholder', 'aria-label'];
const skip = (el: Element | null) => !!el?.closest('[data-no-i18n], script, style, textarea');

function translateText(node: Text): void {
  const raw = node.data;
  const s = raw.trim();
  if (!s || skip(node.parentElement)) return;
  const tr = t(s.replace(/\s+/g, ' '));
  if (tr !== s && tr !== s.replace(/\s+/g, ' ')) node.data = raw.slice(0, raw.indexOf(s[0])) + tr + raw.slice(raw.lastIndexOf(s.at(-1)!) + 1);
}

function translateAttrs(el: Element): void {
  if (skip(el)) return;
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v) {
      const tr = t(v);
      if (tr !== v) el.setAttribute(a, tr);
    }
  }
}

function translateTree(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) { translateText(root as Text); return; }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  translateAttrs(root as Element);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) translateText(n as Text);
    else translateAttrs(n as Element);
  }
}

/** En anglais : traduit la page, puis tout ce qui y apparaîtra ; traduit aussi les boîtes de dialogue. */
export function startTranslation(): void {
  document.documentElement.lang = lang;
  if (lang === 'fr') return;
  translateTree(document.body);
  document.title = t(document.title);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach(translateTree);
      else if (r.type === 'characterData') translateText(r.target as Text);
      else if (r.type === 'attributes') translateAttrs(r.target as Element);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  const titleEl = document.querySelector('title');
  if (titleEl) new MutationObserver(() => {
    const tr = t(document.title);
    if (tr !== document.title) document.title = tr;
  }).observe(titleEl, { childList: true, characterData: true, subtree: true });
  const { alert, confirm } = window;
  window.alert = (msg?: unknown) => alert.call(window, t(String(msg ?? '')));
  window.confirm = (msg?: string) => confirm.call(window, t(String(msg ?? '')));
}

// ---------- Sélecteur de langue (drapeaux en haut à droite) ----------

const FLAGS: Record<Lang, string> = {
  fr: '<svg viewBox="0 0 3 2"><rect width="1" height="2" fill="#0055a4"/><rect x="1" width="1" height="2" fill="#fff"/><rect x="2" width="1" height="2" fill="#ef4135"/></svg>',
  en: '<svg viewBox="0 0 60 30"><clipPath id="uk-t"><path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z"/></clipPath>'
    + '<path d="M0,0 v30 h60 v-30 z" fill="#012169"/><path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" stroke-width="6"/>'
    + '<path d="M0,0 L60,30 M60,0 L0,30" clip-path="url(#uk-t)" stroke="#C8102E" stroke-width="4"/>'
    + '<path d="M30,0 v30 M0,15 h60" stroke="#fff" stroke-width="10"/><path d="M30,0 v30 M0,15 h60" stroke="#C8102E" stroke-width="6"/></svg>',
};

/**
 * Ajoute le sélecteur FR / EN à la barre du haut. Changer de langue enregistre la session puis recharge la page
 * (la carte est reprise telle quelle ; l'historique d'annulation repart de zéro).
 */
export function setupLangSwitch(beforeReload: () => Promise<void>): void {
  const bar = document.getElementById('toolbar');
  if (!bar) return;
  const box = document.createElement('div');
  box.className = 'lang-switch';
  for (const l of ['fr', 'en'] as Lang[]) {
    const b = document.createElement('button');
    b.innerHTML = FLAGS[l];
    b.title = l === 'fr' ? 'Français' : 'English';
    b.setAttribute('data-no-i18n', '');
    b.classList.toggle('active', l === lang);
    b.onclick = async () => {
      if (l === lang) return;
      setLang(l);
      await beforeReload().catch(() => undefined);
      location.reload();
    };
    box.appendChild(b);
  }
  bar.appendChild(box);
}
