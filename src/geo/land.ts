import {
  ClipType, EndType, FillRule, JoinType, PolyTree64,
  area, booleanOpWithPolyTree, difference, inflatePaths, simplifyPaths, union,
  type Path64, type Paths64,
} from 'clipper2-ts';
import { fbm } from './noise';

export interface Pt { x: number; y: number }

export const ringsToPaths = (rings: number[][]): Paths64 =>
  rings.map((r) => {
    const p: Path64 = [];
    for (let i = 0; i < r.length; i += 2) p.push({ x: r[i], y: r[i + 1] });
    return p;
  });

export const pathsToRings = (paths: Paths64): number[][] => paths.map((p) => p.flatMap((pt) => [pt.x, pt.y]));

export const flat = (p: Path64): number[] => p.flatMap((pt) => [pt.x, pt.y]);

/** Forme d'un coup de pinceau rond le long d'un tracé. */
export function brushShape(points: Pt[], radius: number): Paths64 {
  const path: Path64 = points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  if (path.length === 1) path.push({ x: path[0].x + 1, y: path[0].y });
  return inflatePaths([path], radius, JoinType.Round, EndType.Round, 2, Math.max(0.5, radius * 0.01));
}

/** Forme d'un lasso (tracé fermé, même s'il se croise). */
export function lassoShape(points: Pt[]): Paths64 {
  if (points.length < 3) return [];
  return union([points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))], FillRule.NonZero);
}

/** Ajoute ou retire une forme de la terre ; retourne les nouveaux contours. */
export function applyShape(rings: number[][], shape: Paths64, mode: 'add' | 'remove'): number[][] {
  const land = ringsToPaths(rings);
  let result = mode === 'add' ? union(land, shape, FillRule.NonZero) : difference(land, shape, FillRule.NonZero);
  result = simplifyPaths(result, 1, true).filter((p) => p.length >= 3 && Math.abs(area(p)) > 64);
  return pathsToRings(result);
}

/** Déforme les contours avec un bruit fractal, pour des côtes naturelles. */
function roughen(paths: Paths64, amplitude: number, step: number): Paths64 {
  if (amplitude < 0.5) return paths;
  return paths.map((path) => {
    const out: Path64 = [];
    const n = path.length;
    for (let i = 0; i < n; i++) {
      const a = path[i], b = path[(i + 1) % n];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-6) continue;
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      const segs = Math.max(1, Math.ceil(len / step));
      for (let k = 0; k < segs; k++) {
        const t = k / segs;
        const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        const d = amplitude * fbm(x, y);
        out.push({ x: Math.round(x + nx * d), y: Math.round(y + ny * d) });
      }
    }
    return out;
  });
}

export interface CoastGeometry {
  /** Contours irréguliers (extérieurs + trous) : trait de côte. */
  coast: Paths64;
  /** Lignes de vagues, de la plus proche à la plus éloignée de la côte. */
  waves: Paths64[];
  /** Bandes d'eau peu profonde (de la plus large à la plus étroite) : zones pleines, sans superposition. */
  shallow: Paths64[];
}

/** Terre réellement remplie : la côte, moins les lits des rivières qui la creusent. */
export interface LandShape {
  /** Contours à tracer (côtes et berges). */
  outline: Paths64;
  /** Hiérarchie îles / lacs pour remplir la terre avec ses trous. */
  tree: PolyTree64;
  /** Bandes d'ombre côté terre, le long des côtes et des berges (de la plus large à la plus étroite). */
  shade: Paths64[];
}

const ARC = 1.5;
const inflate = (p: Paths64, d: number) => inflatePaths(p, d, JoinType.Round, EndType.Polygon, 2, ARC);

export function buildCoast(rings: number[][], roughness: number, waveCount: number, waveSpacing: number, coastWidth: number): CoastGeometry {
  const base = ringsToPaths(rings);
  let coast = union(roughen(base, roughness * 160, 8), FillRule.NonZero);
  // Ouverture morphologique : supprime les petites épines laissées par le bruit.
  coast = simplifyPaths(inflate(inflate(coast, -3), 3), 0.75, true);
  // Retire les miettes (îlots ou flaques de quelques pixels).
  const minArea = Math.max(400, (coastWidth * 3) ** 2);
  coast = coast.filter((p) => Math.abs(area(p)) > minArea);
  const waves: Paths64[] = [];
  for (let i = 1; i <= waveCount; i++) waves.push(simplifyPaths(inflate(coast, waveSpacing * i), ARC, true));

  // La terre (opaque) recouvre la partie intérieure : un simple gonflement suffit.
  const shallow = [1.3, 0.65].map((k) => simplifyPaths(inflate(coast, waveSpacing * k), ARC, true));
  return { coast, waves, shallow };
}

/** Retire de la terre les lits des rivières (polygones à plat [x0, y0, x1, y1, …]). */
export function carveLand(coast: Paths64, cuts: number[][], coastWidth: number): LandShape {
  let outline = coast;
  if (cuts.length) {
    const beds = union(ringsToPaths(cuts.map((c) => c.map(Math.round))), FillRule.NonZero);
    outline = difference(coast, beds, FillRule.NonZero).filter((p) => Math.abs(area(p)) > 16);
  }
  const tree = new PolyTree64();
  booleanOpWithPolyTree(ClipType.Union, outline, null, tree, FillRule.NonZero);
  const shade = [7, 3].map((k) => difference(outline, inflate(outline, -coastWidth * k), FillRule.NonZero));
  return { outline, tree, shade };
}
