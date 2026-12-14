import { buildingLook, houseAt, wallHeight } from "./buildings";
import { lampFoot, MAIN_POLE, streetLamps, VILLAGE_POLE } from "./lights";
import { GameMap } from "./map";
import { CHUNK, ChunkDrawing, housePosition, PX, SHADOW_SCALE } from "./render";
import { Sun } from "./sun";
import { Flag } from "./terrain";

/** Snow in the shade: the colour the shadow layer lays over the map, at the strength main gives it. */
const SHADE: [number, number, number] = [30, 48, 104];
/** Things on the map are drawn about this much taller than they stand, so their shadows are shortened by it. */
const TRUE_HEIGHT = 0.6;
/** Longest shadow, as a multiple of what casts it: the winter sun is low enough to lay them across the map. */
const LONGEST = 3.5;
/** How far, in tiles, a shadow can reach into a chunk from something standing outside it. */
const REACH = 3;
/** Sine of the sun's height below which slopes are shaded as if it stood this high. */
const LOW_SUN = 0.25;
/** How far, in tiles, to look towards the sun for a hill that shades a tile. */
const HORIZON = 160;

export interface ShadowOptions {
  /** The highest ground on the map, in metres: no hill casts a shadow from higher. */
  highest: number;
}

type Pt = [number, number];

/**
 * The shadows the sun casts on one chunk, at SHADOW_SCALE: hills shading the ground behind them,
 * slopes turned away from the sun, and the shadows of trees, houses, buildings and lamp posts.
 * One colour throughout, its alpha how deep the shade is, so overlapping shadows do not add up.
 */
export function renderShadows(map: GameMap, cx: number, cy: number, sun: Sun, chunk: ChunkDrawing, opts: ShadowOptions): HTMLCanvasElement {
  const tx0 = cx * CHUNK;
  const ty0 = cy * CHUNK;
  const tw = Math.min(CHUNK, map.width - tx0);
  const th = Math.min(CHUNK, map.height - ty0);
  const W = Math.ceil(tw * PX * SHADOW_SCALE);
  const H = Math.ceil(th * PX * SHADOW_SCALE);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  if (sun.altitude <= 0) {
    return canvas;
  }
  const alpha = new Uint8Array(W * H);
  const away: Pt = [-Math.sin(sun.azimuth), Math.cos(sun.azimuth)];
  const stretch = Math.min(LONGEST, 1 / Math.tan(sun.altitude)) * TRUE_HEIGHT;
  const ox = tx0 * PX;
  const oy = ty0 * PX;
  const r = new Raster(alpha, W, H, ox, oy);

  for (const [x, y, w, h] of chunk.trees) {
    const len = h * stretch;
    const px = -away[1] * w * 0.4;
    const py = away[0] * w * 0.4;
    r.at(0, x + px, y + py);
    r.at(1, x + away[0] * len, y + away[1] * len);
    r.at(2, x - px, y - py);
    r.convex(3);
  }
  const sx = away[0] * stretch;
  const sy = away[1] * stretch;
  /** A footprint and the ground its walls shade, swept away from the sun by its height. */
  const block = (pts: Pt[], h: number, convex: boolean) => {
    const [dx, dy] = [sx * h, sy * h];
    if (convex) {
      pts.forEach(([x, y], i) => r.at(i, x, y));
      r.convex(pts.length);
    } else {
      r.polygon(pts);
    }
    for (let i = 0; i < pts.length; i++) {
      const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
      r.at(0, a[0], a[1]);
      r.at(1, b[0], b[1]);
      r.at(2, b[0] + dx, b[1] + dy);
      r.at(3, a[0] + dx, a[1] + dy);
      r.convex(4);
    }
  };
  const [x0, y0, x1, y1] = [(tx0 - REACH) * PX, (ty0 - REACH) * PX, (tx0 + tw + REACH) * PX, (ty0 + th + REACH) * PX];
  const near = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  for (const house of housesOf(map)) {
    if (near(house.pts[0][0], house.pts[0][1])) {
      block(house.pts, house.height, true);
    }
  }
  for (const b of map.buildings) {
    const pts = b.pts.map(([x, y]): Pt => [x * PX, y * PX]);
    if (pts.some(([x, y]) => near(x, y))) {
      block(pts, wallHeight(buildingLook(b).floors) + (b.roof === "gabled" ? 4 : 0), false);
    }
  }
  for (const l of streetLamps(map)) {
    const { x, y } = lampFoot(l, PX);
    if (near(x, y)) {
      const len = (l.main ? MAIN_POLE : VILLAGE_POLE) * stretch;
      const [px, py] = [-away[1] * 0.7, away[0] * 0.7];
      const [ex, ey] = [x + away[0] * len, y + away[1] * len];
      r.at(0, x + px, y + py);
      r.at(1, ex + px, ey + py);
      r.at(2, ex - px, ey - py);
      r.at(3, x - px, y - py);
      r.convex(4);
    }
  }

  // Shadows on the ground go behind what stands in front of them.
  for (let i = 0; i < alpha.length; i++) {
    if (chunk.cover[i]) {
      alpha[i] = 0;
    }
  }

  const gw = tw + 2;
  const shade = groundShade(map, tx0 - 1, ty0 - 1, gw, th + 2, sun, opts.highest);
  const img = new ImageData(W, H);
  const d = img.data;
  const perTile = 1 / (PX * SHADOW_SCALE);
  for (let j = 0; j < H; j++) {
    // Tile centres sit half a tile in; the field starts a tile before the chunk.
    const fy = (j + 0.5) * perTile + 0.5;
    const gy = Math.floor(fy);
    const ky = fy - gy;
    for (let i = 0; i < W; i++) {
      const fx = (i + 0.5) * perTile + 0.5;
      const gx = Math.floor(fx);
      const kx = fx - gx;
      const g = gy * gw + gx;
      const top = shade[g] + (shade[g + 1] - shade[g]) * kx;
      const bottom = shade[g + gw] + (shade[g + gw + 1] - shade[g + gw]) * kx;
      const o = (j * W + i) * 4;
      d[o] = SHADE[0];
      d[o + 1] = SHADE[1];
      d[o + 2] = SHADE[2];
      d[o + 3] = Math.max(alpha[j * W + i] * 255, (top + (bottom - top) * ky) * 255);
    }
  }
  canvas.getContext("2d")!.putImageData(img, 0, 0);
  return canvas;
}

