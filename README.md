# VWF Fantasy Map

Éditeur de cartes de fantasy : terre et mer, textures peintes, tampons (montagnes, forêts, villes…),
rivières et routes, textes, lumière et ombre. Interface en français et en anglais.

*Fantasy map editor — English below.*

## Installation

Aucune installation : c'est une application portable pour Windows 10 et 11.

1. Dans **Releases** (à droite sur la page GitHub), télécharge `VWF-Fantasy-Map-vX.Y.Z-Windows.zip`
   et dézippe-le où tu veux, par exemple dans `Documents\`. Il contient un dossier prêt à l'emploi :

```
VWF Fantasy Map\
├─ VWF-Fantasy-Map.exe   l'application, avec 63 tampons génériques intégrés (montagnes, collines,
│                        forêts, villages, cités et châteaux, remparts, ponts)
├─ LISEZMOI.txt
├─ assets\              tes tampons : un sous-dossier = une catégorie
└─ pont-IA\             facultatif : pour que Claude dessine la carte (voir plus bas)
```

2. Double-clique sur `VWF-Fantasy-Map.exe`.
3. Facultatif : `VWF-Fantasy-Map-assets.zip` (aussi dans les Releases) est un pack de tampons supplémentaires.
   Dézippe-le **dans le dossier `VWF Fantasy Map`** : ses catégories rejoignent le dossier `assets`.

Pour mettre à jour, remplace seulement `VWF-Fantasy-Map.exe` (et `pont-IA`) : ton dossier `assets` et tes cartes restent.

Windows peut afficher « Windows a protégé votre ordinateur » au premier lancement, car l'exe n'est pas signé :
clique sur **Informations complémentaires**, puis **Exécuter quand même**.

L'application utilise WebView2, déjà présent sur Windows 10 et 11 à jour.

## Le dossier `assets` (tes tampons)

Au lancement, l'application lit le dossier `assets` placé à côté de l'exe. Les catégories peuvent être
directement dedans (`assets\Monstres\…`) ou dans un sous-dossier `tampons` (`assets\tampons\Monstres\…`,
l'organisation du dépôt) : les deux reviennent au même.

- **Chaque sous-dossier devient une catégorie** dans la liste des éléments (`assets\Monstres\` → catégorie « Monstres »).
- **Formats** : PNG ou WebP **à fond transparent** (recommandé), SVG, JPEG (sans transparence).
- **Taille conseillée** : 512 à 1024 px de côté. Le tampon est redimensionné sur la carte ; une image plus grande
  ne rend pas mieux mais alourdit la mémoire.
- **Nom du fichier** = nom du tampon (`tour-de-garde.png` → « tour-de-garde »).
- Tu peux ajouter, retirer ou renommer des dossiers et des images : relance l'application pour les voir.

Les cartes retiennent l'emplacement de chaque tampon (`catégorie/fichier`). Si tu renommes ou déplaces une image,
les cartes qui l'utilisaient ne la trouvent plus : garde les noms des tampons déjà utilisés.

Tu peux aussi brancher un autre dossier d'images, n'importe où sur ton disque, avec
**Éléments › Mon dossier d'assets › Ajouter mon dossier…**. Il est mémorisé d'une session à l'autre.

## Utilisation

- **Fichiers** : les cartes s'enregistrent en `.carte` (Ctrl+S) et s'exportent en PNG ou JPEG (Ctrl+E).
  Le travail en cours est aussi sauvegardé automatiquement et repris au lancement suivant.
- **Outils** : Sélection (V), Tampon (B), Gomme (E), Terre (T), Tracé (P), Texte (A), Textures (X), Lumière (L).
- **Navigation** : molette pour zoomer, clic molette ou Espace + glisser pour se déplacer, 0 pour tout voir.
- **Langue** : drapeaux en haut à droite.

Les bulles d'aide de chaque bouton et le texte sous chaque outil détaillent les raccourcis.

## Pilotage par une IA (facultatif, pour utilisateurs avancés)

L'éditeur (l'exe portable ou la version navigateur) peut être piloté par Claude via MCP, pour construire une carte
à partir d'une histoire. Il faut [Node.js](https://nodejs.org) (20 ou plus) et le pont MCP, le dossier
`pont-IA` livré à côté de l'exe (prêt à l'emploi, pas de `npm install`) :

1. Installer Node.js.
2. Déclarer le serveur dans la configuration MCP de Claude (Claude Desktop ou Claude Code) :

```json
{
  "mcpServers": {
    "vwf-fantasy-map": {
      "command": "node",
      "args": ["C:/chemin/vers/VWF Fantasy Map/pont-IA/mcp-server.mjs"]
    }
  }
}
```

Le fichier `pont-IA\LISEZMOI.txt` détaille ces étapes. Depuis une copie du dépôt, `npm install` puis
`bridge/mcp-server.mjs` fonctionne aussi. Avec l'éditeur ouvert, « ● IA connectée » s'affiche en haut ;
Ctrl+Z annule chaque action de l'IA.

## Développement

Prérequis : Node.js 24, et pour l'application de bureau Rust (`rustup`) avec les outils de compilation C++ de Microsoft.

| Commande | Effet |
| --- | --- |
| `npm run dev` | éditeur dans le navigateur, http://localhost:5173 (tampons du dossier `assets/tampons` du projet) |
| `npm run app:build` | fabrique `src-tauri/target/release/VWF-Fantasy-Map.exe` |
| `npm run pack:app` | fabrique `release/VWF-Fantasy-Map-dev-Windows.zip` (dossier de l'application, après `app:build`) |
| `npm run pack:stamps` | fabrique `release/VWF-Fantasy-Map-assets.zip` à partir de `assets/tampons` |

En poussant une étiquette de version (`git tag v0.2.0 && git push --tags`), GitHub Actions fabrique l'exe, le
range avec `pont-IA` dans le zip de l'application et le publie dans les Releases (`.github/workflows/release.yml`). Le zip des tampons s'ajoute à la main à la version.

Le dépôt ne contient que les tampons intégrés à l'exe (Habillage et les 7 catégories génériques) : pour les autres,
dézippe le pack de tampons d'une Release dans `assets/` (on obtient `assets/tampons/...`).

Stack : Vite, TypeScript, PixiJS 8, clipper2-ts, Tauri 2.

## Licence

Code sous licence [MIT](LICENSE). Polices sous licence SIL Open Font License (fichiers `OFL-*.txt` dans `assets/fonts`).

---

## English

Portable fantasy map editor for Windows 10/11 — no installation.

1. From **Releases**, download `VWF-Fantasy-Map-vX.Y.Z-Windows.zip` and unzip it anywhere. You get a ready-to-use
   `VWF Fantasy Map` folder: the exe (63 generic stamps built in: mountains, hills, forests, villages, cities and
   castles, walls, bridges), an `assets` folder for your stamps and `pont-IA` (optional AI bridge).
2. Optionally, unzip the extra stamp pack `VWF-Fantasy-Map-assets.zip` **into the `VWF Fantasy Map` folder**.
3. Double-click `VWF-Fantasy-Map.exe`. If Windows SmartScreen warns you (unsigned exe): **More info › Run anyway**.

**The `assets` folder**: every subfolder becomes a stamp category. Use transparent PNG or WebP (512–1024 px),
SVG or JPEG; the file name is the stamp name. Restart the app after adding images. Maps store each stamp as
`category/file`, so keep the names of stamps already used in your maps. You can also link any other image folder
with **Elements › My asset folder › Add my folder…**.

Switch the interface language with the flags at the top right. Maps are saved as `.carte` files (Ctrl+S) and
exported as PNG/JPEG (Ctrl+E); work in progress is autosaved.

License: code under MIT (see LICENSE); fonts under the SIL Open Font License.

**AI driving (optional)**: Claude can draw a map from a story through MCP. Install [Node.js](https://nodejs.org) 20+,
then follow `pont-IA\LISEZMOI.txt` (French and English): the bridge ships ready to use next to the exe.
