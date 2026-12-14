import { region } from "./region";
import { Container, Graphics, Sprite, Text, Texture } from "pixi.js";
import { BuildingLook, drawBuilding, wallHeight } from "./buildings";
import { GameMap, LargeBuilding } from "./map";
import { PX } from "./render";
import { Crossing, RAIL_LEVEL_CROSSING, TrackNetwork } from "./tracks";
import { Weather } from "./weather";

/** Tiles per game hour: 8 km/h, a real snowcat's grooming speed. */
const SPEED = 320;
export const COST_PER_TILE = 10;
const MAX_SHIFT_HOURS = 10;
const MIN_JOB_TILES = 4;
/** The driver looks at the middle of the next few tiles of the route, so a staircase of tiles reads as one diagonal. */
const LOOK_AHEAD = 3;
/** Tiles over which the gaze settles on a new direction. */
const GAZE_TILES = 1;

export const GARAGE_COST = 30_000;
export const SNOWCAT_COST = 50_000;
/** Machines a garage has room for. */
export const MACHINES_PER_GARAGE = 2;
/** Tiles around another machine's goal that a machine leaves to it. */
const CLAIM_RADIUS = 4;
/** How close, in tiles, track must come for a garage's machine to drive onto it. */
export const GARAGE_REACH = 2;

const NAMES = ["Gamle Gunnar", "Snøfrid", "Tråkk-Trine", "Diesel-Dagfinn", "Kari Kjetting", "Preppe-Per", "Belte-Berit", "Fres-Frode", "Spor-Sigrid", "Brøyte-Bjarne"];

/** A name for the machine bought as number `n`, counting from 0: the list round again with "II", "III" and so on. */
const machineName = (n: number) => {
  const round = Math.floor(n / NAMES.length);
  return round === 0 ? NAMES[n] : `${NAMES[n % NAMES.length]} ${"I".repeat(round + 1).replace("IIII", "IV")}`;
};

export type Schedule = "night" | "always";

type State = "home" | "grooming" | "returning";

/** The player at the controls: drive or stand, which way at the next junction, and a U-turn. */
export interface Steering {
  go: boolean;
  turn: -1 | 0 | 1;
  turnAround: boolean;
}

/** Wider than this between the ways on, in radians, and the tile is a junction where the player's choice counts. */
const JUNCTION_SPREAD = 1;
/** Ways bending back further than this are not ways on. */
const MAX_BEND = 2.2;

type Tile = [number, number];

/**
 * The way on along the track from a tile, for a machine at pos facing heading that has just come along trail
 * (newest last, ending with here); turn picks the way at a junction. Null at the end of a track.
 */
function wayOn(tracks: TrackNetwork, here: Tile, trail: Tile[], pos: [number, number], heading: number, turn: -1 | 0 | 1): { next: Tile; junction: boolean } | null {
  const from = trail.length > 1 ? trail[trail.length - 2] : null;
  const bend = ([x, y]: Tile) => {
    const d = Math.atan2(y + 0.5 - pos[1], x + 0.5 - pos[0]) - heading;
    return Math.atan2(Math.sin(d), Math.cos(d));
  };
  const recent = (t: Tile) => trail.some((r) => r[0] === t[0] && r[1] === t[1]);
  const all = tracks.neighbours(...here).filter((n) => !recent(n) && Math.abs(bend(n)) < MAX_BEND);
  // Skip the tiles that only sit beside the one just left: they are the same track, not a way on.
  const ways = all.filter((n) => !from || Math.max(Math.abs(n[0] - from[0]), Math.abs(n[1] - from[1])) > 1);
  const options = ways.length ? ways : all;
  if (!options.length) {
    return null;
  }
  const bends = options.map(bend);
  const junction = Math.max(...bends) - Math.min(...bends) > JUNCTION_SPREAD;
  const t = junction ? turn : 0;
  const score = (b: number) => (t === 0 ? Math.abs(b) : -t * b);
  let best = 0;
  bends.forEach((b, i) => {
    if (score(b) < score(bends[best])) {
      best = i;
    }
  });
  return { next: options[best], junction };
}