/** Marks the pixels of polygons given in map pixels, in a buffer at SHADOW_SCALE, by rows through pixel centres. */
class Raster {
  private readonly xs = new Float64Array(8);
  private readonly ys = new Float64Array(8);
  private readonly cross: number[] = [];

  constructor(
    private readonly out: Uint8Array,
    private readonly w: number,
    private readonly h: number,
    private readonly ox: number,
    private readonly oy: number,
  ) {}

  /** Set corner i of the next convex polygon. */
  at(i: number, x: number, y: number) {
    this.xs[i] = (x - this.ox) * SHADOW_SCALE;
    this.ys[i] = (y - this.oy) * SHADOW_SCALE;
  }

  /** Fill the convex polygon of the first n corners set. */
  convex(n: number) {
    const { xs, ys, out, w } = this;
    let minY = ys[0];
    let maxY = ys[0];
    for (let k = 1; k < n; k++) {
      minY = Math.min(minY, ys[k]);
      maxY = Math.max(maxY, ys[k]);
    }
    const j0 = Math.max(0, Math.ceil(minY - 0.5));
    const j1 = Math.min(this.h - 1, Math.floor(maxY - 0.5));
    for (let j = j0; j <= j1; j++) {
      const y = j + 0.5;
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k < n; k++) {
        const k1 = k + 1 === n ? 0 : k + 1;
        const ay = ys[k];
        const by = ys[k1];
        if (ay <= y !== by <= y) {
          const x = xs[k] + ((y - ay) / (by - ay)) * (xs[k1] - xs[k]);
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
      }
      const i0 = Math.max(0, Math.ceil(lo - 0.5));
      const i1 = Math.min(w - 1, Math.floor(hi - 0.5));
      if (i1 >= i0) {
        out.fill(1, j * w + i0, j * w + i1 + 1);
      }
    }
  }

