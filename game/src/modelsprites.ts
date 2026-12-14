import { Texture } from "pixi.js";
import { DOGS } from "./dogmodel";
import { OUTFIT_BIT, Role, SKIER_HEADLAMP, SKIER_STRIDES, type Outfit } from "./skiermodel";
import { CarPart, TRAIN_SET } from "./train";

/** Map units per metre of the model, so a skier stands about as tall as the drawn figures did. */
export const UNITS_PER_METRE = 8;
/** How a model is baked: from the south, looking down `elevation` radians, at `scale` pixels per metre. */
export interface BakeView {
  elevation: number;
  scale: number;
  /** How much of a ski's length to show. */
  skiLength: number;
  /** Outline width in pixels. */
  outline: number;
  /**
   * Lay the ground out flat as the map does, with height drawn upwards, instead of seen from
   * `elevation`: a long model then lies along the line it follows on the map at any heading.
   */
  flatGround?: boolean;
}

/** The map's view, crisp at the closest zoom. Full-length skis would outreach the figure on the map. */
export const MAP_VIEW: BakeView = { elevation: (30 * Math.PI) / 180, scale: 24, skiLength: 0.55, outline: 2 };
/** Headings baked round the compass. */
export const HEADINGS = 16;
const OUTLINE: [number, number, number] = [29, 29, 34];
/** Sunlight on the figures, from the upper left as on the map: map axes x east, y south, z up. */
const LIGHT = (() => {
  const l = [-0.45, 0.35, 0.82];
  const n = Math.hypot(...l);
  return l.map((v) => v / n);
})();

export interface SkierLook {
  outfit: Outfit;
  jacket: number;
  hat: number;
}

/** One baked frame: the picture and where in it the model's origin on the ground is. */
export interface Baked {
  canvas: HTMLCanvasElement;
  footX: number;
  footY: number;
}

type RGB = [number, number, number];
const rgb = (n: number): RGB => [(n >> 16) & 255, (n >> 8) & 255, n & 255];

/** The skier facing `heading` (radians on the map, x east, y south) at one stride frame. */
export function bakeSkier(look: SkierLook, heading: number, frame: number, view: BakeView = MAP_VIEW): Baked {
  const m = SKIER_STRIDES[frame];
  const bit = OUTFIT_BIT[look.outfit];
  const [jacket, hat] = [rgb(look.jacket), rgb(look.hat)];
  const n = m.positions.length / 3;
  const isSki = new Uint8Array(n);
  for (let t = 0; t < m.roles.length; t++) {
    if (m.roles[t] === Role.SKI) {
      isSki[m.indices[t * 3]] = isSki[m.indices[t * 3 + 1]] = isSki[m.indices[t * 3 + 2]] = 1;
    }
  }
  const middle = [-1, 1].map((side) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      if (isSki[i] && Math.sign(m.positions[i * 3 + 1]) === side) {
        [lo, hi] = [Math.min(lo, m.positions[i * 3]), Math.max(hi, m.positions[i * 3])];
      }
    }
    return (lo + hi) / 2;
  });
  const positions = m.positions.slice();
  for (let i = 0; i < n; i++) {
    if (isSki[i]) {
      const mid = middle[positions[i * 3 + 1] > 0 ? 1 : 0];
      positions[i * 3] = mid + (positions[i * 3] - mid) * view.skiLength;
    }
  }
  return bakeMesh(positions, m.indices, (t) => {
    if (!(m.kinds[t] & bit)) {
      return null;
    }
    const role = m.roles[t];
    return role === Role.JACKET ? jacket
      : role === Role.HAT ? hat
      : role === Role.TROUSERS && look.outfit === "racer" ? jacket
      : [m.colours[t * 3], m.colours[t * 3 + 1], m.colours[t * 3 + 2]];
  }, heading, view);
}

/** Dog `dog` (Manu 0, Nanook 1) facing `heading` at one frame of the lope. */
export function bakeDog(dog: number, heading: number, frame: number, view: BakeView = MAP_VIEW): Baked {
  const coat = DOGS.coats[dog];
  return bakeMesh(DOGS.frames[frame], DOGS.indices, (t) => [coat[t * 3], coat[t * 3 + 1], coat[t * 3 + 2]], heading, view);
}