export interface Ledger {
  spend(amount: number): boolean;
  /** Something happened out there that people will talk about. */
  notify(text: string, road?: string): void;
}

function inWindow(schedule: Schedule, hourOfDay: number): boolean {
  return schedule === "always" || hourOfDay >= 18 || hourOfDay < 7;
}

const GARAGE_RES = 4;
/** The garage's footprint in tiles, around a point of the tile it stands on, turned a little as the barns are. */
const GARAGE = { cx: 0.6, cy: 0.35, long: 1.75, deep: 1.15, turn: (-12 * Math.PI) / 180 };
const GARAGE_LOOK: BuildingLook = { wall: "#a8382e", floors: 4, windows: false, ridge: 6 };

/** The garage in the style of the map's large buildings, with its doors and sign on the front wall. */
function drawGarage(): Container {
  const { cx, cy, long, deep, turn } = GARAGE;
  const u: [number, number] = [Math.cos(turn), Math.sin(turn)];
  const v: [number, number] = [-u[1], u[0]];
  const corner = (a: number, b: number): [number, number] => [cx + (u[0] * long * a + v[0] * deep * b) / 2, cy + (u[1] * long * a + v[1] * deep * b) / 2];
  const b: LargeBuilding = { kind: "garage", roof: "gabled", pts: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)] };
  const wallH = wallHeight(GARAGE_LOOK.floors);
  const xs = b.pts.map((p) => p[0] * PX);
  const ys = b.pts.map((p) => p[1] * PX);
  const left = Math.min(...xs) - 3;
  const top = Math.min(...ys) - wallH - GARAGE_LOOK.ridge! - 3;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((Math.max(...xs) + 6 - left) * GARAGE_RES);
  canvas.height = Math.ceil((Math.max(...ys) + 3 - top) * GARAGE_RES);
  const g = canvas.getContext("2d")!;
  g.scale(GARAGE_RES, GARAGE_RES);
  g.translate(-left, -top);
  drawBuilding(g, b, PX, "#fbfdff", GARAGE_LOOK);

  // A point on the front wall: t from its west end to its east end, h above the ground, in pixels.
  const [f0, f1] = [corner(-1, 1), corner(1, 1)];
  const wallAt = (t: number, h: number): [number, number] => [(f0[0] + (f1[0] - f0[0]) * t) * PX, (f0[1] + (f1[1] - f0[1]) * t) * PX - h];
  const quad = (t0: number, t1: number, h0: number, h1: number) => {
    g.beginPath();
    for (const [x, y] of [wallAt(t0, h0), wallAt(t1, h0), wallAt(t1, h1), wallAt(t0, h1)]) {
      g.lineTo(x, y);
    }
    g.closePath();
  };
  const door = { t0: 0.1, t1: 0.68, h: wallH - 5.5 };
  quad(door.t0, door.t1, 0, door.h);
  g.fillStyle = "#3a2a26";
  g.fill();
  g.strokeStyle = "#f4f4f4";
  g.lineWidth = 1;
  g.stroke();
  g.strokeStyle = "#6b5a50";
  g.lineWidth = 0.6;
  for (let i = 1; i < 4; i++) {
    const h = (door.h * i) / 4;
    g.beginPath();
    g.moveTo(...wallAt(door.t0 + 0.01, h));
    g.lineTo(...wallAt(door.t1 - 0.01, h));
    g.stroke();
  }
  quad(0.78, 0.88, 0, 6);
  g.fillStyle = "#3a2a26";
  g.fill();
  quad(0.79, 0.87, 7.5, 9);
  g.fillStyle = "#ffd75e";
  g.fill();
  const board = { t0: 0.06, t1: 0.94, h0: wallH - 5, h1: wallH - 0.8 };
  quad(board.t0, board.t1, board.h0, board.h1);
  g.fillStyle = "#8a2a22";
  g.fill();
  g.strokeStyle = "#4a1a14";
  g.lineWidth = 0.8;
  g.stroke();

  const sprite = new Sprite(Texture.from(canvas));
  sprite.scale.set(1 / GARAGE_RES);
  sprite.position.set(left, top);
  const sign = new Text({
    text: "LØYPELAGET",
    style: { fontFamily: "system-ui, sans-serif", fontSize: 3.8, fontWeight: "800", fill: 0xffffff },
    resolution: 4,
  });
  sign.anchor.set(0.5, 0.5);
  sign.position.set(...wallAt(0.5, (board.h0 + board.h1) / 2));
  // Skewed rather than turned, so its letters stand upright on the wall.
  sign.skew.set(0, turn);
  const c = new Container();
  c.addChild(sprite, sign);
  return c;
}

