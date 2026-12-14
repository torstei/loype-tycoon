import { GameMap } from "./map";
import { hash } from "./render";
import { Flag, Terrain } from "./terrain";
import { Part, SNOWCAT, SNOWCAT_CAB, SNOWCAT_DASH, SNOWCAT_LIGHTS, SNOWCAT_SEAT, SNOWCAT_WINDOWS, type Vec3 } from "./snowcat";
import { DOG_COLLAR, DOG_LEAD, DOG_SPACING, DOG_TAIL, DOGS, dogFrame } from "./dogmodel";
import { buildingLook } from "./buildings";
import { Bough, SPRUCE, SPRUCE_FAR } from "./spruce";
import { RAIL_HEIGHT, CarPart, TRAIN_LIGHTS, TRAIN_SET } from "./train";
import { OUTFIT_BIT, Role, SKIER_BELT, SKIER_HEADLAMP, SKIJORER, strideFrame, type Outfit } from "./skiermodel";
import { Condition, TrackNetwork } from "./tracks";

/** What a ground-level photo shows: where the camera stands, what it looks at, and the light. */
/** Someone or something drawn in the picture, at a position in tile units. */
export interface Figure {
  kind: "skier" | "skijorer" | "snowcat" | "moose" | "train";
  x: number;
  y: number;
  colour?: number;
  cars?: [number, number, number][];
  /** The way a snowcat or skier faces, in radians on the map (x east, y south). */
  heading?: number;
  /** A skier's hat, kind and phase of the stride, as on the map. */
  hat?: number;
  outfit?: Outfit;
  stride?: number;
  /** How far the skijorer's dogs are through their stride, in strides. */
  gait?: number;
}

export interface GroundShot {
  map: GameMap;
  tracks: TrackNetwork;
  /** Camera and the point it looks at, in tile units. */
  camera: [number, number];
  target: [number, number];
  /** 0 at night … 1 in full daylight. */
  daylight: number;
  hour: number;
  snowing: boolean;
  /** How the track looks where it is: grooves crisp, worn, icy or snowed in. */
  condition: (x: number, y: number) => Condition;
  /** A train is placed by its middle carriage; cars gives each carriage's middle and heading, the leading one first and facing the way it goes. */
  subject?: Figure;
  /** Others in the picture who are not what it is about, such as skiers out on the track. */
  others?: Figure[];
  /** Camera height above the ground in metres: a skier's eyes unless a driver's seat says otherwise. */
  eye?: number;
  /** Seen from a driver's seat: the frame, wiper and dashboard of the cab round the picture. */
  /** heading: the way a snowcat faces, which its cab turns with when the driver looks about. */
  cab?: { kind: "train" | "snowcat"; window: "front" | "left" | "right"; heading?: number };
  /** Coloured Christmas lights on a house tile. */
  festive?: [number, number];
  /** A photo taken to show off the weather: facing the sun, with rays and a lens flare. */
  brag?: boolean;
  /** Telephoto: 2 shows things twice the size, in a narrower view. */
  zoom?: number;
  /** Look up (positive) or down from the automatic framing, in radians. */
  tilt?: number;
  /** Street lamps in tile units, for night shots. */
  lamps: [number, number][];
  seed: number;
}

/** Where the winter sun stands at an hour, as a direction on the map (x east, y south). */
export function sunDirection(hour: number): [number, number] {
  const az = ((hour - 12.5) * 15 * Math.PI) / 180;
  return [-Math.sin(az), Math.cos(az)];
}

const W = 480;
const H = 300;
const FOV = (64 * Math.PI) / 180;
const BASE_FOCAL = W / 2 / Math.tan(FOV / 2);
const BASE_HORIZON = H * 0.44;
/** Where in the frame a subject's middle goes, from the top. */
const SUBJECT_LINE = H * 0.62;
const EYE = 1.7;
const TILE = 25;
const MAX_DIST = 5000;
const TREE_RANGE = 420;
/** Metres kept clear of trees round the camera, and either side of the line to the subject. */
const CLEAR_AROUND_CAMERA = 10;
const CLEAR_SIGHTLINE = 7;
/** A spruce's branches reach this share of its height out from the trunk. */
const CANOPY = 0.3;
/** Metres between the edge of a track or road and the tips of the nearest branches. */
const VERGE = 0.8;
/** Trees that would have to be smaller than this to keep off the track are left out. */
const MIN_TREE = 4;
const TALLEST_TREE = 22;
/** How far round a line its segments are looked up: as far as the tallest tree's branches reach, and the line's own width. */
const LINE_PAD = TALLEST_TREE * CANOPY + 6;
const HOUSE_RANGE = 900;
/** Trees taller than this in pixels are drawn with every branch. */
const FINE_TREE = 40;
const NEAR = 0.4;

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const hex = (n: number): RGB => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  len: number;
  kind: "track" | "road" | "forest_road" | "rail";
  /** Track condition at the segment, for how the grooves look. */
  look?: Condition;
}

/** A simple polygon cut into triangles, for a flat roof over any footprint. */
function earClip(pts: [number, number][]): [number, number][][] {
  const ring = [...pts];
  const area = ring.reduce((s, p, i) => s + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0);
  const turn = (a: [number, number], b: [number, number], c: [number, number]) => ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * Math.sign(area);
  const inside = (p: [number, number], a: [number, number], b: [number, number], c: [number, number]) => turn(a, b, p) > 0 && turn(b, c, p) > 0 && turn(c, a, p) > 0;
  const out: [number, number][][] = [];
  while (ring.length > 3) {
    const n = ring.length;
    const ear = ring.findIndex((b, i) => {
      const [a, c] = [ring[(i + n - 1) % n], ring[(i + 1) % n]];
      return turn(a, b, c) > 0 && !ring.some((p) => p !== a && p !== b && p !== c && inside(p, a, b, c));
    });
    // A footprint that twists back on itself has no ear left: cut off any corner and carry on.
    const i = ear < 0 ? 0 : ear;
    out.push([ring[(i + n - 1) % n], ring[i], ring[(i + 1) % n]]);
    ring.splice(i, 1);
  }
  out.push(ring);
  return out;
}

