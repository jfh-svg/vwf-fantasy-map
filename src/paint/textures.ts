import { Texture } from 'pixi.js';
import { mulberry32, periodicNoise } from '../render/parchment';

/** Textures générées : tuiles raccordables dans l'esprit parchemin + encre. */
export interface TextureDef {
  id: string;
  label: string;
  domain: 'land' | 'sea';
  /** Opacité d'affichage : laisse transparaître un peu le grain du parchemin. */
  alpha: number;
  light: string;
  dark: string;
  marks: (ctx: CanvasRenderingContext2D, rand: () => number, size: number) => void;
}

const TILE = 512;

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

/** Dessine une marque et ses copies de l'autre côté des bords, pour une tuile sans raccord. */
function wrapped(size: number, x: number, y: number, reach: number, draw: (x: number, y: number) => void) {
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      const px = x + dx, py = y + dy;
      if (px > -reach && px < size + reach && py > -reach && py < size + reach) draw(px, py);
    }
  }
}

function strokes(ctx: CanvasRenderingContext2D, color: string, width: number, fn: () => void) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  fn();
  ctx.stroke();
}

// ---------- Motifs réutilisables pour les textures « peintes » (couleurs des tampons Anima) ----------

type Marks = TextureDef['marks'];

/** Touffes d'herbe en V. */
const tufts = (color: string, count: number, h: number, width = 1.6): Marks => (ctx, r, s) =>
  strokes(ctx, color, width, () => {
    for (let i = 0; i < count; i++) {
      const x = r() * s, y = r() * s, k = h * (0.7 + r() * 0.6);
      wrapped(s, x, y, h * 2, (px, py) => {
        ctx.moveTo(px - 2, py); ctx.lineTo(px - 3.5, py - k * 0.8);
        ctx.moveTo(px, py); ctx.lineTo(px + 0.5, py - k);
        ctx.moveTo(px + 2, py); ctx.lineTo(px + 3.5, py - k * 0.75);
      });
    }
  });

/** Taches rondes (feuillage, mousse, cailloux). */
const blobs = (color: string, count: number, rMin: number, rMax: number): Marks => (ctx, r, s) => {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const x = r() * s, y = r() * s, rad = rMin + r() * (rMax - rMin);
    wrapped(s, x, y, rMax * 2, (px, py) => { ctx.beginPath(); ctx.ellipse(px, py, rad, rad * 0.75, 0, 0, Math.PI * 2); ctx.fill(); });
  }
};

/** Ondulations de dune (arcs parallèles). */
const ripples = (color: string, count: number): Marks => (ctx, r, s) =>
  strokes(ctx, color, 1.6, () => {
    for (let i = 0; i < count; i++) {
      const x = r() * s, y = r() * s, w = 30 + r() * 60;
      wrapped(s, x, y, 120, (px, py) => {
        for (let k = 0; k < 3; k++) { ctx.moveTo(px, py + k * 6); ctx.quadraticCurveTo(px + w / 2, py - 9 + k * 6, px + w, py + k * 6); }
      });
    }
  });

/** Fissures ramifiées (terre sèche, roche). */
const cracks = (color: string, count: number, width = 1.4): Marks => (ctx, r, s) =>
  strokes(ctx, color, width, () => {
    for (let i = 0; i < count; i++) {
      let x = r() * s, y = r() * s;
      const pts: [number, number][] = [[x, y]];
      for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 30; pts.push([x, y]); }
      wrapped(s, pts[0][0], pts[0][1], 90, (px, py) => {
        const ox = px - pts[0][0], oy = py - pts[0][1];
        ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
        for (const [qx, qy] of pts.slice(1)) ctx.lineTo(qx + ox, qy + oy);
      });
    }
  });

/** Vaguelettes en croissant. */
const wavelets = (color: string, count: number, width = 1.6): Marks => (ctx, r, s) =>
  strokes(ctx, color, width, () => {
    for (let i = 0; i < count; i++) {
      const x = r() * s, y = r() * s, w = 12 + r() * 18;
      wrapped(s, x, y, 40, (px, py) => { ctx.moveTo(px, py); ctx.quadraticCurveTo(px + w / 2, py - 6, px + w, py); });
    }
  });