class SnowcatSprite {
  readonly root = new Container();
  readonly body = new Container();
  private readonly treads = new Graphics();
  private readonly beacon = new Graphics();
  private readonly exhaust = new Graphics();
  private treadPhase = 0;
  private time = 0;
  private puffs: { x: number; y: number; age: number }[] = [];

  constructor(colour: number) {
    const hull = new Graphics()
      .roundRect(-12, -5.5, 4.5, 11, 1.5)
      .fill(0x9aa1ab)
      .stroke({ width: 0.8, color: 0x3b3f46 });
    for (let y = -4.5; y <= 4.5; y += 1.5) {
      hull.moveTo(-12, y).lineTo(-13.2, y);
    }
    hull.stroke({ width: 0.6, color: 0x3b3f46 });
    hull
      .roundRect(-6, -4.2, 11, 8.4, 2)
      .fill(colour)
      .stroke({ width: 1, color: 0x3a1410 })
      .roundRect(-0.5, -3.4, 5, 6.8, 1.5)
      .fill(0xf4f6f8)
      .stroke({ width: 0.8, color: 0x3a1410 })
      .roundRect(2.2, -2.8, 2, 5.6, 0.8)
      .fill(0x2b3a4c)
      .roundRect(8, -7.5, 2.2, 15, 1)
      .fill(0xb7bdc6)
      .stroke({ width: 0.8, color: 0x3b3f46 })
      .moveTo(5, -3).lineTo(8, -5.5).moveTo(5, 3).lineTo(8, 5.5)
      .stroke({ width: 0.9, color: 0x3b3f46 });
    this.body.addChild(this.treads, hull, this.beacon);
    this.root.addChild(this.exhaust, this.body);
  }

  update(dt: number, moving: boolean, heading: number, darkness: number) {
    this.time += dt;
    if (moving) {
      this.treadPhase = (this.treadPhase + dt * 14) % 2;
    }
    this.body.rotation = heading;
    this.treads.clear();
    for (const y of [-6.8, 3.6]) {
      this.treads.roundRect(-8, y, 15.5, 3.2, 1.2).fill(0x26292e);
    }
    for (let x = -7.5 + this.treadPhase; x < 7.5; x += 2) {
      for (const y of [-6.8, 3.6]) {
        this.treads.moveTo(x, y).lineTo(x, y + 3.2);
      }
    }
    this.treads.stroke({ width: 0.7, color: 0x5d636c });

    const blink = moving && Math.sin(this.time * 10) > 0;
    this.beacon.clear().circle(-3, 0, 1.6).fill(blink ? 0xffa21f : 0x8a5a1a);
    if (blink && darkness > 0.2) {
      this.beacon.circle(-3, 0, 6).fill({ color: 0xffa21f, alpha: 0.25 * darkness });
    }

    if (moving && Math.random() < dt * 8) {
      const back = { x: Math.cos(heading) * -5, y: Math.sin(heading) * -5 };
      this.puffs.push({ x: back.x, y: back.y - 3, age: 0 });
    }
    this.exhaust.clear();
    for (const p of this.puffs) {
      p.age += dt;
      p.y -= dt * 6;
      p.x += dt * 3;
      this.exhaust.circle(p.x, p.y, 1 + p.age * 3).fill({ color: 0x6e7682, alpha: Math.max(0, 0.5 - p.age * 0.5) });
    }
    this.puffs = this.puffs.filter((p) => p.age < 1);
  }
}