  /** Fill any simple polygon. */
  polygon(pts: Pt[]) {
    const p = pts.map(([x, y]): Pt => [(x - this.ox) * SHADOW_SCALE, (y - this.oy) * SHADOW_SCALE]);
    const minY = Math.min(...p.map((q) => q[1]));
    const maxY = Math.max(...p.map((q) => q[1]));
    const j0 = Math.max(0, Math.ceil(minY - 0.5));
    const j1 = Math.min(this.h - 1, Math.floor(maxY - 0.5));
    const cross = this.cross;
    for (let j = j0; j <= j1; j++) {
      const y = j + 0.5;
      cross.length = 0;
      for (let k = 0; k < p.length; k++) {
        const [ax, ay] = p[k];
        const [bx, by] = p[(k + 1) % p.length];
        if (ay <= y !== by <= y) {
          cross.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
        }
      }
      cross.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cross.length; k += 2) {
        const i0 = Math.max(0, Math.ceil(cross[k] - 0.5));
        const i1 = Math.min(this.w - 1, Math.floor(cross[k + 1] - 0.5));
        if (i1 >= i0) {
          this.out.fill(1, j * this.w + i0, j * this.w + i1 + 1);
        }
      }
    }
  }
}

const housesByMap = new WeakMap<GameMap, { pts: Pt[]; height: number }[]>();

/** Every house's footprint in map pixels and how tall it stands to the middle of its roof; worked out once a map. */
function housesOf(map: GameMap): { pts: Pt[]; height: number }[] {
  let houses = housesByMap.get(map);
  if (!houses) {
    houses = [];
    for (let ty = 0; ty < map.height; ty++) {
      for (let tx = 0; tx < map.width; tx++) {
        if (map.has(tx, ty, Flag.Building) && !map.has(tx, ty, Flag.Road | Flag.LargeBuilding)) {
          const at = housePosition(tx, ty);
          const house = houseAt(tx, ty, at.x, at.y);
          houses.push({ pts: house.footprint.pts, height: (house.look.height ?? 0) + (house.look.ridge ?? 0) * 0.6 });
        }
      }
    }
    housesByMap.set(map, houses);
  }
  return houses;
}

/**
 * How shaded each tile of a rectangle is, 0 to 1: in the shadow of higher ground between it and
 * the sun, or on a slope turned away from the sun.
 */
function groundShade(map: GameMap, x0: number, y0: number, w: number, h: number, sun: Sun, highest: number): Float32Array {
  const out = new Float32Array(w * h);
  const tile = map.tileSize;
  const toSun = [Math.sin(sun.azimuth), -Math.cos(sun.azimuth)];
  const rise = Math.tan(sun.altitude) * tile;
  const s = [Math.cos(sun.altitude) * toSun[0], Math.cos(sun.altitude) * toSun[1], Math.sin(sun.altitude)];
  const { width, height, elevation } = map;
  const elev = (x: number, y: number) => elevation[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = x0 + i;
      const y = y0 + j;
      const e0 = elev(x, y);
      let cast = 0;
      for (let d = 1; d < HORIZON && e0 + d * rise < highest; d++) {
        const sx = Math.round(x + toSun[0] * d);
        const sy = Math.round(y + toSun[1] * d);
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) {
          break;
        }
        // Bumps of a metre or two cast nothing, and a few metres of soft edge keep a ridge's shadow from ending in a step.
        cast = Math.max(cast, Math.min(1, (elevation[sy * width + sx] - (e0 + d * rise) - 2) / 6));
        if (cast >= 1) {
          break;
        }
      }
      const gx = (elev(x + 1, y) - elev(x - 1, y)) / (2 * tile);
      const gy = (elev(x, y + 1) - elev(x, y - 1)) / (2 * tile);
      const facing = (-gx * s[0] - gy * s[1] + s[2]) / Math.hypot(gx, gy, 1);
      // Against a sun higher than about 15° slopes shade as they turn from it; under a lower sun
      // all the ground lies dim and only slopes turned well away go dark, so small bumps do not show.
      const turned = Math.min(1, Math.max(0, 1 - facing / Math.max(s[2], LOW_SUN))) * 0.85;
      out[j * w + i] = Math.max(cast, turned);
    }
  }
  return out;
}
