import { type LargeBuilding } from "./map";
import { hash } from "./render";

type Pt = [number, number];

/** Wall colours by what a building is for; each building takes one by its position. */
const WALLS: Record<string, string[]> = {
  public: ["#c98f4a", "#d8c9a8", "#b8433a", "#e6e2d6", "#c9a045"],
  works: ["#8c96a3", "#6f7f8f", "#a6a29a", "#7d8a80"],
  farm: ["#a8362e", "#a8362e", "#b8433a", "#c9a045", "#8a3b34"],
  homes: ["#e6dcc6", "#c9b79a", "#d9d4cc", "#b8433a"],
};
const USE: Record<string, keyof typeof WALLS> = {
  school: "public", kindergarten: "public", civic: "public", hospital: "public", office: "public", commercial: "public",
  retail: "public", church: "public", public: "public", college: "public", university: "public",
  warehouse: "works", industrial: "works", garages: "works", garage: "works", parking: "works", service: "works", roof: "works",
  barn: "farm", farm_auxiliary: "farm", farm: "farm", stable: "farm", cowshed: "farm",
  apartments: "homes", residential: "homes", terrace: "homes", dormitory: "homes",
};
/** Floors when the map does not say: a school or a block of flats stands taller than a barn. */
const FLOORS: Record<string, number> = { school: 2, apartments: 3, dormitory: 3, hospital: 3, office: 2, residential: 2 };

const OUTLINE = "#3a2a26";
const ROOF_EDGE = "#5b6270";
const WINDOW = "#ffd75e";

export interface BuildingLook {
  wall: string;
  floors: number;
  windows: boolean;
  /** How tall the walls stand, in map pixels; by default from the floors. */
  height?: number;
  /** How high a ridged roof rises above the walls, in map pixels; by default from the building's width. */
  ridge?: number;
}

/** How a large building looks: the colour of its walls, its floors, and whether it has rows of windows. */
export function buildingLook(b: LargeBuilding): BuildingLook {
  const [x, y] = b.pts[0];
  const use = USE[b.kind] ?? "public";
  const palette = WALLS[use];
  return {
    wall: palette[Math.floor(hash(Math.floor(x * 7), Math.floor(y * 7), 81) * palette.length)],
    floors: b.levels ?? FLOORS[b.kind] ?? 1,
    windows: use === "public" || use === "homes",
  };
}

const shade = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(Math.min(255, v * k)));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};

/** The building's outline in map pixels, clockwise on screen (x right, y down). */
function outline(b: LargeBuilding, px: number): Pt[] {
  const pts = b.pts.map(([x, y]): Pt => [x * px, y * px]);
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [a, c] = [pts[i], pts[(i + 1) % pts.length]];
    area += a[0] * c[1] - c[0] * a[1];
  }
  return area > 0 ? pts : pts.reverse();
}

/** Where a building's front stands on the map, for drawing it among the trees and houses: the south-most point. */
export function buildingFoot(b: LargeBuilding, px: number): { x: number; y: number } {
  return b.pts.reduce((best, [x, y]) => (y * px > best.y ? { x: x * px, y: y * px } : best), { x: 0, y: -Infinity });
}

/** The map pixels a building can cover, its walls and roof included. */
export function buildingBounds(b: LargeBuilding, px: number): { x0: number; y0: number; x1: number; y1: number } {
  const xs = b.pts.map((p) => p[0] * px);
  const ys = b.pts.map((p) => p[1] * px);
  return { x0: Math.min(...xs) - 2, y0: Math.min(...ys) - 24, x1: Math.max(...xs) + 2, y1: Math.max(...ys) + 2 };
}

/** How tall a building's walls stand on the map, in pixels. */
export const wallHeight = (floors: number) => 4 + Math.min(floors, 4) * 2.5;

/**
 * A large building as the map draws its houses: the footprint flat on the ground, walls standing up
 * from it with a row of lit windows for each floor, and a snowy roof, flat or ridged.
 */