export class Garage {
  readonly sprite: Container;

  constructor(
    readonly x: number,
    readonly y: number,
  ) {
    this.sprite = drawGarage();
    this.sprite.position.set(x * PX, y * PX);
  }

  /** The track tile the machine drives onto, or null if no track comes close enough. */
  entry(tracks: TrackNetwork): [number, number] | null {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let dy = -GARAGE_REACH; dy <= GARAGE_REACH; dy++) {
      for (let dx = -GARAGE_REACH; dx <= GARAGE_REACH; dx++) {
        const d = Math.hypot(dx, dy);
        if (tracks.has(this.x + dx, this.y + dy) && d < bestD) {
          best = [this.x + dx, this.y + dy];
          bestD = d;
        }
      }
    }
    return best;
  }
}

export class Groomer {
  readonly sprite: SnowcatSprite;
  state: State = "home";
  status = "I garasjen";
  /** Position in tile units (tile centres at +0.5). */
  px: number;
  py: number;
  private heading = 0;
  private gaze: [number, number] = [1, 0];
  private path: [number, number][] = [];
  private shift = 0;
  /** Game hours left waiting for a gap in the traffic. */
  private waiting = 0;
  private onRoad = false;
  groomedTonight = 0;
  totalGroomed = 0;
  /** Stays in the garage until sent out, to save diesel. */
  onCall = false;
  /** Sent out by hand: works the whole shift, whatever the time of day. */
  private ordered = false;
  /** Set while the player drives; the machine then goes where it is steered and grooms what it passes. */
  steering: Steering | null = null;
  /** The last tiles reached, newest last, so a driven machine knows where it came from. */
  private trail: [number, number][] = [];

  constructor(
    readonly name: string,
    readonly garage: Garage,
    colour: number,
    /** The whole fleet, this machine included, so it leaves to the others the track they are heading for. */
    private readonly fleet: readonly Groomer[] = [],
  ) {
    this.sprite = new SnowcatSprite(colour);
    this.px = garage.x + 0.6;
    this.py = garage.y + 0.5;
    this.sprite.root.visible = false;
  }

  get tile(): [number, number] {
    return [Math.floor(this.px), Math.floor(this.py)];
  }

  /** The way the machine faces, in radians on the map. */
  get facing(): number {
    return this.heading;
  }

  /** The way the driver looks: the machine's heading, evened out over the last few tiles. */
  get looking(): number {
    return Math.atan2(this.gaze[1], this.gaze[0]);
  }

  private moveBy(dx: number, dy: number, tracks: TrackNetwork) {
    const d = Math.hypot(dx, dy);
    this.px += dx;
    this.py += dy;
    if (d === 0) {
      return;
    }
    const ahead = this.ahead(tracks);
    const [mx, my] = ahead.reduce(([sx, sy], [x, y]) => [sx + x + 0.5, sy + y + 0.5], [0, 0]).map((v) => v / (ahead.length || 1));
    const [tx, ty] = ahead.length ? [mx - this.px, my - this.py] : [dx, dy];
    const tl = Math.hypot(tx, ty) || 1;
    const a = 1 - Math.exp(-d / GAZE_TILES);
    this.gaze = [this.gaze[0] * (1 - a) + (tx / tl) * a, this.gaze[1] * (1 - a) + (ty / tl) * a];
  }