const combine = (...ms: Marks[]): Marks => (ctx, r, s) => { for (const m of ms) m(ctx, r, s); };

/** Grandes taches floues : variations de teinte façon peinture (marbrures, plaques de terre). */
const mottle = (rgb: string, alpha: number, count: number, rMin: number, rMax: number): Marks => (ctx, r, s) => {
  for (let i = 0; i < count; i++) {
    const x = r() * s, y = r() * s, rad = rMin + r() * (rMax - rMin), a = alpha * (0.5 + r() * 0.5);
    wrapped(s, x, y, rMax, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, `rgba(${rgb},${a})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
    });
  }
};

/** Veines sinueuses (roche marbrée, glace). */
const veins = (color: string, count: number, width = 1.2): Marks => (ctx, r, s) =>
  strokes(ctx, color, width, () => {
    for (let i = 0; i < count; i++) {
      const x0 = r() * s, y0 = r() * s;
      const seg: number[] = [];
      let ang = r() * Math.PI * 2;
      for (let k = 0; k < 4; k++) { ang += (r() - 0.5) * 1.4; seg.push(Math.cos(ang) * (20 + r() * 30), Math.sin(ang) * (20 + r() * 30), r() - 0.5); }
      wrapped(s, x0, y0, 220, (px, py) => {
        let x = px, y = py;
        ctx.moveTo(x, y);
        for (let k = 0; k < seg.length; k += 3) {
          const nx = x + seg[k], ny = y + seg[k + 1];
          ctx.quadraticCurveTo((x + nx) / 2 + seg[k + 1] * seg[k + 2], (y + ny) / 2 - seg[k] * seg[k + 2], nx, ny);
          x = nx; y = ny;
        }
      });
    }
  });

export const TEXTURES: TextureDef[] = [
  {
    id: 'grass', label: 'Prairie', domain: 'land', alpha: 0.75, light: '#b7bf86', dark: '#8e9a5c',
    marks: (ctx, r, s) => strokes(ctx, 'rgba(62,78,34,0.45)', 1.6, () => {
      for (let i = 0; i < 700; i++) {
        const x = r() * s, y = r() * s, h = 5 + r() * 6;
        wrapped(s, x, y, 12, (px, py) => {
          ctx.moveTo(px - 2, py); ctx.lineTo(px - 3.5, py - h * 0.8);
          ctx.moveTo(px + 1, py); ctx.lineTo(px + 2.5, py - h);
        });
      }
    }),
  },
  {
    id: 'woods', label: 'Sous-bois', domain: 'land', alpha: 0.8, light: '#8d9d6a', dark: '#5f7146',
    marks: (ctx, r, s) => {
      ctx.fillStyle = 'rgba(38,52,26,0.3)';
      for (let i = 0; i < 260; i++) {
        const x = r() * s, y = r() * s, rad = 3 + r() * 6;
        wrapped(s, x, y, 12, (px, py) => { ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill(); });
      }
    },
  },
  {
    id: 'sand', label: 'Sable', domain: 'land', alpha: 0.8, light: '#ead6a0', dark: '#cfb176',
    marks: (ctx, r, s) => {
      ctx.fillStyle = 'rgba(122,88,40,0.35)';
      for (let i = 0; i < 2200; i++) {
        const x = r() * s, y = r() * s, rad = 0.6 + r() * 1.1;
        wrapped(s, x, y, 3, (px, py) => { ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill(); });
      }
      strokes(ctx, 'rgba(140,100,50,0.25)', 1.5, () => {
        for (let i = 0; i < 14; i++) {
          const x = r() * s, y = r() * s, w = 40 + r() * 50;
          wrapped(s, x, y, 100, (px, py) => { ctx.moveTo(px, py); ctx.quadraticCurveTo(px + w / 2, py - 10, px + w, py); });
        }
      });
    },
  },
  {
    id: 'rock', label: 'Roche', domain: 'land', alpha: 0.8, light: '#b2aa9a', dark: '#857d6f',
    marks: (ctx, r, s) => strokes(ctx, 'rgba(58,48,38,0.42)', 1.4, () => {
      for (let i = 0; i < 90; i++) {
        let x = r() * s, y = r() * s;
        const pts: [number, number][] = [[x, y]];
        for (let k = 0; k < 4; k++) { x += (r() - 0.5) * 22; y += (r() - 0.5) * 22; pts.push([x, y]); }
        wrapped(s, pts[0][0], pts[0][1], 60, (px, py) => {
          const ox = px - pts[0][0], oy = py - pts[0][1];
          ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
          for (const [qx, qy] of pts.slice(1)) ctx.lineTo(qx + ox, qy + oy);
        });
      }
    }),
  },
  {
    id: 'snow', label: 'Neige', domain: 'land', alpha: 0.85, light: '#f6f8f8', dark: '#dde6ea',
    marks: (ctx, r, s) => strokes(ctx, 'rgba(110,145,175,0.22)', 1.4, () => {
      for (let i = 0; i < 120; i++) {
        const x = r() * s, y = r() * s, w = 10 + r() * 22;
        wrapped(s, x, y, 40, (px, py) => { ctx.moveTo(px, py); ctx.quadraticCurveTo(px + w / 2, py + 4, px + w, py); });
      }
    }),
  },
  {
    id: 'marsh', label: 'Marais', domain: 'land', alpha: 0.8, light: '#999d70', dark: '#6f7650',
    marks: (ctx, r, s) => {
      strokes(ctx, 'rgba(80,115,125,0.4)', 1.5, () => {
        for (let i = 0; i < 160; i++) {
          const x = r() * s, y = r() * s, w = 6 + r() * 12;
          wrapped(s, x, y, 20, (px, py) => { ctx.moveTo(px, py); ctx.lineTo(px + w, py); });
        }
      });
      strokes(ctx, 'rgba(45,58,30,0.5)', 1.4, () => {
        for (let i = 0; i < 160; i++) {
          const x = r() * s, y = r() * s;
          wrapped(s, x, y, 10, (px, py) => {
            for (const dx of [-3, 0, 3]) { ctx.moveTo(px + dx, py); ctx.lineTo(px + dx * 1.4, py - 6 - Math.abs(dx)); }
          });
        }
      });
    },
  },
  {
    id: 'deep', label: 'Eaux profondes', domain: 'sea', alpha: 0.7, light: '#4f7487', dark: '#34576a',
    marks: (ctx, r, s) => strokes(ctx, 'rgba(25,45,58,0.3)', 1.5, () => {
      for (let i = 0; i < 70; i++) {
        const x = r() * s, y = r() * s, w = 14 + r() * 16;
        wrapped(s, x, y, 40, (px, py) => {
          ctx.moveTo(px, py);
          ctx.quadraticCurveTo(px + w / 4, py - 5, px + w / 2, py);
          ctx.quadraticCurveTo(px + (3 * w) / 4, py + 5, px + w, py);
        });
      }
    }),
  },
  {
    id: 'lagoon', label: 'Lagon', domain: 'sea', alpha: 0.7, light: '#a6d4cc', dark: '#7fb7b0',
    marks: (ctx, r, s) => strokes(ctx, 'rgba(255,255,255,0.35)', 1.3, () => {
      for (let i = 0; i < 110; i++) {
        const x = r() * s, y = r() * s, rad = 6 + r() * 12;
        wrapped(s, x, y, 30, (px, py) => { ctx.moveTo(px + rad, py); ctx.arc(px, py, rad, 0, Math.PI * 0.8); });
      }
    }),
  },

  // ---------- Style peint : couleurs relevées sur les tampons Anima (collines, dunes, forêts, port elfe) ----------
  {
    id: 'meadow', label: 'Herbe vive', domain: 'land', alpha: 0.95, light: '#86a338', dark: '#5f7f2b',
    marks: combine(blobs('rgba(150,180,60,0.25)', 120, 6, 16), tufts('rgba(45,75,22,0.55)', 520, 7)),
  },
  {
    id: 'forestfloor', label: 'Sous-bois vert', domain: 'land', alpha: 0.95, light: '#5e8327', dark: '#33571f',
    marks: combine(blobs('rgba(25,50,18,0.35)', 260, 4, 10), tufts('rgba(110,150,45,0.4)', 220, 6)),
  },
  {
    id: 'moss', label: 'Lande moussue', domain: 'land', alpha: 0.95, light: '#67713a', dark: '#424a2a',
    marks: combine(blobs('rgba(120,135,70,0.35)', 180, 5, 14), blobs('rgba(125,125,120,0.6)', 70, 2, 5)),
  },
  {
    id: 'autumn', label: 'Herbes d\'automne', domain: 'land', alpha: 0.95, light: '#c98a28', dark: '#995a1b',
    marks: combine(tufts('rgba(110,55,15,0.5)', 480, 8), blobs('rgba(170,70,20,0.3)', 80, 4, 9)),
  },
  {
    id: 'dunes', label: 'Sable doré', domain: 'land', alpha: 0.95, light: '#f0b35e', dark: '#c98443',
    marks: ripples('rgba(150,85,30,0.35)', 26),
  },
  {
    id: 'palesand', label: 'Sable clair', domain: 'land', alpha: 0.95, light: '#f6d6a2', dark: '#d2ae7e',
    marks: combine(blobs('rgba(140,110,75,0.35)', 900, 0.7, 1.8), ripples('rgba(160,125,85,0.25)', 14)),
  },
  {
    id: 'redsand', label: 'Sable rouge', domain: 'land', alpha: 0.95, light: '#dc7b4b', dark: '#a44c30',
    marks: combine(ripples('rgba(110,40,20,0.35)', 22), blobs('rgba(120,45,25,0.5)', 60, 2, 5)),
  },
  {
    id: 'arid', label: 'Terre aride', domain: 'land', alpha: 0.95, light: '#d0a56c', dark: '#97724b',
    marks: combine(cracks('rgba(95,65,35,0.5)', 110), tufts('rgba(110,95,40,0.45)', 60, 6)),
  },
  {
    id: 'snowvivid', label: 'Neige éclatante', domain: 'land', alpha: 0.95, light: '#f2f8fc', dark: '#bcd5e4',
    marks: wavelets('rgba(110,150,185,0.35)', 140, 1.5),
  },
  {
    id: 'ash', label: 'Roche volcanique', domain: 'land', alpha: 0.95, light: '#615e6a', dark: '#393a49',
    marks: combine(cracks('rgba(25,25,35,0.6)', 120), cracks('rgba(210,45,70,0.45)', 14, 1.8)),
  },
  {
    id: 'darkwood', label: 'Sol de forêt sombre', domain: 'land', alpha: 0.95, light: '#3d4957', dark: '#272f3c',
    marks: combine(blobs('rgba(15,20,28,0.4)', 220, 4, 10), tufts('rgba(90,110,120,0.35)', 160, 6)),
  },
  {
    id: 'tropical', label: 'Eaux turquoise', domain: 'sea', alpha: 0.95, light: '#5cc4d6', dark: '#3994b2',
    marks: wavelets('rgba(255,255,255,0.45)', 120, 1.8),
  },
  {
    id: 'abyss', label: 'Mer sombre', domain: 'sea', alpha: 0.95, light: '#4f6a80', dark: '#2e4357',
    marks: wavelets('rgba(170,195,210,0.3)', 90, 1.6),
  },

  // ---------- Style peint, teintes naturelles marbrées (ajoutées à la fin : les graines des tuiles existantes ne bougent pas) ----------
  {
    id: 'gravel', label: 'Gravier', domain: 'land', alpha: 0.95, light: '#bdb5a9', dark: '#958d80',
    marks: combine(mottle('235,228,215', 0.25, 30, 30, 80), blobs('rgba(95,85,72,0.35)', 700, 0.8, 2.4), blobs('rgba(245,240,230,0.35)', 300, 0.8, 1.8)),
  },
  {
    id: 'olivegrass', label: 'Prairie olive', domain: 'land', alpha: 0.95, light: '#a39c4c', dark: '#76722f',
    marks: combine(mottle('70,75,25', 0.3, 40, 25, 70), tufts('rgba(60,62,20,0.35)', 260, 6, 1.3)),
  },
  {
    id: 'patchygrass', label: 'Prairie pelée', domain: 'land', alpha: 0.95, light: '#9c9346', dark: '#6f6d30',
    marks: combine(mottle('190,120,60', 0.45, 35, 20, 60), mottle('120,140,50', 0.35, 25, 25, 70), tufts('rgba(55,60,20,0.35)', 220, 6, 1.3)),
  },
  {
    id: 'lime', label: 'Herbe tendre', domain: 'land', alpha: 0.95, light: '#b6cf4c', dark: '#8aab2f',
    marks: combine(mottle('215,230,110', 0.35, 30, 25, 70), mottle('90,130,30', 0.3, 30, 20, 60), tufts('rgba(80,115,25,0.35)', 240, 6, 1.3)),
  },
  {
    id: 'steppe', label: 'Steppe sombre', domain: 'land', alpha: 0.95, light: '#6e6a2b', dark: '#4e4b1c',
    marks: combine(mottle('40,40,15', 0.3, 35, 25, 70), tufts('rgba(140,135,60,0.3)', 200, 6, 1.3)),
  },
  {
    id: 'savanna', label: 'Savane', domain: 'land', alpha: 0.95, light: '#c8ab56', dark: '#a08439',
    marks: combine(mottle('110,85,30', 0.25, 35, 25, 70), tufts('rgba(115,85,30,0.35)', 260, 7, 1.3)),
  },
  {
    id: 'humus', label: 'Terre noire', domain: 'land', alpha: 0.95, light: '#55452a', dark: '#33281a',
    marks: combine(mottle('25,18,10', 0.35, 35, 20, 60), blobs('rgba(120,95,60,0.3)', 300, 0.8, 2)),
  },
  {
    id: 'dirt', label: 'Terre battue', domain: 'land', alpha: 0.95, light: '#9a7a48', dark: '#715630',
    marks: combine(mottle('70,50,25', 0.3, 35, 25, 70), blobs('rgba(60,42,20,0.3)', 400, 0.8, 2.2)),
  },
  {
    id: 'loam', label: 'Terre sableuse', domain: 'land', alpha: 0.95, light: '#c4a073', dark: '#9c7a52',
    marks: combine(mottle('230,200,150', 0.3, 30, 25, 70), blobs('rgba(100,75,45,0.3)', 600, 0.7, 1.8)),
  },
  {
    id: 'rubble', label: 'Rocaille', domain: 'land', alpha: 0.95, light: '#9c8b75', dark: '#76675a',
    marks: combine(mottle('60,50,42', 0.3, 35, 20, 60), blobs('rgba(200,185,160,0.35)', 250, 1, 3), cracks('rgba(60,50,40,0.3)', 30, 1.1)),
  },
  {
    id: 'khaki', label: 'Sable kaki', domain: 'land', alpha: 0.95, light: '#c5b574', dark: '#a8975a',
    marks: combine(mottle('230,215,150', 0.3, 30, 25, 70), blobs('rgba(110,95,50,0.3)', 700, 0.6, 1.6)),
  },
  {
    id: 'clay', label: 'Argile ocre', domain: 'land', alpha: 0.95, light: '#d38a30', dark: '#a7641c',
    marks: combine(mottle('120,60,15', 0.3, 35, 20, 65), cracks('rgba(110,55,15,0.3)', 40, 1.1)),
  },
  {
    id: 'orangesand', label: 'Sable orangé', domain: 'land', alpha: 0.95, light: '#e8a24a', dark: '#c27e31',
    marks: combine(mottle('250,200,120', 0.3, 30, 25, 70), blobs('rgba(140,80,25,0.3)', 800, 0.6, 1.6)),
  },
  {
    id: 'slate', label: 'Ardoise', domain: 'land', alpha: 0.95, light: '#6f776c', dark: '#4f574f',
    marks: combine(mottle('35,40,38', 0.3, 30, 25, 70), cracks('rgba(30,35,32,0.4)', 60, 1.2)),
  },
  {
    id: 'lichen', label: 'Lichen', domain: 'land', alpha: 0.95, light: '#949f96', dark: '#727e76',
    marks: combine(mottle('190,200,180', 0.3, 30, 20, 60), blobs('rgba(80,95,80,0.35)', 260, 1.5, 4)),
  },
  {
    id: 'blackrock', label: 'Roche noire marbrée', domain: 'land', alpha: 0.95, light: '#3f4c56', dark: '#1e262e',
    marks: combine(mottle('100,120,130', 0.3, 30, 20, 70), veins('rgba(150,170,180,0.35)', 50, 1.2), veins('rgba(10,14,18,0.5)', 40, 1.6)),
  },
  {
    id: 'jade', label: 'Herbe de jade', domain: 'land', alpha: 0.95, light: '#77ae86', dark: '#548b66',
    marks: combine(mottle('160,210,170', 0.3, 30, 25, 70), tufts('rgba(40,90,55,0.3)', 200, 6, 1.3)),
  },
  {
    id: 'coldsea', label: 'Mer froide', domain: 'sea', alpha: 0.95, light: '#2f4c55', dark: '#1b323a',
    marks: combine(mottle('70,105,115', 0.3, 30, 30, 80), wavelets('rgba(140,175,185,0.18)', 60, 1.4)),
  },
  {
    id: 'greysea', label: 'Eaux grises', domain: 'sea', alpha: 0.95, light: '#62848b', dark: '#46676e',
    marks: combine(mottle('150,180,185', 0.25, 30, 30, 80), wavelets('rgba(200,220,225,0.25)', 80, 1.4)),
  },
  {
    id: 'packice', label: 'Banquise', domain: 'sea', alpha: 0.95, light: '#e3eaec', dark: '#c2d0d5',
    marks: combine(mottle('255,255,255', 0.4, 30, 20, 60), cracks('rgba(120,150,165,0.35)', 50, 1.1)),
  },
  {
    id: 'glacier', label: 'Glace bleue', domain: 'sea', alpha: 0.95, light: '#acd6e8', dark: '#6eaccb',
    marks: combine(mottle('235,248,255', 0.4, 40, 15, 50), veins('rgba(255,255,255,0.5)', 50, 1.3), cracks('rgba(60,110,140,0.3)', 30, 1)),
  },
];

export const textureDef = (id: string) => TEXTURES.find((t) => t.id === id);

function createTile(def: TextureDef, seed: number): HTMLCanvasElement {
  const rand = mulberry32(seed);
  const octaves: [number, number][] = [[4, 0.45], [8, 0.3], [32, 0.15], [128, 0.1]];
  const layers = octaves.map(([p]) => periodicNoise(TILE, p, rand));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(TILE, TILE);
  const a = hex(def.light), b = hex(def.dark);
  for (let i = 0; i < TILE * TILE; i++) {
    let n = 0;
    for (let o = 0; o < octaves.length; o++) n += layers[o][i] * octaves[o][1];
    n = Math.min(1, Math.max(0, (n - 0.5) * 2 + 0.5));
    const grain = (rand() - 0.5) * 8;
    for (let c = 0; c < 3; c++) img.data[i * 4 + c] = a[c] + (b[c] - a[c]) * n + grain;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  def.marks(ctx, rand, TILE);
  return canvas;
}

const tiles = new Map<string, { canvas: HTMLCanvasElement; texture: Texture }>();

/** Tuile d'une texture (générée une seule fois). */
export function textureTile(id: string): { canvas: HTMLCanvasElement; texture: Texture } {
  let t = tiles.get(id);
  if (!t) {
    const def = textureDef(id)!;
    const canvas = createTile(def, 1000 + TEXTURES.indexOf(def) * 77);
    t = { canvas, texture: Texture.from(canvas) };
    tiles.set(id, t);
  }
  return t;
}