/** The map shows the train a little longer than life and much stouter, so it stands out along the line. */
export const TRAIN_MAP = { pxPerMetre: 0.84, stout: 2.2, supersample: 3 };
const TRAIN_VIEW: BakeView = { elevation: MAP_VIEW.elevation, scale: TRAIN_MAP.pxPerMetre * TRAIN_MAP.supersample, skiLength: 1, outline: 3, flatGround: true };
/** Headings baked round the compass for a carriage: a long one shows a coarser step as a kink in the line. */
const TRAIN_HEADINGS = 32;
const TRAIN_ROOF: RGB = [214, 58, 54];
const TRAIN_BELLOWS: RGB = [120, 122, 130];

/** Carriage `index` of the train facing `heading`, stretched across by TRAIN_MAP.stout. */
export function bakeCarriage(index: number, heading: number, view: BakeView = TRAIN_VIEW): Baked {
  const m = TRAIN_SET[index];
  const positions = m.positions.slice();
  for (let i = 0; i < positions.length; i += 3) {
    positions[i + 1] *= TRAIN_MAP.stout;
    positions[i + 2] *= TRAIN_MAP.stout;
  }
  return bakeMesh(positions, m.indices, (t) =>
    m.flags[t] & CarPart.ROOF ? TRAIN_ROOF : m.flags[t] & CarPart.BELLOWS ? TRAIN_BELLOWS : [m.colours[t * 3], m.colours[t * 3 + 1], m.colours[t * 3 + 2]], heading, view);
}

/**
 * A model (metres, x forward, y left, z up) facing `heading` as seen from `view`, in two tones with
 * an outline. `colourOf` gives a triangle's colour, or null to leave it out.
 */
function bakeMesh(positions: Float32Array, indices: Uint16Array, colourOf: (t: number) => RGB | null, heading: number, view: BakeView): Baked {
  const [ux, uy] = [Math.cos(heading), Math.sin(heading)];
  const [lx, ly] = [uy, -ux];
  const [ce, se] = [Math.cos(view.elevation), Math.sin(view.elevation)];
  const px = view.scale;
  const n = positions.length / 3;
  // Model to the map, then to the picture: x right, y down, and depth towards the viewer.
  const world = new Float32Array(n * 3);
  const screen = new Float32Array(n * 3);
  let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const [a, b, z] = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    const [wx, wy] = [ux * a + lx * b, uy * a + ly * b];
    world.set([wx, wy, z], i * 3);
    // The viewer looks along (0, ce, se), or (0, ce, 1) over flat ground: points along that line share a pixel.
    const [sx, sy, d] = view.flatGround ? [wx * px, (wy - z * ce) * px, wy * ce + z] : [wx * px, (wy * se - z * ce) * px, wy * ce + z * se];
    screen.set([sx, sy, d], i * 3);
    [minX, maxX, minY, maxY] = [Math.min(minX, sx), Math.max(maxX, sx), Math.min(minY, sy), Math.max(maxY, sy)];
  }
  const pad = view.outline + 1;
  const [ox, oy] = [Math.floor(minX) - pad, Math.floor(minY) - pad];
  const W = Math.ceil(maxX) + pad - ox;
  const H = Math.ceil(maxY) + pad - oy;
  const depth = new Float32Array(W * H).fill(-Infinity);
  const pixels = new Uint8ClampedArray(W * H * 4);

  for (let t = 0; t < indices.length / 3; t++) {
    const base = colourOf(t);
    if (!base) {
      continue;
    }
    const [i0, i1, i2] = [indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2]];
    const p = (i: number) => [world[i * 3], world[i * 3 + 1], world[i * 3 + 2]];
    const [a, b, c] = [p(i0), p(i1), p(i2)];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    // The map's axes (east, south, up) turn the other way from the model's, so the outward normal is e2 × e1.
    const nx = e2[1] * e1[2] - e2[2] * e1[1];
    const ny = e2[2] * e1[0] - e2[0] * e1[2];
    const nz = e2[0] * e1[1] - e2[1] * e1[0];
    const len = Math.hypot(nx, ny, nz) || 1;
    // Facing away from a viewer to the south and above.
    if ((ny * ce + nz * (view.flatGround ? 1 : se)) / len < -0.02) {
      continue;
    }
    const lit = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / len;
    // Two tones, lit and shaded, like the rest of the map.
    const k = lit > 0.25 ? 1 : 0.74;
    const col = [base[0] * k, base[1] * k, base[2] * k];

    const s = (i: number) => [screen[i * 3] - ox, screen[i * 3 + 1] - oy, screen[i * 3 + 2]];
    const [pa, pb, pc] = [s(i0), s(i1), s(i2)];
    const area = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pc[0] - pa[0]) * (pb[1] - pa[1]);
    if (Math.abs(area) < 1e-9) {
      continue;
    }
    const x0 = Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0])));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0])));
    const y0 = Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1])));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1])));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const w0 = ((pb[0] - px) * (pc[1] - py) - (pc[0] - px) * (pb[1] - py)) / area;
        const w1 = ((pc[0] - px) * (pa[1] - py) - (pa[0] - px) * (pc[1] - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) {
          continue;
        }
        const d = w0 * pa[2] + w1 * pb[2] + w2 * pc[2];
        const i = y * W + x;
        if (d > depth[i]) {
          depth[i] = d;
          pixels.set([col[0], col[1], col[2], 255], i * 4);
        }
      }
    }
  }

  // A dark outline round the figure.
  const filled = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && pixels[(y * W + x) * 4 + 3] === 255;
  const reach = view.outline + 0.5;
  const ring: [number, number][] = [];
  for (let dy = -view.outline; dy <= view.outline; dy++) {
    for (let dx = -view.outline; dx <= view.outline; dx++) {
      if ((dx || dy) && Math.hypot(dx, dy) <= reach) {
        ring.push([dx, dy]);
      }
    }
  }
  const rim: number[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!filled(x, y) && ring.some(([dx, dy]) => filled(x + dx, y + dy))) {
        rim.push(y * W + x);
      }
    }
  }
  for (const i of rim) {
    pixels.set([...OUTLINE, 255], i * 4);
  }

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  canvas.getContext("2d")!.putImageData(new ImageData(pixels, W, H), 0, 0);
  return { canvas, footX: -ox, footY: -oy };
}