  /** The next few tiles the machine will drive: its planned route, or for the player, the track ahead as steered. */
  private ahead(tracks: TrackNetwork): Tile[] {
    if (!this.steering || !this.path.length) {
      return this.path.slice(0, LOOK_AHEAD);
    }
    const out: Tile[] = [this.path[0]];
    let trail: Tile[] = [...this.trail, this.path[0]];
    let pos: [number, number] = [this.px, this.py];
    let turn = this.steering.turn;
    while (out.length < LOOK_AHEAD) {
      const here = out[out.length - 1];
      const centre: [number, number] = [here[0] + 0.5, here[1] + 0.5];
      const heading = Math.atan2(centre[1] - pos[1], centre[0] - pos[0]);
      const way = wayOn(tracks, here, trail, centre, heading, turn);
      if (!way) {
        break;
      }
      turn = way.junction ? 0 : turn;
      out.push(way.next);
      trail = [...trail.slice(-3), way.next];
      pos = centre;
    }
    return out;
  }

  update(hours: number, now: number, hourOfDay: number, schedule: Schedule, tracks: TrackNetwork, weather: Weather, ledger: Ledger) {
    if (this.state === "home") {
      this.considerLeaving(now, hourOfDay, schedule, tracks, weather);
      return;
    }
    this.shift += hours;
    let budget = hours * SPEED;
    // A stretch can end mid-step: carry on with the time left, or long frames would lose it.
    for (let legs = 0; legs < 64; legs++) {
      while (budget > 0 && this.path.length > 0) {
        if (this.waiting > 0) {
          const w = Math.min(this.waiting, budget / SPEED);
          this.waiting -= w;
          budget -= w * SPEED;
          continue;
        }
        const [tx, ty] = this.path[0];
        if (!tracks.has(tx, ty) && this.state === "grooming") {
          this.path = [];
          break;
        }
        const cx = tx + 0.5;
        const cy = ty + 0.5;
        const dist = Math.hypot(cx - this.px, cy - this.py);
        if (dist > 1e-6) {
          this.heading = Math.atan2(cy - this.py, cx - this.px);
        }
        if (dist <= budget) {
          this.moveBy(cx - this.px, cy - this.py, tracks);
          budget -= dist;
          this.path.shift();
          const from = this.trail.at(-1);
          this.trail = [...this.trail.slice(-3), [tx, ty]];
          const atGrade = tracks.has(tx, ty) && tracks.crossing[tracks.index(tx, ty)] === Crossing.AtGrade;
          if (atGrade && !this.onRoad) {
            this.crossRoad(tx, ty, tracks, ledger);
          }
          this.onRoad = atGrade;
          // On a diagonal step the blade also covers the track in the corner between the two tiles.
          const covered: [number, number][] = this.steering && from && from[0] !== tx && from[1] !== ty ? [[tx, from[1]], [from[0], ty], [tx, ty]] : [[tx, ty]];
          if (this.state === "grooming" && !covered.every(([x, y]) => this.groomTile(x, y, tracks, weather, now, ledger))) {
            this.status = "Tom for dieselpenger, kjører hjem";
            this.steering = null;
            this.headHome(tracks);
            continue;
          }
        } else {
          this.moveBy(((cx - this.px) / dist) * budget, ((cy - this.py) / dist) * budget, tracks);
          budget = 0;
        }
      }
      if (this.path.length > 0 || budget <= 0) {
        return;
      }
      if (this.state === "returning") {
        this.park();
        return;
      }
      if (this.steering) {
        if (!this.steering.go) {
          this.status = this.status === "Enden av løypa, snu" ? this.status : "Står stille";
          return;
        }
        const next = this.nextDriven(tracks);
        if (!next) {
          return;
        }
        this.path = [next];
        continue;
      }
      const outOfTime = this.shift >= MAX_SHIFT_HOURS || (!this.ordered && !inWindow(schedule, hourOfDay));
      const next = outOfTime ? null : this.findWork(tracks, weather, now);
      if (next) {
        this.path = next;
        this.status = "Prepper";
      } else {
        this.status = outOfTime ? "Skiftet er over, kjører hjem" : "Ferdig, kjører hjem";
        this.headHome(tracks);
      }
    }
  }

