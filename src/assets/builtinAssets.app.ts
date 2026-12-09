/**
 * Application de bureau : seul l'habillage (rose des vents) est intégré à l'exe ; les tampons sont lus dans le
 * dossier « assets » voisin de l'exe. Remplace builtinAssets.ts à la fabrication (voir vite.config.ts).
 */
export const BUILTIN = import.meta.glob(['/assets/tampons/Habillage/**/*.{png,webp,svg}'], {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;