type Sprite = { texture: Texture; footX: number; footY: number };
const baked = new Map<string, Sprite>();
const compass = (heading: number, steps = HEADINGS) => ((Math.round((heading / (Math.PI * 2)) * steps) % steps) + steps) % steps;

/** A baked frame, made the first time it is asked for and shared after that. */
function cached(key: string, bake: () => Baked): Sprite {
  let sprite = baked.get(key);
  if (!sprite) {
    const b = bake();
    sprite = { texture: Texture.from(b.canvas), footX: b.footX, footY: b.footY };
    baked.set(key, sprite);
  }
  return sprite;
}

/** The skier's map sprite nearest a heading and stride phase. */
export function skierFrame(look: SkierLook, heading: number, stride: number): Sprite {
  const h = compass(heading);
  const s = Math.sin(stride);
  const f = s > 0.45 ? 0 : s < -0.45 ? 2 : 1;
  return cached(`skier/${look.outfit}/${look.jacket}/${look.hat}/${h}/${f}`, () => bakeSkier(look, (h / HEADINGS) * Math.PI * 2, f));
}

/** A dog's map sprite nearest a heading and gait phase, in strides. */
export function dogFrame(dog: number, heading: number, phase: number): Sprite {
  const h = compass(heading);
  const n = DOGS.frames.length;
  const f = ((Math.floor(phase * n) % n) + n) % n;
  return cached(`dog/${dog}/${h}/${f}`, () => bakeDog(dog, (h / HEADINGS) * Math.PI * 2, f));
}

/**
 * Carriage `index`'s map sprite nearest a heading, and the turn that is left over, small enough to
 * make up by turning the sprite.
 */
export function carriageFrame(index: number, heading: number): Sprite & { turn: number } {
  const h = compass(heading, TRAIN_HEADINGS);
  const baked = (h / TRAIN_HEADINGS) * Math.PI * 2;
  const turn = Math.atan2(Math.sin(heading - baked), Math.cos(heading - baked));
  return { ...cached(`carriage/${index}/${h}`, () => bakeCarriage(index, baked)), turn };
}

/** Where a point on a model facing `heading` shows on the map, in map units from its origin before the model's scale. */
export function mapOffset([a, b, z]: readonly [number, number, number], heading: number): [number, number] {
  const [ux, uy] = [Math.cos(heading), Math.sin(heading)];
  const [wx, wy] = [ux * a + uy * b, uy * a - ux * b];
  const e = MAP_VIEW.elevation;
  return [wx * UNITS_PER_METRE, (wy * Math.sin(e) - z * Math.cos(e)) * UNITS_PER_METRE];
}

/** Where a skier facing `heading` wears the headlamp. */
export const headlampOffset = (heading: number) => mapOffset(SKIER_HEADLAMP, heading);