  /** False when the diesel money has run out. */
  private groomTile(x: number, y: number, tracks: TrackNetwork, weather: Weather, now: number, ledger: Ledger): boolean {
    if (!tracks.has(x, y) || !tracks.needsGrooming(x, y, weather, now)) {
      return true;
    }
    if (!ledger.spend(COST_PER_TILE)) {
      return false;
    }
    tracks.groom(x, y, weather, now);
    this.groomedTonight++;
    this.totalGroomed++;
    return true;
  }

  /** Where the player's steering takes the machine from this tile: on along the track, the chosen way at a junction, or back. */
  private nextDriven(tracks: TrackNetwork): Tile | null {
    const steer = this.steering!;
    const here = this.tile;
    if (steer.turnAround) {
      steer.turnAround = false;
      const from = this.trail.length > 1 ? this.trail[this.trail.length - 2] : null;
      this.heading += Math.PI;
      this.gaze = [-this.gaze[0], -this.gaze[1]];
      this.trail = [here];
      return from && tracks.has(...from) ? from : this.nextDriven(tracks);
    }
    const way = wayOn(tracks, here, this.trail, [this.px, this.py], this.heading, steer.turn);
    if (!way) {
      steer.go = false;
      this.status = "Enden av løypa, snu";
      return null;
    }
    if (way.junction) {
      steer.turn = 0;
    }
    this.status = "Du kjører";
    return way.next;
  }

  /** Take the controls, sending the machine out first if it is at home; null when it can go, or why it cannot. */
  takeControls(tracks: TrackNetwork): string | null {
    if (this.state === "home") {
      const entry = this.garage.entry(tracks);
      if (!entry) {
        return "Garasjen er ikke koblet til løypenettet.";
      }
      this.ordered = true;
      this.leave(entry);
    }
    this.state = "grooming";
    this.path = this.path.slice(0, 1);
    this.trail = [this.tile];
    this.steering = { go: true, turn: 0, turnAround: false };
    this.status = "Du kjører";
    return null;
  }

  /** Hand the machine back to its driver, who carries on grooming what needs it. */
  releaseControls() {
    this.steering = null;
  }

  private crossRoad(x: number, y: number, tracks: TrackNetwork, ledger: Ledger) {
    const traffic = tracks.atGradeTraffic(x, y);
    this.waiting = Math.random() * traffic.groomerWait;
    if (this.waiting > 0.1) {
      this.status = traffic === RAIL_LEVEL_CROSSING ? "Venter ved bommen på planovergangen" : "Venter på en luke i trafikken";
    }
    if (Math.random() < traffic.incident) {
      const road = tracks.roadName(x, y) ?? region.names.mainRoad;
      ledger.notify(
        `🚜 ${this.name} sperret ${road} i ${2 + Math.floor(Math.random() * 9)} minutter. Vogntogsjåførene var ikke imponert.`,
        road,
      );
    }
  }

  private considerLeaving(now: number, hourOfDay: number, schedule: Schedule, tracks: TrackNetwork, weather: Weather) {
    const entry = this.garage.entry(tracks);
    if (!entry) {
      this.status = "Garasjen er ikke koblet til løypenettet";
      return;
    }
    if (this.onCall) {
      this.status = "I garasjen (på vent)";
      return;
    }
    if (!inWindow(schedule, hourOfDay)) {
      this.status = "I garasjen (venter på kvelden)";
      return;
    }
    if (this.needy(entry, tracks, weather, now) < MIN_JOB_TILES) {
      this.status = "I garasjen (alt er fint)";
      return;
    }
    this.leave(entry);
  }