export function drawBuilding(ctx: CanvasRenderingContext2D, b: LargeBuilding, px: number, roof: string, look: BuildingLook = buildingLook(b)) {
  const { wall, floors, windows } = look;
  const pts = outline(b, px);
  const wallH = look.height ?? wallHeight(floors);
  const up = ([x, y]: Pt, h: number): Pt => [x, y - h];
  ctx.lineJoin = "round";
  ctx.lineWidth = 1;

  ctx.fillStyle = "rgba(60, 84, 140, 0.22)";
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + 3, y + 1) : ctx.moveTo(x + 3, y + 1)));
  ctx.closePath();
  ctx.fill();

  type Face = { pts: Pt[]; depth: number; fill: string; stroke: string; windows?: [Pt, Pt] };
  const faces: Face[] = [];
  const ridged = b.roof === "gabled" && pts.length === 4;
  // The long sides carry the roof slopes; a ridge runs between the middles of the short ends.
  const long = ridged && Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) >= Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]) ? 0 : 1;
  const ridgeH = !ridged ? 0 : look.ridge ?? Math.min(9, 0.25 * Math.min(...[0, 1].map((i) => Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]))));
  for (let i = 0; i < pts.length; i++) {
    const [a, c] = [pts[i], pts[(i + 1) % pts.length]];
    // Outward, on screen: clockwise points have the outside to the left of each edge.
    const [nx, ny] = [c[1] - a[1], a[0] - c[0]];
    if (ny <= 0) {
      continue;
    }
    const light = nx < 0 ? 1 : 0.82;
    faces.push({ pts: [a, c, up(c, wallH), up(a, wallH)], depth: (a[1] + c[1]) / 2, fill: shade(wall, light), stroke: OUTLINE, windows: windows ? [a, c] : undefined });
    if (ridged && i % 2 !== long) {
      const top = up([(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], wallH + ridgeH);
      faces.push({ pts: [up(a, wallH), up(c, wallH), top], depth: (a[1] + c[1]) / 2 + 0.1, fill: shade(wall, light * 0.95), stroke: OUTLINE });
    }
  }
  if (ridged) {
    // Each long side's slope runs up to the ridge, from the middle of the short end it starts at to
    // that of the one it ends at. The slope facing north lies behind the rest, the one facing south in front.
    const ridge = (i: number): Pt => up([(pts[i % 4][0] + pts[(i + 1) % 4][0]) / 2, (pts[i % 4][1] + pts[(i + 1) % 4][1]) / 2], wallH + ridgeH);
    for (const side of [long, long + 2]) {
      const [a, c] = [pts[side], pts[(side + 1) % 4]];
      const south = c[0] < a[0];
      faces.push({ pts: [up(a, wallH), up(c, wallH), ridge(side + 1), ridge(side + 3)], depth: south ? Infinity : -Infinity, fill: south ? roof : shade(roof, 0.9), stroke: ROOF_EDGE });
    }
  } else {
    faces.push({ pts: pts.map((p) => up(p, wallH)), depth: Infinity, fill: roof, stroke: ROOF_EDGE });
  }
  faces.sort((p, q) => p.depth - q.depth);
  for (const f of faces) {
    ctx.beginPath();
    f.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = f.fill;
    ctx.fill();
    ctx.strokeStyle = f.stroke;
    ctx.stroke();
    if (f.windows) {
      const [a, c] = f.windows;
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const n = Math.floor(len / 4.5);
      ctx.fillStyle = WINDOW;
      for (let floor = 0; floor < Math.min(floors, 4) && n > 0; floor++) {
        const h = 2.5 + floor * 2.5;
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n;
          ctx.fillRect(Math.round(a[0] + (c[0] - a[0]) * t - 0.75), Math.round(a[1] + (c[1] - a[1]) * t - h - 1), 1.5, 1.5);
        }
      }
    }
  }
}

/** A house on a building tile: its footprint in map pixels, how it looks, and where its chimney and a front window are. */
export interface House {
  footprint: LargeBuilding;
  look: BuildingLook;
  chimney: Pt;
  window: Pt;
}

const HOUSE_WALLS = ["#b8433a", "#b8433a", "#c9a045", "#eef0f0", "#8a3b34"];
/** The roof of each wall colour once the snow has melted off it. */
export const HOUSE_ROOFS = ["#4a4a50", "#6b3a30", "#4a4a50", "#5a5048", "#3e4048"];

/**
 * The house on a building tile, stood where the flat house sprite stood: (x, y) is its left edge and
 * ground line. Each is turned a little, and some with the gable to the south, so a village is no grid.
 */
export function houseAt(tx: number, ty: number, x: number, y: number): House & { colour: number } {
  const colour = Math.floor(hash(tx, ty, 5) * HOUSE_WALLS.length);
  const [cx, cy] = [x + 7, y - 3.5];
  const gableSouth = hash(tx, ty, 9) < 0.2;
  const long = gableSouth ? 8.5 : 11 + hash(tx, ty, 6) * 2;
  const deep = gableSouth ? 6.5 : 5 + hash(tx, ty, 7);
  const turn = (hash(tx, ty, 8) - 0.5) * 0.7 + (gableSouth ? Math.PI / 2 : 0);
  const u: Pt = [Math.cos(turn), Math.sin(turn)];
  const v: Pt = [-u[1], u[0]];
  const corner = (a: number, b: number): Pt => [cx + (u[0] * long * a + v[0] * deep * b) / 2, cy + (u[1] * long * a + v[1] * deep * b) / 2];
  const look: BuildingLook = { wall: HOUSE_WALLS[colour], floors: 1, windows: true, height: 5, ridge: 3.5 };
  const wallH = look.height!;
  const along = 0.3 + hash(tx, ty, 10) * 0.4;
  const chimney: Pt = [cx + (u[0] * long * (along - 0.5)), cy + (u[1] * long * (along - 0.5)) - wallH - look.ridge!];
  const front = [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)].sort((p, q) => q[1] - p[1]);
  const window: Pt = [(front[0][0] + front[1][0]) / 2, (front[0][1] + front[1][1]) / 2 - 3.5];
  return { footprint: { kind: "house", roof: "gabled", pts: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)] }, look, chimney, window, colour };
}

/** A house as houseAt gives it, with its chimney standing on the ridge. */
export function drawHouse(ctx: CanvasRenderingContext2D, house: House, roof: string) {
  drawBuilding(ctx, house.footprint, 1, roof, house.look);
  const [x, y] = house.chimney;
  ctx.fillStyle = "#5b4038";
  ctx.fillRect(x - 1, y - 3, 2, 3.5);
}
