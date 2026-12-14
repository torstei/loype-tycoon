import { Graphics } from "pixi.js";
import { GameMap } from "./map";
import { houseAt } from "./buildings";
import { hash, housePosition, PX } from "./render";
import { Flag, Terrain } from "./terrain";

/** Tiles between street lights: every 50 m on the main roads, sparser on village roads. */
const LAMP_SPACING = [6, 6, 4, 2];
/** Most Norwegians leave the outside light on; a few do not. */
const LIT_HOUSES = 0.8;
const WARM = 0xffd98a;
/** How tall street lamps stand on the map, in pixels: those on the main roads over a house's ridge. */
export const MAIN_POLE = 11;
export const VILLAGE_POLE = 7;

/** Where a lamp's pole stands, in map pixels, for drawing it among the houses and trees. */
export function lampFoot(l: StreetLamp, px: number): { x: number; y: number } {
  const reach = l.main ? 5 : 0;
  return { x: l.x * px + l.nx * reach, y: l.y * px + l.ny * reach };
}

/** A street lamp's pole, arm and head, standing up from the roadside as the houses do. Its light is in nightLights. */
export function drawLampPost(ctx: CanvasRenderingContext2D, l: StreetLamp, px: number) {
  const [x, y] = [l.x * px, l.y * px];
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#3a4048";
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (l.main) {
    const [bx, by] = [x + l.nx * 5, y + l.ny * 5];
    ctx.moveTo(bx, by);
    ctx.lineTo(bx, by - MAIN_POLE);
    ctx.lineTo(x - l.nx * 1.5, y - l.ny * 1.5 - MAIN_POLE);
    ctx.stroke();
    ctx.strokeStyle = "#2b3038";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x + l.nx * 0.5, y + l.ny * 0.5 - MAIN_POLE);
    ctx.lineTo(x - l.nx * 2, y - l.ny * 2 - MAIN_POLE);
    ctx.stroke();
  } else {
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - VILLAGE_POLE);
    ctx.stroke();
    ctx.fillStyle = "#2b3038";
    ctx.beginPath();
    ctx.ellipse(x, y - VILLAGE_POLE - 0.3, 1.6, 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

const builtUp = (map: GameMap, x: number, y: number) => {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (!map.inside(tx, ty) || map.terrainAt(tx, ty) !== Terrain.Built) {
    return false;
  }
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (map.inside(tx + dx, ty + dy) && map.has(tx + dx, ty + dy, Flag.Building)) {
        return true;
      }
    }
  }
  return false;
};

export interface StreetLamp {
  x: number;
  y: number;
  /** Across the road, towards the side the lamp stands on. */
  nx: number;
  ny: number;
  main: boolean;
}

const lampsOf = new WeakMap<GameMap, StreetLamp[]>();

/** Street lamps in tile units: every 50 m on the main roads, sparser through built-up areas. */
export function streetLamps(map: GameMap): StreetLamp[] {
  let lamps = lampsOf.get(map);
  if (!lamps) {
    lamps = placeLamps(map);
    lampsOf.set(map, lamps);
  }
  return lamps;
}

function placeLamps(map: GameMap): StreetLamp[] {
  const out: StreetLamp[] = [];
  for (const line of map.lines) {
    if (line.kind !== "road_name") {
      continue;
    }
    const traffic = line.traffic ?? 1;
    const main = traffic >= 3;
    const spacing = LAMP_SPACING[traffic];
    let carry = 0;
    for (let i = 1; i < line.pts.length; i++) {
      const [ax, ay] = line.pts[i - 1];
      const [bx, by] = line.pts[i];
      const len = Math.hypot(bx - ax, by - ay);
      if (len === 0) {
        continue;
      }
      const nx = -(by - ay) / len;
      const ny = (bx - ax) / len;
      for (let d = carry; d < len; d += spacing) {
        const x = ax + ((bx - ax) * d) / len;
        const y = ay + ((by - ay) * d) / len;
        if (main) {
          out.push({ x: x + nx * 0.3, y: y + ny * 0.3, nx, ny, main });
        } else if (builtUp(map, x + nx * 0.45, y + ny * 0.45)) {
          out.push({ x: x + nx * 0.45, y: y + ny * 0.45, nx, ny, main });
        }
      }
      carry = (carry - len) % spacing;
      carry = carry < 0 ? carry + spacing : carry;
    }
  }
  return out;
}

/**
 * Outside lights on the houses and street lights along the main roads, and along smaller roads
 * where people live. Drawn once; fade in with the dark by setting the alpha.
 */
export function nightLights(map: GameMap): Graphics {
  const lamps: [number, number][] = [];
  const posts: [number, number][] = [];
  const heads: { x: number; y: number; nx: number; ny: number }[] = [];
  for (const l of streetLamps(map)) {
    if (l.main) {
      heads.push({ x: l.x * PX, y: l.y * PX, nx: l.nx, ny: l.ny });
    } else {
      posts.push([l.x * PX, l.y * PX]);
    }
  }
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      if (map.has(tx, ty, Flag.Building) && !map.has(tx, ty, Flag.Road | Flag.LargeBuilding) && hash(tx, ty, 61) < LIT_HOUSES) {
        const at = housePosition(tx, ty);
        const [x, y] = houseAt(tx, ty, at.x, at.y).window;
        lamps.push([x, y]);
      }
    }
  }
  const g = new Graphics();
  for (const [r, a] of [[PX * 0.9, 0.08], [PX * 0.5, 0.12]]) {
    for (const [x, y] of lamps) {
      g.circle(x, y, r);
    }
    for (const [x, y] of posts) {
      g.circle(x, y, r * 1.1);
    }
    g.fill({ color: WARM, alpha: a });
  }
  for (const [r, a] of [[PX * 0.8, 0.09], [PX * 0.45, 0.14]]) {
    for (const h of heads) {
      g.circle(h.x - h.nx * 5, h.y - h.ny * 5, r);
    }
    g.fill({ color: WARM, alpha: a });
  }
  for (const h of heads) {
    g.circle(h.x - h.nx * 4.5, h.y - h.ny * 4.5, 3);
  }
  g.fill({ color: 0xfff1c8, alpha: 0.45 });

  for (const [x, y] of lamps) {
    g.circle(x, y, 1.2);
  }
  for (const [x, y] of posts) {
    g.circle(x, y - VILLAGE_POLE, 1.3);
  }
  for (const h of heads) {
    g.circle(h.x - h.nx * 0.8, h.y - h.ny * 0.8 - MAIN_POLE + 1.5, 1);
  }
  g.fill({ color: 0xfff6d8, alpha: 0.95 });
  g.alpha = 0;
  return g;
}