  private needy(entry: [number, number], tracks: TrackNetwork, weather: Weather, now: number): number {
    return this.reachable(entry, tracks).filter(([x, y]) => tracks.needsGrooming(x, y, weather, now)).length;
  }

  /** Send the machine out now for one shift, day or night; the reason it stays home, or null once it is off. */
  dispatch(tracks: TrackNetwork, weather: Weather, now: number): string | null {
    if (this.state !== "home") {
      return `${this.name} er allerede ute.`;
    }
    const entry = this.garage.entry(tracks);
    if (!entry) {
      return "Garasjen er ikke koblet til løypenettet.";
    }
    if (this.needy(entry, tracks, weather, now) === 0) {
      return "Løypene er fine, det er ingenting å preppe.";
    }
    this.ordered = true;
    this.leave(entry);
    return null;
  }

  /** Call the machine home from wherever it is. */
  recall(tracks: TrackNetwork) {
    if (this.state === "grooming") {
      this.status = "Kalt hjem, kjører til garasjen";
      this.headHome(tracks);
    }
  }

  private leave(entry: [number, number]) {
    this.state = "grooming";
    this.status = "Prepper";
    this.shift = 0;
    this.groomedTonight = 0;
    this.sprite.root.visible = true;
    this.path = [entry];
  }

  private reachable(start: [number, number], tracks: TrackNetwork): [number, number][] {
    const seen = new Set([`${start[0]},${start[1]}`]);
    const out: [number, number][] = [start];
    for (let i = 0; i < out.length; i++) {
      for (const n of tracks.neighbours(...out[i])) {
        const k = `${n[0]},${n[1]}`;
        if (!seen.has(k)) {
          seen.add(k);
          out.push(n);
        }
      }
    }
    return out;
  }

  /** Breadth-first path along the track to the nearest tile matching goal. */
  private pathTo(tracks: TrackNetwork, goal: (x: number, y: number) => boolean): [number, number][] | null {
    const start = this.tile;
    if (!tracks.has(...start)) {
      return null;
    }
    const prev = new Map<string, [number, number] | null>([[`${start[0]},${start[1]}`, null]]);
    const queue: [number, number][] = [start];
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i];
      if (i > 0 && goal(...cur)) {
        const path: [number, number][] = [];
        for (let p: [number, number] | null = cur; p && (p[0] !== start[0] || p[1] !== start[1]); p = prev.get(`${p[0]},${p[1]}`)!) {
          path.unshift(p);
        }
        return path;
      }
      for (const n of tracks.neighbours(...cur)) {
        const k = `${n[0]},${n[1]}`;
        if (!prev.has(k)) {
          prev.set(k, cur);
          queue.push(n);
        }
      }
    }
    return null;
  }

  /** Where the machine is heading while it works, or null. */
  get goal(): [number, number] | null {
    return this.state === "grooming" && this.path.length > 0 ? this.path[this.path.length - 1] : null;
  }

  private findWork(tracks: TrackNetwork, weather: Weather, now: number): [number, number][] | null {
    const here = this.tile;
    if (tracks.has(...here) && tracks.needsGrooming(...here, weather, now)) {
      return [here];
    }
    const claimed = this.fleet.filter((g) => g !== this).map((g) => g.goal).filter((t): t is [number, number] => t !== null);
    const free = (x: number, y: number) => claimed.every(([cx, cy]) => Math.max(Math.abs(cx - x), Math.abs(cy - y)) > CLAIM_RADIUS);
    return (
      this.pathTo(tracks, (x, y) => tracks.needsGrooming(x, y, weather, now) && free(x, y)) ??
      this.pathTo(tracks, (x, y) => tracks.needsGrooming(x, y, weather, now))
    );
  }

  private headHome(tracks: TrackNetwork) {
    this.state = "returning";
    const entry = this.garage.entry(tracks);
    const home: [number, number] = [this.garage.x, this.garage.y];
    const [ex, ey] = entry ?? home;
    const route = entry ? this.pathTo(tracks, (x, y) => x === ex && y === ey) : null;
    this.path = [...(route ?? []), home];
  }

  private park() {
    this.state = "home";
    this.steering = null;
    this.ordered = false;
    this.sprite.root.visible = false;
    this.px = this.garage.x + 0.6;
    this.py = this.garage.y + 0.5;
    this.status = `I garasjen (preppet ${((this.groomedTonight * 25) / 1000).toFixed(1)} km sist tur)`;
  }

  animate(dt: number, darkness: number) {
    this.sprite.update(dt, this.state !== "home", this.heading, darkness);
    this.sprite.root.position.set(this.px * PX, this.py * PX);
  }

  /** Headlight cone in world pixels, drawn above the night overlay. */
  drawLights(g: Graphics, darkness: number) {
    if (this.state === "home" || darkness < 0.05) {
      return;
    }
    const x = this.px * PX;
    const y = this.py * PX;
    const a = this.heading;
    const reach = 46;
    const spread = 0.42;
    g.moveTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8)
      .lineTo(x + Math.cos(a - spread) * reach, y + Math.sin(a - spread) * reach)
      .lineTo(x + Math.cos(a + spread) * reach, y + Math.sin(a + spread) * reach)
      .closePath()
      .fill({ color: 0xfff1b0, alpha: 0.28 * darkness });
  }
}

