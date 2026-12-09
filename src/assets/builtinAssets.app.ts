/**
 * Application de bureau : seuls l'habillage (rose des vents) et les tampons génériques (montagnes, collines,
 * forêts, villages, cités et châteaux, remparts, ponts) sont intégrés à l'exe ; les autres tampons sont lus dans le
 * dossier « assets » voisin de l'exe.
 * Remplace builtinAssets.ts à la fabrication (voir vite.config.ts). Liste à tenir à jour avec .gitignore
 * et scripts/pack-stamps.ps1.
 */
export const BUILTIN = import.meta.glob(
  [
    '/assets/tampons/Habillage/**/*.{png,webp,svg}',
    '/assets/tampons/Montagnes/**/*.{png,webp,svg}',
    '/assets/tampons/Collines/**/*.{png,webp,svg}',
    '/assets/tampons/Forêts/**/*.{png,webp,svg}',
    '/assets/tampons/Villages/**/*.{png,webp,svg}',
    '/assets/tampons/Cités et châteaux/**/*.{png,webp,svg}',
    '/assets/tampons/Remparts/**/*.{png,webp,svg}',
    '/assets/tampons/Ponts/**/*.{png,webp,svg}',
  ],
  { eager: true, query: '?url', import: 'default' },
) as Record<string, string>;