/** Render a ground-level snapshot of the game world; a small software renderer with a depth buffer. */
export function groundPhoto(shot: GroundShot): HTMLCanvasElement {
  const FOCAL = BASE_FOCAL * (shot.zoom ?? 1);
  const { map } = shot;
  const cx = shot.camera[0] * TILE;
  const cy = shot.camera[1] * TILE;
  let fx = shot.target[0] * TILE - cx;
  let fy = shot.target[1] * TILE - cy;
  const fl = Math.hypot(fx, fy) || 1;
  fx /= fl;
  fy /= fl;
  // Map y runs south, so turning the forward vector a quarter clockwise points right.
  const rx = -fy;
  const ry = fx;

  const elevAt = (mx: number, my: number): number => {
    const tx = Math.min(map.width - 1.001, Math.max(0, mx / TILE - 0.5));
    const ty = Math.min(map.height - 1.001, Math.max(0, my / TILE - 0.5));
    const x0 = Math.floor(tx);
    const y0 = Math.floor(ty);
    const u = tx - x0;
    const v = ty - y0;
    const e = (x: number, y: number) => map.elevation[map.index(x, y)];
    return (e(x0, y0) * (1 - u) + e(x0 + 1, y0) * u) * (1 - v) + (e(x0, y0 + 1) * (1 - u) + e(x0 + 1, y0 + 1) * u) * v;
  };
  /** Height and its slope east and south at a point, from the same bilinear cell. */
  const surface = (mx: number, my: number): [number, number, number] => {
    const tx = Math.min(map.width - 1.001, Math.max(0, mx / TILE - 0.5));
    const ty = Math.min(map.height - 1.001, Math.max(0, my / TILE - 0.5));
    const x0 = Math.floor(tx);
    const y0 = Math.floor(ty);
    const u = tx - x0;
    const v = ty - y0;
    const i = map.index(x0, y0);
    const e00 = map.elevation[i];
    const e10 = map.elevation[i + 1];
    const e01 = map.elevation[i + map.width];
    const e11 = map.elevation[i + map.width + 1];
    const h = (e00 * (1 - u) + e10 * u) * (1 - v) + (e01 * (1 - u) + e11 * u) * v;
    const gx = ((e10 - e00) * (1 - v) + (e11 - e01) * v) / TILE;
    const gy = ((e01 - e00) * (1 - u) + (e11 - e10) * u) / TILE;
    return [h, gx, gy];
  };
  const eye = elevAt(cx, cy) + (shot.eye ?? EYE);
  // Tilt towards the subject, so it stays in frame from above or below, and zoomed in.
  const subjectDist = shot.subject ? Math.hypot(shot.subject.x * TILE - cx, shot.subject.y * TILE - cy) : 0;
  const framed = shot.subject && subjectDist > 1
    ? SUBJECT_LINE + ((elevAt(shot.subject.x * TILE, shot.subject.y * TILE) + 1 - eye) / subjectDist) * FOCAL
    : BASE_HORIZON;
  const HORIZON = Math.max(-H * 1.5, Math.min(H * 2.5, framed + Math.tan(shot.tilt ?? 0) * FOCAL));

  // Light: a low winter sun from the south at midday, a blue night, warm at dusk.
  const dl = clamp01(shot.daylight);
  const az = ((shot.hour - 12.5) * 15 * Math.PI) / 180;
  const alt = (Math.max(0.05, dl) * 14 * Math.PI) / 180;
  const sun = { x: -Math.sin(az) * Math.cos(alt), y: Math.cos(az) * Math.cos(alt), z: Math.sin(alt) };
  const overcast = shot.snowing ? 1 : 0;
  const dusk = clamp01(1 - Math.abs(dl - 0.35) / 0.3);
  const night = clamp01(1 - dl / 0.25);
  let skyTop: RGB = mix([90, 138, 206], [150, 160, 175], overcast);
  let skyLow: RGB = mix([214, 228, 240], [196, 202, 210], overcast);
  skyTop = mix(skyTop, [70, 84, 140], dusk * (1 - overcast));
  skyLow = mix(skyLow, [244, 178, 140], dusk * (1 - overcast));
  skyTop = mix(skyTop, [6, 12, 30], night);
  skyLow = mix(skyLow, [28, 42, 76], night);
  const fogColour = skyLow;
  const fogRange = shot.snowing ? 700 : 2600;
  const brightness = 0.25 + 0.75 * dl;
  const lit: RGB = mix(mix([255, 252, 246], [244, 214, 196], dusk), [190, 205, 235], night);
  const shade: RGB = mix([168, 186, 216], [120, 132, 168], night);

  const data = new Uint8ClampedArray(W * H * 4);
  const depth = new Float32Array(W * H).fill(Infinity);
  const put = (i: number, c: RGB) => {
    data[i * 4] = c[0];
    data[i * 4 + 1] = c[1];
    data[i * 4 + 2] = c[2];
    data[i * 4 + 3] = 255;
  };
  const fog = (c: RGB, d: number): RGB => mix(c, fogColour, 1 - Math.exp(-d / fogRange));

  // Sky, with stars on a clear night.
  for (let y = 0; y < H; y++) {
    const c = mix(skyTop, skyLow, clamp01(y / HORIZON) ** 1.5);
    for (let x = 0; x < W; x++) {
      put(y * W + x, c);
    }
  }
  if (night > 0.5 && !shot.snowing) {
    for (let i = 0; i < 160; i++) {
      const x = Math.floor(hash(i, shot.seed, 11) * W);
      const y = Math.floor(hash(i, shot.seed, 12) * HORIZON);
      const b = 120 + hash(i, shot.seed, 13) * 135;
      put(y * W + x, [b, b, b * 1.05]);
    }
  }
  const sunScreen = (() => {
    const z = sun.x * fx + sun.y * fy;
    const x = sun.x * rx + sun.y * ry;
    return z > 0.1 ? { x: W / 2 + (x / z) * FOCAL, y: HORIZON - (sun.z / z) * FOCAL } : null;
  })();
  const showSun = !!sunScreen && dl > 0.4 && !shot.snowing;
  if (sunScreen && showSun) {
    const halo = shot.brag ? 70 : 40;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const d = Math.hypot(x - sunScreen.x, y - sunScreen.y);
        const ray = shot.brag ? Math.max(0, Math.cos(Math.atan2(y - sunScreen.y, x - sunScreen.x) * 8)) ** 6 * Math.exp(-d / 110) * 0.35 : 0;
        const glow = Math.exp(-d / halo) * 0.6 + (d < 7 ? 1 : 0) + ray;
        if (glow > 0.01) {
          const i = (y * W + x) * 4;
          data[i] = Math.min(255, data[i] + 255 * glow);
          data[i + 1] = Math.min(255, data[i + 1] + 235 * glow);
          data[i + 2] = Math.min(255, data[i + 2] + 190 * glow);
        }
      }
    }
  }

  // Lines near the camera: track, roads and railway, bucketed by tile for quick lookups.
  const reach = Math.ceil(TREE_RANGE / TILE) + 2;
  const ctx0 = Math.floor(shot.camera[0]);
  const cty0 = Math.floor(shot.camera[1]);
  const buckets = new Map<number, Segment[]>();
  const addSegment = (s: Segment, pad: number) => {
    const x0 = Math.floor((Math.min(s.ax, s.bx) - pad) / TILE);
    const x1 = Math.floor((Math.max(s.ax, s.bx) + pad) / TILE);
    const y0 = Math.floor((Math.min(s.ay, s.by) - pad) / TILE);
    const y1 = Math.floor((Math.max(s.ay, s.by) + pad) / TILE);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const k = y * 100000 + x;
        const list = buckets.get(k);
        if (list) {
          list.push(s);
        } else {
          buckets.set(k, [s]);
        }
      }
    }
  };
  for (let y = cty0 - reach; y <= cty0 + reach; y++) {
    for (let x = ctx0 - reach; x <= ctx0 + reach; x++) {
      if (!map.inside(x, y) || !shot.tracks.has(x, y)) {
        continue;
      }
      for (const [nx, ny] of shot.tracks.neighbours(x, y)) {
        if (ny * 100000 + nx > y * 100000 + x) {
          const [ax, ay, bx, by] = [(x + 0.5) * TILE, (y + 0.5) * TILE, (nx + 0.5) * TILE, (ny + 0.5) * TILE];
          addSegment({ ax, ay, bx, by, len: Math.hypot(bx - ax, by - ay), kind: "track", look: shot.condition(x, y) }, LINE_PAD);
        }
      }
    }
  }
  const near = (px: number, py: number) => Math.abs(px - shot.camera[0]) < reach && Math.abs(py - shot.camera[1]) < reach;
  for (const line of map.lines) {
    if (line.kind !== "road" && line.kind !== "forest_road" && line.kind !== "rail") {
      continue;
    }
    for (let i = 1; i < line.pts.length; i++) {
      const [a, b] = [line.pts[i - 1], line.pts[i]];
      if (!near(a[0], a[1]) && !near(b[0], b[1])) {
        continue;
      }
      const [ax, ay, bx, by] = [a[0] * TILE, a[1] * TILE, b[0] * TILE, b[1] * TILE];
      addSegment({ ax, ay, bx, by, len: Math.hypot(bx - ax, by - ay), kind: line.kind }, LINE_PAD);
    }
  }
  /** The nearest line at a point, with the signed distance across it and the distance along it. */
  const lineAt = (mx: number, my: number): { s: Segment; across: number; along: number; end: boolean } | null => {
    const list = buckets.get(Math.floor(my / TILE) * 100000 + Math.floor(mx / TILE));
    if (!list) {
      return null;
    }
    let best: { s: Segment; across: number; along: number; end: boolean } | null = null;
    for (const s of list) {
      const dx = (s.bx - s.ax) / s.len;
      const dy = (s.by - s.ay) / s.len;
      const raw = (mx - s.ax) * dx + (my - s.ay) * dy;
      const t = Math.max(0, Math.min(s.len, raw));
      const px = s.ax + dx * t;
      const py = s.ay + dy * t;
      const across = (mx - px) * -dy + (my - py) * dx;
      const d = Math.hypot(mx - px, my - py);
      // The track wins where it crosses a road: that is what the photo is about.
      const rank = d - (s.kind === "track" ? 1 : 0);
      if (!best || rank < Math.abs(best.across) - (best.s.kind === "track" ? 1 : 0)) {
        best = { s, across: Math.sign(across || 1) * d, along: t, end: raw !== t };
      }
    }
    return best;
  };
  const HALF_WIDTH = { track: 2.3, road: 3.6, forest_road: 2.4, rail: 2.2 } as const;

  const groundColour = (mx: number, my: number, dist: number, nx: number, ny: number, nz: number): RGB => {
    const tx = Math.floor(mx / TILE);
    const ty = Math.floor(my / TILE);
    const terrain = map.inside(tx, ty) ? map.terrainAt(tx, ty) : Terrain.Forest;
    const ndotl = Math.max(0, nx * sun.x + ny * sun.y + nz * sun.z);
    const light = clamp01(0.35 + ndotl * 1.6 * (1 - overcast * 0.7) + overcast * 0.25);
    let c = mix(shade, lit, light);
    if (terrain === Terrain.Water) {
      c = mix(c, [205, 220, 236], 0.35);
    } else if (terrain === Terrain.Forest && dist > 40) {
      c = mix(c, [150, 168, 182], 0.25);
    }
    if (dist < TREE_RANGE + 40) {
      const line = lineAt(mx, my);
      if (line && Math.abs(line.across) < HALF_WIDTH[line.s.kind] + 1) {
        const a = line.across;
        const w = HALF_WIDTH[line.s.kind];
        const detail = clamp01(1 - dist / 25);
        if (Math.abs(a) > w) {
          c = scale(c, 1.03);
        } else if (line.s.kind === "track") {
          const look = line.s.look ?? "ok";
          const groove = (o: number) => Math.abs(a - o) < 0.06;
          const grooved = !line.end && look !== "snowed" && look !== "bare" && (groove(0.95) || groove(1.25));
          c = mix(c, [226, 236, 250], 0.35);
          if (look === "icy") {
            c = mix(c, [180, 196, 212], 0.55);
          }
          if (grooved) {
            c = mix(c, [120, 140, 175], 0.55 * (0.4 + detail * 0.6));
          } else if (!line.end && a < 0.75 && look !== "snowed" && detail > 0) {
            c = scale(c, 1 + 0.07 * detail * Math.sin((a * 2 * Math.PI) / 0.14));
          }
        } else if (line.s.kind === "rail") {
          const rail = Math.abs(Math.abs(a) - 0.72) < 0.05;
          const sleeper = Math.abs(a) < 1.3 && Math.sin((line.along * 2 * Math.PI) / 0.65) > 0.4;
          c = rail ? [70, 70, 75] : sleeper ? mix(c, [95, 80, 70], 0.6) : mix(c, [140, 135, 135], 0.5);
        } else {
          const wheel = Math.abs(Math.abs(a) - 1.6) < 0.45;
          c = mix(c, line.s.kind === "road" ? [150, 150, 155] : [205, 205, 210], wheel ? 0.75 : 0.45);
        }
      }
    }
    return fog(scale(c, brightness * 0.9 + 0.1), dist);
  };

  // Terrain: march each screen column from the camera outwards (voxel space), filling upwards.
  for (let col = 0; col < W; col++) {
    const ang = Math.atan((col + 0.5 - W / 2) / FOCAL);
    const ca = Math.cos(ang);
    const dx = fx * ca + rx * Math.sin(ang);
    const dy = fy * ca + ry * Math.sin(ang);
    let ybuf = H;
    let dist = NEAR;
    while (dist < MAX_DIST && ybuf > 0) {
      const mx = cx + dx * dist;
      const my = cy + dy * dist;
      const z = dist * ca;
      const tx = Math.floor(mx / TILE);
      const ty = Math.floor(my / TILE);
      const inside = map.inside(tx, ty);
      const [ground, gx, gy] = surface(mx, my);
      let h = ground;
      const canopy = inside && dist > TREE_RANGE && map.terrainAt(tx, ty) === Terrain.Forest && !map.has(tx, ty, Flag.Road);
      if (canopy) {
        h += 16;
      }
      const sy = HORIZON - ((h - eye) / z) * FOCAL;
      const iy = Math.max(0, Math.ceil(sy));
      if (iy < ybuf) {
        let c: RGB;
        if (canopy) {
          const speck = hash(Math.floor(mx / 7), Math.floor(my / 7), 5);
          c = fog(scale(mix([40, 62, 56], [205, 214, 226], 0.25 + speck * 0.3), brightness * 0.9 + 0.1), dist);
        } else {
          const n = Math.hypot(gx, gy, 1);
          c = groundColour(mx, my, dist, -gx / n, -gy / n, 1 / n);
        }
        for (let y = iy; y < ybuf; y++) {
          const i = y * W + col;
          put(i, c);
          depth[i] = z;
        }
        ybuf = iy;
      }
      dist += Math.max(0.03, dist * 0.008);
    }
  }

  // Everything standing up is drawn as triangles with a per-pixel depth test.
  const toCam = (mx: number, my: number, mz: number) => {
    const dx = mx - cx;
    const dy = my - cy;
    return { x: dx * rx + dy * ry, y: mz - eye, z: dx * fx + dy * fy };
  };
  const project = (p: { x: number; y: number; z: number }) => ({ sx: W / 2 + (p.x / p.z) * FOCAL, sy: HORIZON - (p.y / p.z) * FOCAL, iz: 1 / p.z });
  type Projected = { sx: number; sy: number; iz: number };
  /** Fill a projected triangle, keeping nearer pixels already drawn. */
  const fill = (pa: Projected, pb: Projected, pc: Projected, col: RGB) => {
    const minX = Math.max(0, Math.floor(Math.min(pa.sx, pb.sx, pc.sx)));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(pa.sx, pb.sx, pc.sx)));
    const minY = Math.max(0, Math.floor(Math.min(pa.sy, pb.sy, pc.sy)));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(pa.sy, pb.sy, pc.sy)));
    const area = (pb.sx - pa.sx) * (pc.sy - pa.sy) - (pc.sx - pa.sx) * (pb.sy - pa.sy);
    if (Math.abs(area) < 1e-6 || minX > maxX || minY > maxY) {
      return;
    }
    // Barycentric weights at pixel centres, stepped along each row.
    const k = 1 / area;
    const dw0x = -(pc.sy - pb.sy) * k;
    const dw1x = -(pa.sy - pc.sy) * k;
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      const px = minX + 0.5;
      let w0 = ((pb.sx - px) * (pc.sy - py) - (pc.sx - px) * (pb.sy - py)) * k;
      let w1 = ((pc.sx - px) * (pa.sy - py) - (pa.sx - px) * (pc.sy - py)) * k;
      for (let x = minX; x <= maxX; x++, w0 += dw0x, w1 += dw1x) {
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) {
          continue;
        }
        const z = 1 / (w0 * pa.iz + w1 * pb.iz + w2 * pc.iz);
        const i = y * W + x;
        if (z < depth[i]) {
          depth[i] = z;
          put(i, col);
        }
      }
    }
  };
  const triangle = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, c: { x: number; y: number; z: number }, colour: RGB) => {
    if (a.z < NEAR || b.z < NEAR || c.z < NEAR) {
      return;
    }
    fill(project(a), project(b), project(c), fog(colour, (a.z + b.z + c.z) / 3));
  };
  const quad = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, c: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, colour: RGB) => {
    triangle(a, b, c, colour);
    triangle(a, c, d, colour);
  };
  const inView = (mx: number, my: number, range: number) => {
    const p = toCam(mx, my, 0);
    return p.z > NEAR && p.z < range && Math.abs(p.x) < p.z * 0.75 + 20;
  };
  const tone = (c: RGB) => scale(c, brightness * 0.9 + 0.1);

  /** A spruce `height` metres tall, turned and tinted by `seed` so no two stand alike. */
  const tree = (mx: number, my: number, height: number, seed: number) => {
    const ground = elevAt(mx, my);
    const c = toCam(mx, my, ground + height / 2);
    const reach = height * CANOPY;
    if (c.z + reach < NEAR + 1 || Math.abs(c.x) - reach > c.z * (W / 2 / FOCAL) + 1) {
      return;
    }
    const turn = hash(seed, 3, 7) * Math.PI * 2;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const width = height * (0.85 + 0.15 * hash(seed, 4, 7));
    const { positions: pos, indices: idx, kinds, normals } = (height / c.z) * FOCAL > FINE_TREE ? SPRUCE : SPRUCE_FAR;
    let behind = false;
    for (let v = 0; v < pos.length / 3; v++) {
      const [a, b] = [pos[v * 3] * width, pos[v * 3 + 1] * width];
      const dx = mx + a * cos - b * sin - cx;
      const dy = my + a * sin + b * cos - cy;
      const x = dx * rx + dy * ry;
      const y = ground + pos[v * 3 + 2] * height - eye;
      const z = dx * fx + dy * fy;
      treeCam[v * 3] = x;
      treeCam[v * 3 + 1] = y;
      treeCam[v * 3 + 2] = z;
      const s = (treeScreen[v] ??= { sx: 0, sy: 0, iz: 0 });
      s.iz = 1 / z;
      s.sx = W / 2 + x * s.iz * FOCAL;
      s.sy = HORIZON - y * s.iz * FOCAL;
      behind ||= z < NEAR;
    }
    const green = tone(mix([34, 74, 52], [56, 96, 64], hash(seed, 1, 3)));
    const bark = tone([92, 62, 44]);
    const [snowShade, snowLit] = [tone(shade), tone(lit)];
    const colour: RGB = [0, 0, 0];
    for (let t = 0; t < idx.length / 3; t++) {
      const [ia, ib, ic] = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
      if (behind && (treeCam[ia * 3 + 2] < NEAR || treeCam[ib * 3 + 2] < NEAR || treeCam[ic * 3 + 2] < NEAR)) {
        continue;
      }
      const [nx0, ny0, nz] = [normals[t * 3], normals[t * 3 + 1], normals[t * 3 + 2]];
      const nx = nx0 * cos - ny0 * sin;
      const ny = nx0 * sin + ny0 * cos;
      // Back to the map from the camera's frame, to face the triangle towards or away from the eye.
      const [ax, ay, az] = [treeCam[ia * 3], treeCam[ia * 3 + 1], treeCam[ia * 3 + 2]];
      if (nx * (ax * rx + az * fx) + ny * (ax * ry + az * fy) + nz * ay > 0) {
        continue;
      }
      const sunward = Math.max(0, nx * sun.x + ny * sun.y + nz * sun.z);
      // Lit and shaded snow mix by how squarely the sun falls; needles and bark darken away from it.
      const kind = kinds[t];
      const [from, to, f] = kind === Bough.SNOW
        ? [snowShade, snowLit, clamp01(0.4 + 0.9 * sunward + 0.2 * nz)]
        : [kind === Bough.NEEDLES ? green : bark, null, 0.6 + 0.3 * sunward + 0.1 * Math.max(0, nz)];
      const haze = 1 - Math.exp(-(az + treeCam[ib * 3 + 2] + treeCam[ic * 3 + 2]) / 3 / fogRange);
      for (let ch = 0; ch < 3; ch++) {
        const c = to ? from[ch] + (to[ch] - from[ch]) * f : from[ch] * f;
        colour[ch] = c + (fogColour[ch] - c) * haze;
      }
      fill(treeScreen[ia], treeScreen[ib], treeScreen[ic], colour);
    }
  };
  const treeCam = new Float64Array(SPRUCE.positions.length);
  const treeScreen: Projected[] = [];
  // Alpine slopes and lift lines are cleared of forest.
  const clearings: { ax: number; ay: number; bx: number; by: number; half: number }[] = [];
  for (const [lines, half] of [[map.alpine?.slopes ?? [], 22], [map.alpine?.lifts ?? [], 12]] as const) {
    for (const line of lines) {
      for (let i = 1; i < line.pts.length; i++) {
        const [a, b] = [line.pts[i - 1], line.pts[i]];
        clearings.push({ ax: a[0] * TILE, ay: a[1] * TILE, bx: b[0] * TILE, by: b[1] * TILE, half });
      }
    }
  }
  const cleared = (mx: number, my: number) =>
    clearings.some((c) => {
      const [dx, dy] = [c.bx - c.ax, c.by - c.ay];
      const t = clamp01(((mx - c.ax) * dx + (my - c.ay) * dy) / (dx * dx + dy * dy || 1));
      return Math.hypot(mx - c.ax - dx * t, my - c.ay - dy * t) < c.half;
    });
  /** How tall a tree here can grow before its branches hang over a track or road; 0 where none can stand. */
  const roomFor = (mx: number, my: number): number => {
    if (cleared(mx, my)) {
      return 0;
    }
    const l = lineAt(mx, my);
    return l ? Math.max(0, (Math.abs(l.across) - HALF_WIDTH[l.s.kind] - VERGE) / CANOPY) : Infinity;
  };
  // Whoever takes the picture steps out from behind the nearest spruce and sees the subject.
  const sightTo = shot.subject ? [shot.subject.x * TILE, shot.subject.y * TILE] : null;
  const inTheWay = (mx: number, my: number) => {
    if (Math.hypot(mx - cx, my - cy) < CLEAR_AROUND_CAMERA) {
      return true;
    }
    if (!sightTo) {
      return false;
    }
    const [sx, sy] = sightTo;
    const len2 = (sx - cx) ** 2 + (sy - cy) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((mx - cx) * (sx - cx) + (my - cy) * (sy - cy)) / len2));
    return Math.hypot(mx - (cx + (sx - cx) * t), my - (cy + (sy - cy) * t)) < CLEAR_SIGHTLINE;
  };
  const trees: { x: number; y: number; h: number; seed: number; d: number }[] = [];
  const treeReach = Math.ceil(TREE_RANGE / TILE);
  for (let ty = cty0 - treeReach; ty <= cty0 + treeReach; ty++) {
    for (let tx = ctx0 - treeReach; tx <= ctx0 + treeReach; tx++) {
      if (!map.inside(tx, ty) || map.has(tx, ty, Flag.Building) || map.has(tx, ty, Flag.Rail) || map.has(tx, ty, Flag.Piste)) {
        continue;
      }
      const terrain = map.terrainAt(tx, ty);
      const count = terrain === Terrain.Forest ? 7 : terrain === Terrain.Bog ? 2 : terrain === Terrain.Built ? 1 : terrain === Terrain.Open ? (hash(tx, ty, 9) < 0.3 ? 1 : 0) : 0;
      for (let k = 0; k < count; k++) {
        const mx = (tx + hash(tx, ty, 20 + k)) * TILE;
        const my = (ty + hash(tx, ty, 40 + k)) * TILE;
        if (!inView(mx, my, TREE_RANGE) || inTheWay(mx, my)) {
          continue;
        }
        const h = Math.min(roomFor(mx, my), (terrain === Terrain.Bog ? 5 : 11) + hash(tx, ty, 60 + k) * (TALLEST_TREE - 11));
        if (h < MIN_TREE) {
          continue;
        }
        trees.push({ x: mx, y: my, h, seed: tx * 31 + ty * 17 + k, d: toCam(mx, my, 0).z });
      }
    }
  }

  // Houses: a box with a snowy gable roof, windows lit after dark.
  const WALLS: RGB[] = [[150, 52, 42], [150, 52, 42], [204, 164, 74], [232, 232, 226], [120, 50, 44]];
  const house = (tx: number, ty: number) => {
    const mx = (tx + 0.5) * TILE;
    const my = (ty + 0.5) * TILE;
    if (!inView(mx, my, HOUSE_RANGE)) {
      return;
    }
    const base = elevAt(mx, my);
    const turn = hash(tx, ty, 77) < 0.5 ? 0 : Math.PI / 2;
    const [ux, uy] = [Math.cos(turn), Math.sin(turn)];
    const [vx, vy] = [-uy, ux];
    const [hl, hw, wall, roof] = [6, 4.5, 5, 3.2];
    const at = (a: number, b: number, z: number) => toCam(mx + ux * a + vx * b, my + uy * a + vy * b, base + z);
    const colour = tone(WALLS[Math.floor(hash(tx, ty, 78) * WALLS.length)]);
    const corners: [number, number][] = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]];
    for (let i = 0; i < 4; i++) {
      const [a, b] = [corners[i], corners[(i + 1) % 4]];
      quad(at(a[0], a[1], 0), at(b[0], b[1], 0), at(b[0], b[1], wall), at(a[0], a[1], wall), scale(colour, i % 2 ? 0.85 : 1));
      const lit = night > 0.3 && hash(tx, ty, 80 + i) < 0.7;
      const glass: RGB = lit ? [255, 214, 130] : tone([60, 70, 90]);
      const [nx, ny] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const nl = Math.hypot(nx, ny);
      const [ox, oy] = [(nx / nl) * 0.06, (ny / nl) * 0.06];
      for (const f of [0.3, 0.7]) {
        const [wx, wy] = [a[0] + (b[0] - a[0]) * f + ox, a[1] + (b[1] - a[1]) * f + oy];
        const [ex, ey] = [(b[0] - a[0]) * 0.06, (b[1] - a[1]) * 0.06];
        quad(at(wx - ex, wy - ey, 1.8), at(wx + ex, wy + ey, 1.8), at(wx + ex, wy + ey, 3.2), at(wx - ex, wy - ey, 3.2), glass);
      }
    }
    const snow = tone(mix(shade, lit, 0.8));
    quad(at(-hl - 0.4, -hw - 0.4, wall), at(hl + 0.4, -hw - 0.4, wall), at(hl + 0.4, 0, wall + roof), at(-hl - 0.4, 0, wall + roof), scale(snow, 0.92));
    quad(at(-hl - 0.4, hw + 0.4, wall), at(hl + 0.4, hw + 0.4, wall), at(hl + 0.4, 0, wall + roof), at(-hl - 0.4, 0, wall + roof), snow);
    triangle(at(-hl, -hw, wall), at(-hl, hw, wall), at(-hl, 0, wall + roof), colour);
    triangle(at(hl, -hw, wall), at(hl, hw, wall), at(hl, 0, wall + roof), colour);
  };
  const houseReach = Math.ceil(HOUSE_RANGE / TILE);
  for (let ty = cty0 - houseReach; ty <= cty0 + houseReach; ty++) {
    for (let tx = ctx0 - houseReach; tx <= ctx0 + houseReach; tx++) {
      if (map.inside(tx, ty) && map.has(tx, ty, Flag.Building) && !map.has(tx, ty, Flag.Road | Flag.LargeBuilding)) {
        house(tx, ty);
      }
    }
  }
  // Large buildings from their footprints: walls with a row of windows for each floor, under a snowy roof.
  for (const b of map.buildings) {
    const pts = b.pts.map(([x, y]): [number, number] => [x * TILE, y * TILE]);
    const [mx, my] = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    if (!inView(mx, my, HOUSE_RANGE + 60)) {
      continue;
    }
    const look = buildingLook(b);
    const colour = tone(hex(parseInt(look.wall.slice(1), 16)));
    const snow = tone(mix(shade, lit, 0.8));
    const base = Math.min(...pts.map(([x, y]) => elevAt(x, y))) - 0.3;
    const ridged = b.roof === "gabled" && pts.length === 4;
    const wallH = ridged ? 3.5 + (look.floors - 1) * 3 : look.floors * 3.2 + 0.8;
    const at = ([x, y]: [number, number], z: number) => toCam(x, y, base + z);
    for (let i = 0; i < pts.length; i++) {
      const [a, c] = [pts[i], pts[(i + 1) % pts.length]];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      const [nx, ny] = [(c[1] - a[1]) / len, (a[0] - c[0]) / len];
      quad(at(a, 0), at(c, 0), at(c, wallH), at(a, wallH), scale(colour, 0.8 + 0.2 * Math.abs(nx * sun.x + ny * sun.y)));
      if (!look.windows) {
        continue;
      }
      // On both faces of the wall, a little proud of it, so whichever is outside shows them.
      const n = Math.floor(len / 3.2);
      for (let floor = 0; floor < look.floors; floor++) {
        for (let k = 0; k < n; k++) {
          const glowing = night > 0.3 && hash(Math.floor(mx), floor * 31 + k + i * 7, 83) < 0.6;
          const glass: RGB = glowing ? [255, 214, 130] : tone([60, 70, 90]);
          const t = (k + 0.5) / n;
          const [wx, wy] = [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];
          const [ex, ey] = [((c[0] - a[0]) / len) * 0.6, ((c[1] - a[1]) / len) * 0.6];
          for (const side of [-0.06, 0.06]) {
            const [ox, oy] = [nx * side, ny * side];
            const z0 = floor * 3.2 + 1.1;
            quad(at([wx - ex + ox, wy - ey + oy], z0), at([wx + ex + ox, wy + ey + oy], z0), at([wx + ex + ox, wy + ey + oy], z0 + 1.3), at([wx - ex + ox, wy - ey + oy], z0 + 1.3), glass);
          }
        }
      }
    }
    if (ridged) {
      const sides = [0, 1].map((i) => Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
      const long = sides[0] >= sides[1] ? 0 : 1;
      const rise = Math.min(6, 0.3 * Math.min(...sides));
      const ridge = (i: number): [number, number] => [(pts[i % 4][0] + pts[(i + 1) % 4][0]) / 2, (pts[i % 4][1] + pts[(i + 1) % 4][1]) / 2];
      for (const side of [long, long + 2]) {
        const [a, c] = [pts[side], pts[(side + 1) % 4]];
        quad(at(a, wallH), at(c, wallH), at(ridge(side + 1), wallH + rise), at(ridge(side + 3), wallH + rise), scale(snow, side === long ? 1 : 0.92));
        triangle(at(c, wallH), at(pts[(side + 2) % 4], wallH), at(ridge(side + 1), wallH + rise), colour);
      }
    } else {
      for (const [a, c, d] of earClip(pts)) {
        triangle(at(a, wallH), at(c, wallH), at(d, wallH), snow);
      }
    }
  }
  trees.sort((a, b) => b.d - a.d);
  for (const t of trees) {
    tree(t.x, t.y, t.h, t.seed);
  }

  // The subject of the photo: cartoon shapes in screen space, outlined, drawn back to front.
  const glows: { mx: number; my: number; mz: number; colour: RGB; size: number }[] = [];
  /** Others closer than this, in metres, would fill the frame or stand in the driver's lap. */
  const NEAREST_OTHER = 4;
  /**
   * Where a model stands: at a map point facing `heading`, tilted with the ground under it unless
   * `level`. `world` takes a point on the model (x forward, y left, z up) to the map.
   */
  const placeModel = (mx: number, my: number, heading: number, level = false) => {
    const ground = elevAt(mx, my);
    const [ux, uy] = [Math.cos(heading), Math.sin(heading)];
    // The model's left: map y runs south, so a quarter turn anticlockwise on the map.
    const [lx, ly] = [uy, -ux];
    const [, slopeE, slopeS] = level ? [0, 0, 0] : surface(mx, my);
    const world = (a: number, b: number, z: number): Vec3 => {
      const wx = mx + ux * a + lx * b;
      const wy = my + uy * a + ly * b;
      return [wx, wy, ground + z + slopeE * (wx - mx) + slopeS * (wy - my)];
    };
    return { world, ground, ux, uy };
  };
  /**
   * A model's triangles, shaded by the sun. `colourOf` gives a triangle's colour, or null to leave it
   * out; `lit` ones shine after dark.
   */
  const drawMesh = (world: (a: number, b: number, z: number) => Vec3, pos: Float32Array, idx: Uint16Array, colourOf: (t: number) => RGB | null, lit: (t: number) => boolean = () => false) => {
    const pts = Array.from({ length: pos.length / 3 }, (_, i) => world(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
    const cams = pts.map(([x, y, z]) => toCam(x, y, z));
    for (let t = 0; t < idx.length / 3; t++) {
      const base = colourOf(t);
      if (!base) {
        continue;
      }
      const [a, b, d] = [pts[idx[t * 3]], pts[idx[t * 3 + 1]], pts[idx[t * 3 + 2]]];
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      // The map's axes (east, south, up) turn the other way from the model's, so the outward normal is e2 × e1.
      let n = [e2[1] * e1[2] - e2[2] * e1[1], e2[2] * e1[0] - e2[0] * e1[2], e2[0] * e1[1] - e2[1] * e1[0]];
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      n = n.map((v) => v / len);
      if (n[0] * (a[0] - cx) + n[1] * (a[1] - cy) + n[2] * (a[2] - eye) > 0) {
        continue;
      }
      const light = 0.6 + 0.3 * Math.max(0, n[0] * sun.x + n[1] * sun.y + n[2] * sun.z) + 0.1 * Math.max(0, n[2]);
      triangle(cams[idx[t * 3]], cams[idx[t * 3 + 1]], cams[idx[t * 3 + 2]], lit(t) && night > 0.3 ? base : tone(scale(base, light)));
    }
  };
  /**
   * A snowcat facing `heading`: `draw` puts it in the picture, without its cab when seen from inside.
   * Seen from its own seat it stays level, as the camera cannot lean with it.
   */
  const snowcatAt = (mx: number, my: number, heading: number, level = false) => {
    const { world, ground, ux, uy } = placeModel(mx, my, heading, level);
    const draw = (inside: boolean) => {
      const { positions, indices, colours, flags } = SNOWCAT;
      drawMesh(world, positions, indices, (t) => (inside && flags[t] & Part.CAB ? null : [colours[t * 3], colours[t * 3 + 1], colours[t * 3 + 2]]), (t) => !!(flags[t] & Part.LAMP));
      if (night > 0.2) {
        const glow = (p: Vec3, colour: RGB, size: number) => {
          const [gx, gy, gz] = world(...p);
          glows.push({ mx: gx, my: gy, mz: gz, colour, size });
        };
        for (const p of SNOWCAT_LIGHTS.head) {
          glow(p, [255, 244, 210], 0.2);
        }
        if (!inside) {
          for (const p of SNOWCAT_LIGHTS.tail) {
            glow(p, [255, 40, 30], 0.12);
          }
          glow(SNOWCAT_LIGHTS.beacon, [255, 150, 40], 0.18);
        }
        glows.push({ mx: mx + ux * 9, my: my + uy * 9, mz: ground + 0.3, colour: [255, 240, 200], size: 1.6 });
      }
    };
    return { world, draw };
  };
  /** A cross-country skier in their own colours, facing `heading` at a moment of the stride. */
  const drawSkier = (mx: number, my: number, heading: number, look: { jacket: RGB; hat: RGB; outfit: Outfit; stride: number }) => {
    const { world } = placeModel(mx, my, heading);
    const frame = strideFrame(look.stride);
    const bit = OUTFIT_BIT[look.outfit];
    const trousers: RGB | null = look.outfit === "racer" ? look.jacket : null;
    drawMesh(world, frame.positions, frame.indices, (t) => {
      if (!(frame.kinds[t] & bit)) {
        return null;
      }
      const role = frame.roles[t];
      if (role === Role.JACKET) {
        return look.jacket;
      }
      if (role === Role.HAT) {
        return look.hat;
      }
      if (role === Role.TROUSERS && trousers) {
        return trousers;
      }
      return [frame.colours[t * 3], frame.colours[t * 3 + 1], frame.colours[t * 3 + 2]];
    });
    // After dark everyone on the track wears a headlamp, as on the map.
    if (night > 0.3) {
      const [gx, gy, gz] = world(...SKIER_HEADLAMP);
      glows.push({ mx: gx, my: gy, mz: gz, colour: [255, 248, 220], size: 0.09 });
    }
  };
  /** A line `w` metres thick through map points, turned to face the camera. */
  const drawLine = (pts: Vec3[], w: number, colour: RGB) => {
    for (let j = 0; j + 1 < pts.length; j++) {
      const [a, b] = [pts[j], pts[j + 1]];
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [a[0] - cx, a[1] - cy, a[2] - eye];
      const n = [d[1] * v[2] - d[2] * v[1], d[2] * v[0] - d[0] * v[2], d[0] * v[1] - d[1] * v[0]];
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      const o = n.map((x) => (x / len) * (w / 2));
      const q = [a, b].flatMap((p) => [toCam(p[0] - o[0], p[1] - o[1], p[2] - o[2]), toCam(p[0] + o[0], p[1] + o[1], p[2] + o[2])]);
      const shade = tone(colour);
      triangle(q[0], q[1], q[2], shade);
      triangle(q[1], q[3], q[2], shade);
    }
  };
  /** A line hanging between two map points. */
  const sag = (a: Vec3, b: Vec3, dip: number, n = 6): Vec3[] =>
    Array.from({ length: n + 1 }, (_, k) => {
      const t = k / n;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t - dip * Math.sin(Math.PI * t)];
    });
  /** The skijorer facing `heading` with Manu and Nanook pulling side by side ahead of him. */
  const drawSkijorer = (mx: number, my: number, heading: number, stride: number, gait: number) => {
    drawSkier(mx, my, heading, { jacket: hex(SKIJORER.jacket), hat: hex(SKIJORER.hat), outfit: SKIJORER.outfit, stride });
    const [ux, uy] = [Math.cos(heading), Math.sin(heading)];
    const [lx, ly] = [uy, -ux];
    const belt = placeModel(mx, my, heading).world(...SKIER_BELT);
    const ends = DOGS.coats.map((coat, d) => {
      const side = (d - 0.5) * DOG_SPACING;
      const { world } = placeModel(mx + ux * DOG_LEAD + lx * side, my + uy * DOG_LEAD + ly * side, heading);
      // Each dog a little out of step with the other.
      drawMesh(world, dogFrame(gait + d * 0.37), DOGS.indices, (t) => [coat[t * 3], coat[t * 3 + 1], coat[t * 3 + 2]]);
      return { tail: world(...DOG_TAIL), collar: world(...DOG_COLLAR) };
    });
    // Tug lines from each harness meet behind the dogs, and the gangline runs back to the belt.
    const back = DOG_LEAD - 0.75;
    const split: Vec3 = [mx + ux * back, my + uy * back, (ends[0].tail[2] + ends[1].tail[2]) / 2 - 0.08];
    const line: RGB = [204, 71, 97];
    drawLine(sag(belt, split, 0.08), 0.015, line);
    for (const e of ends) {
      drawLine(sag(split, e.tail, 0.02, 3), 0.02, line);
    }
    drawLine(sag(ends[0].collar, ends[1].collar, 0.03, 3), 0.015, line);
  };
  const drawFigure = (subject: Figure) => {
    const mx = subject.x * TILE;
    const my = subject.y * TILE;
    const ground = elevAt(mx, my);
    const c = toCam(mx, my, ground);
    if (c.z > NEAR + 0.5) {
      const k = FOCAL / c.z;
      const ox = W / 2 + c.x * k;
      const oy = HORIZON - c.y * k;
      const outline = fog(tone([24, 22, 26]), c.z);
      /**
       * Shapes in metres right of and above the subject's feet, later ones in front. The outline goes
       * round the whole figure, and round a shape of its own only where `seam` asks for it.
       */
      const parts: { box: [number, number, number, number]; inside: (u: number, v: number) => boolean; colour: RGB; seam: boolean }[] = [];
      const shape = (x0: number, y0: number, x1: number, y1: number, inside: (u: number, v: number) => boolean, colour: RGB, seam = false) => {
        parts.push({ box: [x0, y0, x1, y1], inside, colour: fog(tone(colour), c.z), seam });
      };
      const paint = () => {
        const u0 = Math.min(...parts.map((p) => p.box[0]));
        const v0 = Math.min(...parts.map((p) => p.box[1]));
        const u1 = Math.max(...parts.map((p) => p.box[2]));
        const v1 = Math.max(...parts.map((p) => p.box[3]));
        const top = (px: number, py: number): number => {
          const [u, v] = [(px + 0.5 - ox) / k, (oy - py - 0.5) / k];
          for (let j = parts.length - 1; j >= 0; j--) {
            if (parts[j].inside(u, v)) {
              return j;
            }
          }
          return -1;
        };
        for (let py = Math.max(0, Math.floor(oy - v1 * k) - 1); py <= Math.min(H - 1, Math.ceil(oy - v0 * k) + 1); py++) {
          for (let px = Math.max(0, Math.floor(ox + u0 * k) - 1); px <= Math.min(W - 1, Math.ceil(ox + u1 * k) + 1); px++) {
            const j = top(px, py);
            const i = py * W + px;
            if (j < 0 || c.z >= depth[i]) {
              continue;
            }
            const around = [top(px - 1, py), top(px + 1, py), top(px, py - 1), top(px, py + 1)];
            const rim = around.some((n) => n < 0 || (parts[j].seam && n < j));
            depth[i] = c.z;
            put(i, rim ? outline : parts[j].colour);
          }
        }
      };
      const ellipse = (u0: number, v0: number, ru: number, rv: number, colour: RGB, seam = false) =>
        shape(u0 - ru, v0 - rv, u0 + ru, v0 + rv, (u, v) => ((u - u0) / ru) ** 2 + ((v - v0) / rv) ** 2 <= 1, colour, seam);
      const capsule = (u0: number, v0: number, u1: number, v1: number, r: number, colour: RGB, seam = false) =>
        shape(Math.min(u0, u1) - r, Math.min(v0, v1) - r, Math.max(u0, u1) + r, Math.max(v0, v1) + r, (u, v) => {
          const [du, dv] = [u1 - u0, v1 - v0];
          const t = clamp01(((u - u0) * du + (v - v0) * dv) / (du * du + dv * dv || 1));
          return Math.hypot(u - u0 - du * t, v - v0 - dv * t) <= r;
        }, colour, seam);

      if (subject.kind === "skier") {
        // Without a heading of their own, three-quarters on to the camera.
        const seed = Math.floor(subject.x * 131 + subject.y * 71);
        drawSkier(mx, my, subject.heading ?? Math.atan2(fy, fx) + 2.4, {
          jacket: hex(subject.colour ?? 0xc8342b),
          hat: hex(subject.hat ?? [0xc8342b, 0x2f5fb0, 0xf2c12e, 0xffffff][seed & 3]),
          outfit: subject.outfit ?? "fitness",
          stride: subject.stride ?? 1.3,
        });
      } else if (subject.kind === "skijorer") {
        drawSkijorer(mx, my, subject.heading ?? Math.atan2(fy, fx) + 2.4, subject.stride ?? 1.3, subject.gait ?? 0);
      } else if (subject.kind === "snowcat") {
        snowcatAt(mx, my, subject.heading ?? Math.atan2(fy, fx)).draw(false);
      } else if (subject.kind === "train") {
        // The map's carriages give the line the train follows; the train's own carriages hang
        // along it from joint to joint, from the tip of the leading nose back.
        const cars = (subject.cars ?? [[subject.x, subject.y, 0]]).map(([x, y, a]) => [x * TILE, y * TILE, a] as const);
        const reach = cars.length > 1 ? Math.hypot(cars[1][0] - cars[0][0], cars[1][1] - cars[0][1]) / 2 : TRAIN_SET[0].length;
        const [first, end] = [cars[0], cars[cars.length - 1]];
        const line: [number, number][] = [
          [first[0] + Math.cos(first[2]) * reach, first[1] + Math.sin(first[2]) * reach],
          ...cars.map(([x, y]): [number, number] => [x, y]),
          [end[0] - Math.cos(end[2]) * reach, end[1] - Math.sin(end[2]) * reach],
        ];
        const along = (d: number): [number, number] => {
          for (let j = 1; j < line.length; j++) {
            const [a, b] = [line[j - 1], line[j]];
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (d <= len || j === line.length - 1) {
              const t = len ? d / len : 0;
              return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            }
            d -= len;
          }
          return line[0];
        };
        let joint = 0;
        TRAIN_SET.forEach((model, i) => {
          const last = i === TRAIN_SET.length - 1;
          // The last carriage has its cab, its model's front, at the back of the train.
          const [ahead, behind] = [along(joint), along(joint + model.length)];
          joint += model.length;
          const [nose, tail] = last ? [behind, ahead] : [ahead, behind];
          const chord = Math.hypot(nose[0] - tail[0], nose[1] - tail[1]) || 1;
          const [ux, uy] = [(nose[0] - tail[0]) / chord, (nose[1] - tail[1]) / chord];
          const [mx, my] = [(nose[0] + tail[0]) / 2, (nose[1] + tail[1]) / 2];
          // Pitched with the rails from one end to the other, but never rolled.
          const [up, down] = [elevAt(...nose), elevAt(...tail)];
          const world = (a: number, b: number, z: number): Vec3 =>
            [mx + ux * a + uy * b, my + uy * a - ux * b, (up + down) / 2 + (a * (up - down)) / chord + z + RAIL_HEIGHT];
          const lamp = i === 0 ? CarPart.HEAD : CarPart.TAIL;
          const shining = (t: number) => (!!(model.flags[t] & CarPart.WINDOW) && night > 0.3) || (!!(model.flags[t] & lamp) && night > 0.2);
          drawMesh(world, model.positions, model.indices, (t) => {
            const flags = model.flags[t];
            if (shining(t)) {
              return flags & CarPart.WINDOW ? [255, 214, 130] : flags & CarPart.HEAD ? [255, 248, 225] : [255, 40, 30];
            }
            return [model.colours[t * 3], model.colours[t * 3 + 1], model.colours[t * 3 + 2]];
          }, shining);
          if ((i === 0 || last) && night > 0.2) {
            const [lamps, colour, size]: [Vec3[], RGB, number] = i === 0 ? [TRAIN_LIGHTS.head, [255, 244, 210], 0.25] : [TRAIN_LIGHTS.tail, [255, 40, 30], 0.14];
            for (const p of lamps) {
              const [gx, gy, gz] = world(...p);
              glows.push({ mx: gx, my: gy, mz: gz, colour, size });
            }
          }
        });
      } else {
        const brown: RGB = [70, 48, 34];
        const legs: RGB = [120, 98, 76];
        for (const [u, back] of [[-0.85, true], [0.75, true], [-0.7, false], [0.9, false]] as [number, boolean][]) {
          capsule(u, 1.05, u + (back ? -0.05 : 0.05), 0.05, 0.09, back ? scale(legs, 0.8) : legs, !back);
        }
        ellipse(-0.05, 1.45, 1.2, 0.48, brown);
        ellipse(0.45, 1.75, 0.6, 0.35, brown);
        capsule(0.95, 1.65, 1.35, 1.9, 0.22, brown);
        ellipse(1.6, 1.82, 0.32, 0.2, brown);
        ellipse(1.88, 1.74, 0.2, 0.15, scale(brown, 1.2));
        capsule(1.3, 1.62, 1.32, 1.4, 0.06, brown);
        ellipse(1.45, 2.06, 0.08, 0.14, scale(brown, 1.1));
        capsule(-1.2, 1.55, -1.32, 1.35, 0.06, brown);
      }
      paint();
    }
  };
  for (const other of shot.others ?? []) {
    if (Math.hypot(other.x * TILE - cx, other.y * TILE - cy) > NEAREST_OTHER) {
      drawFigure(other);
    }
  }
  if (shot.subject) {
    drawFigure(shot.subject);
  }
  // From a snowcat's seat, the machine itself round the driver: bonnet, lamps and all but the cab.
  const ownCat = shot.cab?.kind === "snowcat" && shot.cab.heading !== undefined
    ? snowcatAt(cx - Math.cos(shot.cab.heading) * SNOWCAT_SEAT[0], cy - Math.sin(shot.cab.heading) * SNOWCAT_SEAT[0], shot.cab.heading, true)
    : null;
  ownCat?.draw(true);

  // After dark: street lamps, outside lights, and Christmas lights.
  if (night > 0.3) {
    for (const [lx, ly] of shot.lamps) {
      if (inView(lx * TILE, ly * TILE, 1500)) {
        glows.push({ mx: lx * TILE, my: ly * TILE, mz: elevAt(lx * TILE, ly * TILE) + 8, colour: [255, 214, 140], size: 0.45 });
      }
    }
    if (shot.festive) {
      const [hx, hy] = shot.festive;
      const colours: RGB[] = [[255, 60, 60], [60, 220, 90], [80, 140, 255], [255, 210, 60], [255, 255, 255], [255, 120, 220]];
      const mx = (hx + 0.5) * TILE;
      const my = (hy + 0.5) * TILE;
      const base = elevAt(mx, my);
      for (let i = 0; i < 70; i++) {
        const a = (i / 70) * Math.PI * 2;
        const ring = i % 3 === 0 ? 7.5 : 11;
        glows.push({ mx: mx + Math.cos(a) * ring, my: my + Math.sin(a) * ring, mz: base + (i % 3 === 0 ? 5.2 : 1.2 + (i % 2) * 0.5), colour: colours[i % colours.length], size: 0.7 });
      }
      const [deerX, deerY] = [mx - 8, my + 7];
      const deer: [number, number][] = [];
      for (let i = 0; i <= 8; i++) {
        deer.push([i * 0.2, 1.1]);
      }
      for (const leg of [0.1, 0.4, 1.2, 1.5]) {
        for (let j = 0; j < 4; j++) {
          deer.push([leg, j * 0.27]);
        }
      }
      for (const [a, z] of [[1.7, 1.3], [1.85, 1.5], [2.0, 1.65], [2.25, 1.6], [1.95, 1.9], [1.8, 2.1], [2.1, 2.1], [0, 1.25]] as [number, number][]) {
        deer.push([a, z]);
      }
      for (const [a, z] of deer) {
        glows.push({ mx: deerX + rx * a, my: deerY + ry * a, mz: base + z, colour: [230, 240, 255], size: 0.12 });
      }
    }
  }
  for (const g of glows) {
    const p = toCam(g.mx, g.my, g.mz);
    if (p.z < NEAR) {
      continue;
    }
    const s = project(p);
    const r = Math.min(6, Math.max(1.2, (g.size / p.z) * FOCAL));
    const reachPx = r * 6;
    const fade = Math.exp(-p.z / (fogRange * 1.5));
    for (let y = Math.max(0, Math.floor(s.sy - reachPx)); y <= Math.min(H - 1, Math.ceil(s.sy + reachPx)); y++) {
      for (let x = Math.max(0, Math.floor(s.sx - reachPx)); x <= Math.min(W - 1, Math.ceil(s.sx + reachPx)); x++) {
        const i = y * W + x;
        const d = Math.hypot(x - s.sx, y - s.sy);
        const core = d < r * 0.6 && depth[i] > p.z - 1 ? 1 : 0;
        const k = (core + Math.exp(-d / r) * 0.35) * fade;
        if (k > 0.01) {
          data[i * 4] = Math.min(255, data[i * 4] + g.colour[0] * k);
          data[i * 4 + 1] = Math.min(255, data[i * 4 + 1] + g.colour[1] * k);
          data[i * 4 + 2] = Math.min(255, data[i * 4 + 2] + g.colour[2] * k);
        }
      }
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(new ImageData(data, W, H), 0, 0);
  if (shot.snowing) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    for (let i = 0; i < 260; i++) {
      const r = 0.6 + hash(i, shot.seed, 31) ** 3 * 2.4;
      ctx.beginPath();
      ctx.arc(hash(i, shot.seed, 32) * W, hash(i, shot.seed, 33) * H, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (shot.brag && sunScreen && showSun) {
    // A lens flare: rings strung along the line from the sun through the middle of the picture.
    ctx.globalCompositeOperation = "lighter";
    for (const [t, r, a] of [[0.45, 10, 0.12], [0.8, 18, 0.08], [1.25, 7, 0.14], [1.6, 26, 0.06]]) {
      const x = sunScreen.x + (W / 2 - sunScreen.x) * t * 2;
      const y = sunScreen.y + (H / 2 - sunScreen.y) * t * 2;
      ctx.fillStyle = `rgba(255, 236, 190, ${a})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
  }
  const vignette = ctx.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, Math.hypot(W, H) / 2);
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(1, "rgba(0, 0, 0, 0.35)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);
  if (ownCat) {
    const CLIP = 0.05;
    const toScreen = (p: { x: number; y: number; z: number }): [number, number] => {
      const q = project(p);
      return [q.sx, q.sy];
    };
    drawSnowcatCab(ctx, {
      poly: (pts) => {
        // Cut off what lies behind the eye before projecting.
        const cam = pts.map((p) => toCam(...ownCat.world(...p)));
        const out: { x: number; y: number; z: number }[] = [];
        cam.forEach((a, i) => {
          const b = cam[(i + 1) % cam.length];
          if (a.z >= CLIP) {
            out.push(a);
          }
          if (a.z >= CLIP !== b.z >= CLIP) {
            const t = (CLIP - a.z) / (b.z - a.z);
            out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: CLIP });
          }
        });
        return out.map(toScreen);
      },
      point: (p) => {
        const c = toCam(...ownCat.world(...p));
        if (c.z < CLIP) {
          return null;
        }
        const [x, y] = toScreen(c);
        return { x, y, k: FOCAL / c.z };
      },
    }, night);
  } else if (shot.cab) {
    drawCab(ctx, shot.cab, night);
  }
  return canvas;
}

/** The inside of a cab round the view: window frame, wiper and the driver's bits and pieces. */
function drawCab(ctx: CanvasRenderingContext2D, cab: NonNullable<GroundShot["cab"]>, night: number) {
  const dark = night > 0.5;
  const interior = dark ? "#14171c" : "#2c3139";
  const trim = dark ? "#1f232a" : "#474e59";
  const edge = dark ? "#0b0d10" : "#1b1e23";
  const frame = (window: (c: CanvasRenderingContext2D) => void) => {
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    window(ctx);
    ctx.fillStyle = interior;
    ctx.fill("evenodd");
    ctx.beginPath();
    window(ctx);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 5;
    ctx.stroke();
  };
  const glare = (x0: number, x1: number) => {
    ctx.save();
    ctx.globalAlpha = dark ? 0.04 : 0.08;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.lineTo(x0 + 60, 0);
    ctx.lineTo(x1 + 60, H);
    ctx.lineTo(x1, H);
    ctx.fill();
    ctx.restore();
  };
  const dash = (top: number) => {
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.moveTo(0, top + 14);
    ctx.quadraticCurveTo(W / 2, top - 6, W, top + 14);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 3;
    ctx.stroke();
  };
  const gauge = (x: number, y: number, r: number, angle: number) => {
    ctx.fillStyle = dark ? "#2a3a2a" : "#e8e4d8";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = dark ? "#9cff9c" : "#c0281e";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * r * 0.8, y + Math.sin(angle) * r * 0.8);
    ctx.stroke();
  };
  const wiper = (px: number, py: number, angle: number, length: number) => {
    const [ex, ey] = [px + Math.cos(angle) * length, py + Math.sin(angle) * length];
    ctx.lineCap = "round";
    ctx.strokeStyle = "#111317";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    const [nx, ny] = [-Math.sin(angle) * 5, Math.cos(angle) * 5];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(px + (ex - px) * 0.2 + nx, py + (ey - py) * 0.2 + ny);
    ctx.lineTo(ex + nx, ey + ny);
    ctx.stroke();
  };

  if (cab.window !== "front") {
    // A side window, with the windscreen pillar towards the front of the cab.
    const right = cab.window === "right";
    frame((c) => c.roundRect(W * 0.1, H * 0.07, W * 0.8, H * 0.62, 16));
    glare(W * 0.3, W * 0.15);
    ctx.fillStyle = edge;
    ctx.fillRect(W * 0.5 - 4, H * 0.07, 8, H * 0.62);
    ctx.fillStyle = trim;
    ctx.fillRect(right ? 0 : W * 0.93, 0, W * 0.07, H);
    dash(H * 0.74);
    ctx.fillStyle = dark ? "#3a3f48" : "#8a929e";
    ctx.beginPath();
    ctx.roundRect(right ? W * 0.62 : W * 0.24, H * 0.83, W * 0.14, 12, 6);
    ctx.fill();
    if (cab.kind === "snowcat") {
      ctx.fillStyle = "#15171b";
      ctx.beginPath();
      ctx.roundRect(right ? W * 0.8 : W * 0.12, H * 0.16, 34, 48, 6);
      ctx.fill();
      ctx.fillStyle = dark ? "#2d3440" : "#8fa4b8";
      ctx.beginPath();
      ctx.roundRect((right ? W * 0.8 : W * 0.12) + 4, H * 0.16 + 4, 26, 40, 4);
      ctx.fill();
    }
    return;
  }

  if (cab.kind === "train") {
    const bottom = H * 0.68;
    frame((c) => c.roundRect(18, 10, W - 36, bottom - 10, 20));
    glare(W * 0.55, W * 0.35);
    wiper(W * 0.3, bottom - 6, -2.05, 150);
    dash(bottom + 6);
    gauge(W * 0.2, H * 0.87, 17, -0.6);
    gauge(W * 0.31, H * 0.88, 12, 0.4);
    ctx.fillStyle = dark ? "#0f2a33" : "#1d3b4a";
    ctx.fillRect(W * 0.42, H * 0.8, W * 0.18, H * 0.13);
    ctx.fillStyle = dark ? "#7fe0ff" : "#9fd8ea";
    for (let i = 0; i < 3; i++) {
      ctx.fillRect(W * 0.44, H * 0.83 + i * 9, W * (0.06 + i * 0.03), 3);
    }
    ctx.fillStyle = "#d42a1e";
    ctx.beginPath();
    ctx.arc(W * 0.67, H * 0.88, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(W * 0.8, H * 0.86);
    ctx.rotate(-0.12);
    ctx.fillStyle = dark ? "#8a8a80" : "#f4f1e6";
    ctx.fillRect(-26, -18, 52, 40);
    ctx.fillStyle = "#555";
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(-20, -12 + i * 7, 30 + ((i * 7) % 10), 2);
    }
    ctx.restore();
    return;
  }

  // The snowcat: a wide windscreen over the orange bonnet, levers, a thermos and a reminder.
  const bottom = H * 0.7;
  ctx.fillStyle = dark ? "#6e2a18" : "#d6462a";
  ctx.beginPath();
  ctx.moveTo(W * 0.24, bottom - 22);
  ctx.lineTo(W * 0.76, bottom - 22);
  ctx.lineTo(W * 0.92, bottom);
  ctx.lineTo(W * 0.08, bottom);
  ctx.fill();
  const screen = (c: CanvasRenderingContext2D) => {
    c.moveTo(W * 0.1, 12);
    c.lineTo(W * 0.9, 12);
    c.lineTo(W * 0.96, bottom);
    c.lineTo(W * 0.04, bottom);
    c.closePath();
  };
  frame(screen);
  glare(W * 0.6, W * 0.45);
  wiper(W * 0.5, 16, 1.15, 150);
  dash(bottom + 4);
  for (const x of [W * 0.16, W * 0.84]) {
    ctx.fillStyle = "#121418";
    ctx.beginPath();
    ctx.roundRect(x - 5, H * 0.8, 10, H * 0.2, 4);
    ctx.fill();
    ctx.fillStyle = "#c8281e";
    ctx.beginPath();
    ctx.arc(x, H * 0.8, 9, 0, Math.PI * 2);
    ctx.fill();
  }
  gauge(W * 0.3, H * 0.87, 14, -0.9);
  ctx.save();
  ctx.translate(W * 0.47, H * 0.86);
  ctx.rotate(-0.08);
  ctx.fillStyle = dark ? "#8f8a3a" : "#f5e663";
  ctx.fillRect(-24, -18, 48, 34);
  ctx.fillStyle = "#333";
  ctx.font = "bold 9px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("HUSK", 0, -4);
  ctx.fillText("DIESEL", 0, 8);
  ctx.restore();
  ctx.fillStyle = dark ? "#6d737c" : "#b8bec8";
  ctx.beginPath();
  ctx.roundRect(W * 0.64, H * 0.76, 18, 46, 5);
  ctx.fill();
  ctx.fillStyle = "#c8281e";
  ctx.fillRect(W * 0.64, H * 0.76 - 4, 18, 9);
  ctx.save();
  ctx.translate(W * 0.13, 16);
  ctx.rotate(0.25);
  ctx.fillStyle = "#c8281e";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(44, 0);
  ctx.lineTo(0, 22);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 7px sans-serif";
  ctx.fillText("1982", 3, 9);
  ctx.restore();
}

/** Where the snowcat's cab lands in the picture: a polygon on the model, or a point and its pixels per metre. */
interface CabView {
  poly: (pts: Vec3[]) => [number, number][];
  point: (p: Vec3) => { x: number; y: number; k: number } | null;
}

/**
 * The inside of the snowcat's cab round the view, from where its windows and Gunnar's things sit on
 * the model: it turns with the machine, not with the driver's head.
 */
function drawSnowcatCab(ctx: CanvasRenderingContext2D, view: CabView, night: number) {
  const dark = night > 0.5;
  const interior = dark ? "#14171c" : "#2c3139";
  const trim = dark ? "#1f232a" : "#474e59";
  const edge = dark ? "#0b0d10" : "#1b1e23";
  const path = (pts: [number, number][]) => {
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  const windows = SNOWCAT_WINDOWS.map(view.poly).filter((w) => w.length > 2);

  // The side mirrors are outside the glass, so the frame goes over them.
  for (const m of SNOWCAT_CAB.mirrors) {
    const p = view.point(m);
    const top = view.point([m[0], m[1], m[2] + 0.34]);
    if (p && top) {
      ctx.fillStyle = "#15171b";
      ctx.beginPath();
      ctx.roundRect(p.x - p.k * 0.09, top.y, p.k * 0.18, p.y - top.y, p.k * 0.03);
      ctx.fill();
      ctx.fillStyle = dark ? "#2d3440" : "#8fa4b8";
      ctx.beginPath();
      ctx.roundRect(p.x - p.k * 0.07, top.y + p.k * 0.02, p.k * 0.14, p.y - top.y - p.k * 0.04, p.k * 0.02);
      ctx.fill();
    }
  }

  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  windows.forEach(path);
  ctx.fillStyle = interior;
  ctx.fill("evenodd");
  ctx.beginPath();
  windows.forEach(path);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 5;
  ctx.stroke();

  // A faint sheen on the glass.
  ctx.save();
  ctx.beginPath();
  windows.forEach(path);
  ctx.clip();
  ctx.globalAlpha = dark ? 0.04 : 0.08;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(W * 0.6, 0);
  ctx.lineTo(W * 0.6 + 60, 0);
  ctx.lineTo(W * 0.45 + 60, H);
  ctx.lineTo(W * 0.45, H);
  ctx.fill();
  ctx.restore();

  const [w0, w1] = SNOWCAT_CAB.wiper.map(view.point);
  if (w0 && w1) {
    ctx.lineCap = "round";
    ctx.strokeStyle = "#111317";
    ctx.lineWidth = Math.max(2, w0.k * 0.012);
    ctx.beginPath();
    ctx.moveTo(w0.x, w0.y);
    ctx.lineTo(w1.x, w1.y);
    ctx.stroke();
  }

  const dash = view.poly(SNOWCAT_DASH);
  if (dash.length > 2) {
    ctx.beginPath();
    path(dash);
    ctx.fillStyle = trim;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  for (const l of SNOWCAT_CAB.levers) {
    const base = view.point(l);
    const top = view.point([l[0], l[1], SNOWCAT_CAB.leverTop]);
    if (base && top) {
      ctx.lineCap = "round";
      ctx.strokeStyle = "#121418";
      ctx.lineWidth = top.k * 0.025;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();
      ctx.fillStyle = "#c8281e";
      ctx.beginPath();
      ctx.arc(top.x, top.y, top.k * 0.03, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const gauge = view.point(SNOWCAT_CAB.gauge);
  if (gauge) {
    const r = gauge.k * 0.055;
    ctx.fillStyle = dark ? "#2a3a2a" : "#e8e4d8";
    ctx.beginPath();
    ctx.arc(gauge.x, gauge.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = dark ? "#9cff9c" : "#c0281e";
    ctx.beginPath();
    ctx.moveTo(gauge.x, gauge.y);
    ctx.lineTo(gauge.x + Math.cos(-0.9) * r * 0.8, gauge.y + Math.sin(-0.9) * r * 0.8);
    ctx.stroke();
  }

  const note = view.point(SNOWCAT_CAB.note);
  if (note) {
    ctx.save();
    ctx.translate(note.x, note.y);
    ctx.rotate(-0.08);
    ctx.scale(note.k / 400, note.k / 400);
    ctx.fillStyle = dark ? "#8f8a3a" : "#f5e663";
    ctx.fillRect(-24, -18, 48, 34);
    ctx.fillStyle = "#333";
    ctx.font = "bold 9px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("HUSK", 0, -4);
    ctx.fillText("DIESEL", 0, 8);
    ctx.restore();
  }

  const thermos = view.point(SNOWCAT_CAB.thermos);
  const thermosTop = view.point([SNOWCAT_CAB.thermos[0], SNOWCAT_CAB.thermos[1], SNOWCAT_CAB.thermos[2] + 0.22]);
  if (thermos && thermosTop) {
    const w = thermos.k * 0.08;
    ctx.fillStyle = dark ? "#6d737c" : "#b8bec8";
    ctx.beginPath();
    ctx.roundRect(thermos.x - w / 2, thermosTop.y, w, thermos.y - thermosTop.y, w * 0.25);
    ctx.fill();
    ctx.fillStyle = "#c8281e";
    ctx.fillRect(thermos.x - w / 2, thermosTop.y - w * 0.2, w, w * 0.45);
  }

  const pennant = view.point(SNOWCAT_CAB.pennant);
  if (pennant) {
    ctx.save();
    ctx.translate(pennant.x, pennant.y);
    ctx.rotate(0.25);
    ctx.scale(pennant.k / 400, pennant.k / 400);
    ctx.fillStyle = "#c8281e";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(44, 0);
    ctx.lineTo(0, 22);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 7px sans-serif";
    ctx.fillText("1982", 3, 9);
    ctx.restore();
  }
}