const COLOURS = [0xc8342b, 0xe8791a, 0x2f7d4a, 0x2f5fb0, 0x8a3fa0, 0xc8a02b];

export class Fleet {
  readonly garages: Garage[] = [];
  readonly groomers: Groomer[] = [];
  readonly garageLayer = new Container();
  readonly machineLayer = new Container();
  readonly lights = new Graphics();
  schedule: Schedule = "night";

  constructor(private readonly map: GameMap) {}

  get nextGarageCost(): number {
    // The club already owns Gamle Gunnar; it only needs somewhere to keep him.
    return this.garages.length === 0 ? 0 : GARAGE_COST;
  }

  canPlace(x: number, y: number, tracks: TrackNetwork): boolean {
    return (
      this.map.inside(x, y) &&
      !tracks.has(x, y) &&
      tracks.cost(x, y) !== null &&
      !this.garages.some((g) => Math.abs(g.x - x) < 3 && Math.abs(g.y - y) < 3)
    );
  }

  addGarage(x: number, y: number): Garage {
    const garage = new Garage(x, y);
    this.garages.push(garage);
    this.garageLayer.addChild(garage.sprite);
    return garage;
  }

  machinesAt(garage: Garage): Groomer[] {
    return this.groomers.filter((g) => g.garage === garage);
  }

  hasRoom(garage: Garage): boolean {
    return this.machinesAt(garage).length < MACHINES_PER_GARAGE;
  }

  /** A new machine, kept in `garage`. */
  addMachine(garage: Garage): Groomer {
    const n = this.groomers.length;
    const groomer = new Groomer(machineName(n), garage, COLOURS[n % COLOURS.length], this.groomers);
    this.groomers.push(groomer);
    this.machineLayer.addChild(groomer.sprite.root);
    return groomer;
  }

  update(hours: number, now: number, hourOfDay: number, tracks: TrackNetwork, weather: Weather, ledger: Ledger) {
    if (hours <= 0) {
      return;
    }
    // Long frames at high speed are split so a machine never skips past a junction decision.
    const steps = Math.max(1, Math.ceil(hours / 0.1));
    for (let s = 0; s < steps; s++) {
      for (const g of this.groomers) {
        g.update(hours / steps, now - hours + (s + 1) * (hours / steps), hourOfDay, this.schedule, tracks, weather, ledger);
      }
    }
  }

  animate(dt: number, darkness: number) {
    this.lights.clear();
    for (const g of this.groomers) {
      g.animate(dt, darkness);
      g.drawLights(this.lights, darkness);
    }
  }
}
