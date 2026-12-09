/** Assets fournis avec l'éditeur web : tous les tampons du dossier /assets/tampons. */
export const BUILTIN = import.meta.glob(['/assets/tampons/**/*.{png,webp,svg}'], {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;
