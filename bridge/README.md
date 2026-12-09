# Piloter VWF Fantasy Map avec Claude (MCP)

1. Lancer l'éditeur : `npm run dev`, puis ouvrir http://localhost:5173.
2. Ouvrir Claude Code dans ce dossier. Le fichier `.mcp.json` déclare le serveur « designer-de-map » :
   Claude Code demande une fois l'autorisation de l'utiliser (`/mcp` pour voir son état).
3. Dans la barre du haut de l'éditeur, « ● IA connectée » apparaît. Donner l'histoire à Claude :
   il dessine la carte en direct. Chaque action de l'IA s'annule avec Ctrl+Z.

Claude Desktop : ajouter dans `claude_desktop_config.json` :

    "mcpServers": { "designer-de-map": { "command": "node", "args": ["D:/Claude/designer de map/bridge/mcp-server.mjs"] } }

Bon à savoir
- Plusieurs sessions Claude peuvent être configurées en même temps (Claude Code et Claude Desktop, par exemple) :
  la session qui utilise un outil prend la main sur l'éditeur, l'autre la reprendra dès qu'elle s'en servira à son tour.
- Une seule page de l'éditeur est pilotée à la fois (la première connectée) ; les autres affichent « IA reliée à un autre onglet ».
- Les calques verrouillés (cadenas) ne sont jamais modifiés par l'IA : c'est le moyen de protéger ton travail.
- Tes tampons : déposer les images dans `assets/<pack>/<catégorie>/` (ou le dossier d'assets choisi dans l'éditeur).
  Des noms de fichiers parlants (« cristal-geant.png ») aident l'IA, qui voit aussi les images (outil view_assets).
- Le pont n'écoute que sur 127.0.0.1 (port 5174) et n'accepte que les pages servies en local.
