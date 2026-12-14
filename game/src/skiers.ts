import { Container, Graphics, Sprite, Text } from "pixi.js";
import { BAKE, headlampOffset, skierFrame, UNITS_PER_METRE, type SkierLook } from "./skiersprites";
import type { Outfit } from "./skiermodel";
import { GameClock, holiday, isWeekend, sunTimes } from "./clock";
import { GameMap } from "./map";
import { PX } from "./render";
import { Flag } from "./terrain";
import { Crossing, RAIL_LEVEL_CROSSING, roadTraffic, TrackNetwork } from "./tracks";
import { coldAppetite, Kiosk, KIOSK_REACH, kioskDraw } from "./kiosk";
import { Weather } from "./weather";

export type TrailheadKind = "station" | "parking" | "homes" | "lift";

export interface Trailhead {
  kind: TrailheadKind;
  name: string;
  x: number;
  y: number;
  /** Station: skiers per train. Parking and homes: skiers per hour at a busy peak. */
  rate: number;
  /** How far from x, y the catchment stretches, in tiles. */
  reach: number;
  /** Neighbourhoods: how many houses, and how many of them are within walking distance of a track. */
  houses: number;
  served: number;
  houseTiles: [number, number][];
  /** Tiles where a track counts as reachable on foot. */
  catchment: Set<number>;
  entry: [number, number] | null;
  /** Track tiles reachable from the entry. */
  network: number;
  today: number;
}

interface SkierKind {
  name: string;
  speed: number;
  minTiles: number;
  maxTiles: number;
  donation: number;
  /** How much worse a poor track feels to this kind of skier. */
  fussiness: number;
  slopeDislike: number;
  wear: number;
  jacket: number[];
  scale: number;
}

const KINDS: Record<"family" | "fitness" | "racer", SkierKind> = {
  family: { name: "søndagsfamilie", speed: 30, minTiles: 50, maxTiles: 120, donation: 30, fussiness: 0.6, slopeDislike: 1.5, wear: 0.0015, jacket: [0xe8591a, 0xf2c12e, 0x3aa35a, 0xd64a8a], scale: 1.1 },
  fitness: { name: "mosjonist", speed: 48, minTiles: 110, maxTiles: 280, donation: 25, fussiness: 1, slopeDislike: 0.5, wear: 0.002, jacket: [0x2f5fb0, 0xc8342b, 0x23323d, 0x6a3fa0], scale: 1.2 },
  racer: { name: "lycraløper", speed: 70, minTiles: 240, maxTiles: 520, donation: 6, fussiness: 1.8, slopeDislike: 0, wear: 0.003, jacket: [0xf7e01a, 0x18c0d8, 0xff3fa0], scale: 1.2 },
};

const COMPLAINTS = {
  icy: ["Au! Is!", "Hvem har strødd skøytebane her?", "Glassføre. Takk for det."],
  snowed: ["Hvor ble sporet av?", "Brøyt da, folkens!", "Jeg ser ikke sporet!"],
  bare: ["Steinføre…", "Mine stakkars ski!", "Er dette en grusvei?"],
  worn: ["Sporet er helt nedkjørt.", "Har dere glemt løypemaskina?"],
  fresh: ["Nydelig spor!", "Dette er livet!", "Strålende preppet!", "Rett i Vipps-en!"],
  short: ["Var det alt?", "Rundt og rundt og rundt…"],
  road: ["Ta av skiene, ta på skiene…", "Bilene stopper ikke for skiløpere!", "Hvem legger løype over en bilvei?", "Asfalt. Mine stakkars ski."],
  moose: ["Elgen har vært her igjen!", "Hull i sporet. Takk, elg.", "Klassisk spor med elgmønster.", "Noen bør snakke med den elgen."],
  rail: ["Bommen er nede. Igjen.", "Ti minutter for ett godstog!", "Planovergang med ski på beina. Det er sånt man forteller barnebarna om.", "Toget var forsinket, så nå venter vi på det også."],
  trunk: ["Et vogntog! Et VOGNTOG!", "Jeg har stått her i ti minutter!", "Hvem fant på å legge løypa over riksveien?!", "Livet passerte revy. To ganger."],
};

const MAX_VERDICTS = 5000;
/** A trip to a cabin is that much better. */
const CABIN_BONUS = 1.15;
/** How much more likely a skier takes the turn that leads towards a cabin they can still reach. */
const CABIN_PULL = 3;

function pick<T>(xs: T[]): T {
  return xs[Math.floor(Math.random() * xs.length)];
}

const PANTS = 0x23323d;
const SKIN = 0xf2c9a0;

export interface Looks {
  beard?: number;
  poles?: boolean;
  /** Drawn from the 3D model in this kind's kit, instead of the drawn figure. */
  outfit?: Outfit;
}

function stick(length: number, width: number, colour: number): Graphics {
  return new Graphics().moveTo(0, 0).lineTo(0, length).stroke({ width, color: colour, cap: "round" });
}

/** Side view, facing right, feet at the origin. */
class SideFigure {
  readonly root = new Container();
  private readonly legs = [0, 1].map(() => stick(5, 1.5, PANTS));
  private readonly arms: Graphics[];
  private readonly poles = [0, 1].map(() => stick(8, 0.6, 0x55606b));

  constructor(jacket: number, hat: number, looks: Looks) {
    this.arms = [0, 1].map(() => stick(3.2, 1.2, jacket));
    const body = new Container();
    const beard = new Graphics();
    if (looks.beard !== undefined) {
      beard.poly([0.2, -5.2, 2.3, -5.4, 1.6, -3.4, 0.6, -3.8]).fill(looks.beard);
    }
    body.addChild(
      new Graphics().roundRect(-1.4, -4.2, 2.8, 4.6, 1.2).fill(jacket).stroke({ width: 0.6, color: 0x1d1d22 }),
      new Graphics()
        .circle(0.6, -5.8, 1.5)
        .fill(SKIN)
        .stroke({ width: 0.5, color: 0x5a3c25 })
        .poly([-1, -6.2, 0.6, -8.2, 2.2, -6.2])
        .fill(hat)
        .circle(0.6, -8.4, 0.7)
        .fill(0xffffff),
      beard,
    );
    body.position.set(0, -5);
    body.rotation = 0.25;
    for (const leg of this.legs) leg.position.set(0, -5);
    for (const arm of this.arms) arm.position.set(0.4, -8.8);
    for (const pole of this.poles) pole.position.set(0.4, -8.8);
    this.root.addChild(this.poles[1], this.arms[1], this.legs[1], this.legs[0], body, this.arms[0], this.poles[0]);
    for (const pole of this.poles) pole.visible = looks.poles !== false;
  }

  pose(s: number) {
    for (const [i, sign] of [[0, 1], [1, -1]] as const) {
      this.legs[i].rotation = -s * 0.45 * sign;
      this.arms[i].rotation = s * 0.9 * sign;
      // Poles plant behind the hand of the arm swinging back.
      this.poles[i].rotation = s * 0.6 * sign + 0.25;
    }
  }
}

/** Seen from in front (coming towards the viewer) or from behind (skiing away). */
class EndFigure {
  readonly root = new Container();
  private readonly legs = [0, 1].map(() => stick(5, 1.5, PANTS));
  private readonly arms: Graphics[];
  private readonly poles = [0, 1].map(() => new Graphics());

  constructor(jacket: number, hat: number, front: boolean, looks: Looks) {
    this.arms = [0, 1].map(() => stick(3.2, 1.2, jacket));
    this.legs.forEach((leg, i) => leg.position.set(i === 0 ? -0.9 : 0.9, -5));
    this.arms.forEach((arm, i) => arm.position.set(i === 0 ? -1.7 : 1.7, -8.6));
    const head = new Graphics().circle(0, -10.4, 1.5).fill(front ? SKIN : 0x6b4a2f).stroke({ width: 0.5, color: 0x5a3c25 });
    if (front) {
      head.circle(-0.55, -10.5, 0.25).circle(0.55, -10.5, 0.25).fill(0x23323d);
      if (looks.beard !== undefined) {
        head.poly([-1.4, -10, 1.4, -10, 0.9, -8.1, 0, -7.6, -0.9, -8.1]).fill(looks.beard);
      }
    }
    head.poly([-1.6, -11, 0, -13, 1.6, -11]).fill(hat).circle(0, -13.2, 0.7).fill(0xffffff);
    const torso = new Graphics().roundRect(-1.7, -9.2, 3.4, 4.6, 1.2).fill(jacket).stroke({ width: 0.6, color: 0x1d1d22 });
    if (!front) {
      torso.roundRect(-1.1, -8.6, 2.2, 2.4, 0.6).fill({ color: 0x000000, alpha: 0.18 });
    }
    this.root.addChild(...this.poles, ...this.legs, torso, ...this.arms, head);
    for (const pole of this.poles) pole.visible = looks.poles !== false;
  }

  pose(s: number) {
    for (const [i, sign] of [[0, 1], [1, -1]] as const) {
      const side = i === 0 ? -1 : 1;
      // Seen end-on, a leg swinging forward mostly just looks shorter.
      this.legs[i].scale.y = 1 - Math.max(0, s * sign) * 0.25;
      this.arms[i].scale.y = 1 - Math.abs(s) * 0.35;
      this.arms[i].rotation = side * (0.25 + Math.max(0, -s * sign) * 0.25) * -1;
      const handX = side * (2.3 + Math.max(0, -s * sign) * 0.6);
      const handY = -6 - Math.max(0, s * sign) * 0.8;
      this.poles[i].clear().moveTo(handX, handY).lineTo(side * 3.4, 0.4 - s * sign * 1.2).stroke({ width: 0.6, color: 0x55606b });
    }
  }
}

/**
 * A little cross-country skier in diagonal stride, with a shadow on the ground that turns with
 * the track: baked from the 3D model when `looks.outfit` is given, drawn by hand otherwise.
 */
export class SkierSprite {
  readonly root = new Container();
  private readonly shadow = new Graphics().ellipse(0, 0, 5, 1.6).fill({ color: 0x3c548c, alpha: 0.22 });
  private readonly figure: DrawnFigure | ModelFigure;

  constructor(jacket: number, hat: number, scale: number, looks: Looks = {}) {
    this.figure = looks.outfit ? new ModelFigure({ outfit: looks.outfit, jacket, hat }) : new DrawnFigure(jacket, hat, looks);
    this.root.addChild(this.shadow, this.figure.root);
    this.root.scale.set(scale);
  }

  pose(stride: number, heading: number) {
    this.shadow.rotation = heading;
    this.figure.pose(stride, heading);
  }
}

/** The skier from the 3D model, baked for the map's view. */
class ModelFigure {
  readonly root = new Sprite();

  constructor(private readonly look: SkierLook) {
    this.root.scale.set(UNITS_PER_METRE / BAKE);
  }

  pose(stride: number, heading: number) {
    const frame = skierFrame(this.look, heading, stride);
    this.root.texture = frame.texture;
    this.root.pivot.set(frame.footX, frame.footY);
  }
}

/** Drawn by hand: skis on the ground, and the figure seen from the side, front or back. */
class DrawnFigure {
  readonly root = new Container();
  private readonly ground = new Container();
  private readonly skis = [0, 1].map(() => new Graphics().roundRect(-4.5, -0.55, 9, 1.1, 0.5).fill(0x3b2a20));
  private readonly side: SideFigure;
  private readonly front: EndFigure;
  private readonly back: EndFigure;

  constructor(jacket: number, hat: number, looks: Looks) {
    this.ground.addChild(...this.skis);
    this.side = new SideFigure(jacket, hat, looks);
    this.front = new EndFigure(jacket, hat, true, looks);
    this.back = new EndFigure(jacket, hat, false, looks);
    this.root.addChild(this.ground, this.side.root, this.front.root, this.back.root);
  }

  pose(stride: number, heading: number) {
    const s = Math.sin(stride);
    const c = Math.cos(heading);
    const along = Math.sin(heading);
    this.ground.rotation = heading;
    this.skis[0].x = s * 2.2;
    this.skis[1].x = -s * 2.2;
    this.skis[0].y = -0.9;
    this.skis[1].y = 0.9;

    const sideways = Math.abs(c) >= 0.42;
    this.side.root.visible = sideways;
    this.front.root.visible = !sideways && along > 0;
    this.back.root.visible = !sideways && along <= 0;
    if (sideways) {
      this.side.root.scale.x = c < 0 ? -1 : 1;
      this.side.pose(s);
    } else {
      (along > 0 ? this.front : this.back).pose(s);
    }
  }
}

/** What a skier can tell about themselves when the player clicks on them. */
export interface SkierProfile {
  seed: number;
  kind: string;
  from: string;
  /** Tiles skied so far, and how far they meant to go. */
  travelled: number;
  goal: number;
  /** How the trip has been so far, 0 … 1; null before the first tile. */
  mood: number | null;
  cabin: boolean;
}

function outfitOf(kind: SkierKind): Outfit {
  return (Object.keys(KINDS) as Outfit[]).find((k) => KINDS[k] === kind) ?? "fitness";
}

export class Skier {
  readonly sprite: SkierSprite;
  /** Fixes the made-up details shown about this skier. */
  readonly seed = Math.floor(Math.random() * 1_000_000);
  readonly jacket: number;
  readonly hat: number;
  px: number;
  py: number;
  private target: [number, number];
  private previous: [number, number] | null = null;
  private readonly visited = new Set<number>();
  /** Road and rail tiles crossed on the level this trip. */
  private readonly crossed = new Set<number>();
  /** Skied to a cabin on this trip: a trip with somewhere to go is a better trip. */
  visitedCabin = false;
  /** Has walked past a waffle stand on this trip, bought or not. */
  readonly passedKiosks = new Set<Kiosk>();
  private travelled = 0;
  private qualitySum = 0;
  /** Multiplied down a little at every level crossing, a lot at a busy one. */
  private roadMood = 1;
  /** Game hours left standing at the roadside waiting for a gap. */
  private waiting = 0;
  private home: [number, number][] | null = null;
  private stride = Math.random() * 6;
  private readonly lane = (Math.random() - 0.5) * 3;
  private heading = 0;
  private shownHeading = 0;
  done = false;
  satisfaction = 0;
  said = false;

  constructor(
    readonly kind: SkierKind,
    readonly start: [number, number],
    readonly trailhead: Trailhead,
    private readonly goal: number,
  ) {
    this.jacket = pick(kind.jacket);
    this.hat = pick([0xc8342b, 0x2f5fb0, 0xf2c12e, 0xffffff, 0x3aa35a]);
    this.sprite = new SkierSprite(this.jacket, this.hat, kind.scale, { outfit: outfitOf(kind) });
    this.px = start[0] + 0.5;
    this.py = start[1] + 0.5;
    this.target = start;
  }

  get tile(): [number, number] {
    return [Math.floor(this.px), Math.floor(this.py)];
  }

  profile(): SkierProfile {
    return {
      seed: this.seed,
      kind: this.kind.name,
      from: this.trailhead.name,
      travelled: this.travelled,
      goal: this.goal,
      mood: this.travelled ? (this.qualitySum / this.travelled) * this.roadMood : null,
      cabin: this.visitedCabin,
    };
  }

  update(hours: number, map: GameMap, tracks: TrackNetwork, weather: Weather, say: (s: Skier, text: string) => void, cabins: [number, number][] = []) {
    if (this.waiting > 0) {
      const w = Math.min(this.waiting, hours);
      this.waiting -= w;
      hours -= w;
    }
    let budget = hours * this.kind.speed;
    while (budget > 0 && !this.done && this.waiting <= 0) {
      const cx = this.target[0] + 0.5;
      const cy = this.target[1] + 0.5;
      const dist = Math.hypot(cx - this.px, cy - this.py);
      if (dist > 0.05) {
        this.heading = Math.atan2(cy - this.py, cx - this.px);
      }
      if (dist > budget) {
        this.px += ((cx - this.px) / dist) * budget;
        this.py += ((cy - this.py) / dist) * budget;
        this.stride += budget * 2.2;
        return;
      }
      this.px = cx;
      this.py = cy;
      budget -= dist;
      this.stride += dist * 2.2;
      this.arrive(map, tracks, weather, say, cabins);
    }
  }

  private arrive(map: GameMap, tracks: TrackNetwork, weather: Weather, say: (s: Skier, text: string) => void, cabins: [number, number][]) {
    const [x, y] = this.target;
    if (!tracks.has(x, y)) {
      this.finish(0.2);
      return;
    }
    this.travelled++;
    this.visited.add(map.index(x, y));
    const q = tracks.quality(x, y, weather);
    this.qualitySum += Math.pow(q, 0.6 * this.kind.fussiness);
    tracks.wear(x, y, this.kind.wear);
    tracks.use(x, y);
    const atGrade = (t: [number, number] | null) => !!t && tracks.crossing[map.index(t[0], t[1])] === Crossing.AtGrade;
    // Penalties and waiting apply once per crossing, not once per tile of road width, and a
    // crossing met again on the next lap is not a new annoyance.
    const crossedBefore = this.crossed.has(map.index(x, y)) || tracks.neighbours(x, y).some(([nx, ny]) => this.crossed.has(map.index(nx, ny)));
    if (atGrade([x, y])) {
      this.crossed.add(map.index(x, y));
    }
    if (atGrade([x, y]) && !atGrade(this.previous) && !crossedBefore) {
      const traffic = tracks.atGradeTraffic(x, y);
      const rail = traffic === RAIL_LEVEL_CROSSING;
      const level = rail ? 2 : traffic === roadTraffic(3) ? 3 : traffic === roadTraffic(2) ? 2 : 1;
      this.roadMood *= traffic.skierPenalty;
      this.waiting = Math.random() * traffic.skierWait;
      if (!this.said && Math.random() < (rail ? 0.4 : level >= 3 ? 0.5 : level === 2 ? 0.25 : 0.05)) {
        this.said = true;
        say(this, pick(rail ? COMPLAINTS.rail : level >= 3 ? COMPLAINTS.trunk : COMPLAINTS.road));
      }
    } else if (!this.said && tracks.trampled(x, y) && Math.random() < 0.12) {
      this.said = true;
      say(this, pick(COMPLAINTS.moose));
    } else if (!this.said && Math.random() < 0.015) {
      const c = tracks.condition(x, y, weather);
      if (c !== "ok") {
        this.said = true;
        say(this, pick(COMPLAINTS[c]));
      }
    }

    if (this.home) {
      if (this.home.length === 0) {
        this.finish();
        return;
      }
      this.previous = this.target;
      this.target = this.home.shift()!;
      return;
    }
    if (this.travelled >= this.goal / 2) {
      this.home = pathHome(tracks, [x, y], this.start) ?? [];
      this.previous = this.target;
      this.target = this.home.shift() ?? this.start;
      return;
    }
    const options = tracks.neighbours(x, y).filter(([nx, ny]) => !this.previous || nx !== this.previous[0] || ny !== this.previous[1]);
    const choices = options.length > 0 ? options : tracks.neighbours(x, y);
    if (choices.length === 0) {
      this.finish();
      return;
    }
    const here = map.elevationAt(x, y);
    // A cabin within reach before the turn for home pulls the skier towards it.
    const toCabin = (px: number, py: number) => Math.min(...cabins.map(([cx, cy]) => Math.hypot(cx - px, cy - py)));
    const cabinHere = !this.visitedCabin && cabins.length > 0 ? toCabin(x, y) : Infinity;
    const drawn = cabinHere <= this.goal / 2 - this.travelled + KIOSK_REACH;
    const weights = choices.map(([nx, ny]) => {
      const fresh = this.visited.has(map.index(nx, ny)) ? 0.25 : 1;
      const climb = Math.max(0, map.elevationAt(nx, ny) - here) / map.tileSize;
      const pull = drawn && toCabin(nx, ny) < cabinHere ? CABIN_PULL : 1;
      return Math.pow(0.15 + tracks.quality(nx, ny, weather), 2) * fresh * Math.exp(-climb * 10 * this.kind.slopeDislike) * pull;
    });
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    let chosen = choices[choices.length - 1];
    for (let i = 0; i < choices.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        chosen = choices[i];
        break;
      }
    }
    this.previous = this.target;
    this.target = chosen;
  }

  /** Done for the day: how happy were they? */
  private finish(penalty = 1) {
    this.done = true;
    const avg = this.travelled > 0 ? this.qualitySum / this.travelled : 0;
    const variety = this.travelled > 0 ? Math.min(1, (this.visited.size / this.travelled) * 1.8) : 0;
    const longEnough = Math.min(1, this.travelled / this.goal + 0.3);
    const destination = this.visitedCabin ? CABIN_BONUS : 1;
    this.satisfaction = Math.max(0, Math.min(1, avg * (0.7 + 0.3 * variety) * longEnough * penalty * this.roadMood * destination));
    this.verdict = { kind: this.kind.name, quality: avg, variety, longEnough, penalty, roadMood: this.roadMood, travelled: this.travelled, goal: this.goal, cabin: this.visitedCabin };
  }

  /** What went into the satisfaction, for balancing runs. */
  verdict: TripVerdict | null = null;

  animate(dt: number, visible: boolean) {
    this.sprite.root.visible = visible;
    if (!visible) {
      this.shownHeading = this.heading;
      return;
    }
    // Turn smoothly so the zigzag of tile-to-tile steps reads as one curve.
    let turn = this.heading - this.shownHeading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.shownHeading += turn * Math.min(1, dt * 8);
    this.sprite.pose(this.stride, this.shownHeading);
    const nx = -Math.sin(this.shownHeading) * this.lane;
    const ny = Math.cos(this.shownHeading) * this.lane;
    this.sprite.root.position.set(this.px * PX + nx, this.py * PX + 2 + ny);
  }

  /** How the skier stands for a photo: which kind, the way they face on the map, and how far into a stride. */
  get photoPose(): { outfit: Outfit; heading: number; stride: number } {
    return { outfit: outfitOf(this.kind), heading: this.shownHeading, stride: this.stride };
  }

  /** A beam on the snow ahead and the lamp itself, drawn above the night overlay. */
  drawHeadlamp(g: Graphics, darkness: number) {
    const { x, y } = this.sprite.root.position;
    const a = this.shownHeading;
    const reach = 32;
    const spread = 0.38;
    g.moveTo(x + Math.cos(a) * 3, y + Math.sin(a) * 3)
      .lineTo(x + Math.cos(a - spread) * reach, y + Math.sin(a - spread) * reach)
      .lineTo(x + Math.cos(a + spread) * reach, y + Math.sin(a + spread) * reach)
      .closePath()
      .fill({ color: 0xfff4c8, alpha: 0.3 * darkness });
    const [hx, hy] = headlampOffset(a);
    const [headX, headY] = [x + hx * this.kind.scale, y + hy * this.kind.scale];
    g.circle(headX, headY, 3.5).fill({ color: 0xfff4c8, alpha: 0.25 * darkness });
    g.circle(headX, headY, 1.2).fill({ color: 0xfffbe8, alpha: darkness });
  }

  get bored(): boolean {
    return this.travelled > 0 && this.visited.size / this.travelled < 0.5;
  }
}

function pathHome(tracks: TrackNetwork, from: [number, number], to: [number, number]): [number, number][] | null {
  const key = (p: [number, number]) => `${p[0]},${p[1]}`;
  const prev = new Map<string, [number, number] | null>([[key(from), null]]);
  const queue: [number, number][] = [from];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    if (cur[0] === to[0] && cur[1] === to[1]) {
      const path: [number, number][] = [];
      for (let p: [number, number] | null = cur; p && key(p) !== key(from); p = prev.get(key(p))!) {
        path.unshift(p);
      }
      return path;
    }
    for (const n of tracks.neighbours(...cur)) {
      if (!prev.has(key(n))) {
        prev.set(key(n), cur);
        queue.push(n);
      }
    }
  }
  return null;
}

function componentOf(tracks: TrackNetwork, start: [number, number]): Set<string> {
  const seen = new Set([`${start[0]},${start[1]}`]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    for (const n of tracks.neighbours(...queue[i])) {
      const k = `${n[0]},${n[1]}`;
      if (!seen.has(k)) {
        seen.add(k);
        queue.push(n);
      }
    }
  }
  return seen;
}

/** How keen people are on an outing at this hour, before weather and reputation: 0 … 1. */
function outing(day: number, h: number): { out: number; dark: boolean } {
  const { sunrise, sunset } = sunTimes(day);
  const weekend = isWeekend(day);
  const mid = (sunrise + sunset) / 2;
  const bell = (centre: number, half: number) => Math.max(0, 1 - Math.pow((h - centre) / half, 2));
  const daytime = h < sunrise || h > sunset - 0.5 ? 0 : bell(mid, (sunset - sunrise) / 2) * (weekend ? 1 : 0.35);
  // After work, and a few before it: headlamp skiing.
  const evening = bell(18.75, 2.75) * (weekend ? 0.12 : 0.3);
  const early = h < sunrise ? bell(7, 1.3) * (weekend ? 0 : 0.12) : 0;
  const dark = h < sunrise || h > sunset;
  return { out: daytime + (dark ? evening + early : 0), dark };
}

/** How far, in tiles, people go from their door to a track: a square of this reach around the track. */
export const HOMES_REACH = 12;
/** Houses this close, in tiles, belong to the same neighbourhood. */
const NEIGHBOURS = 2;
const MIN_HOUSES = 6;
/** Peak skiers per hour from each house within walking distance of a track. */
export const SKIERS_PER_HOUSE = 0.06;

/** Every tile in the square reaching r tiles out from any of the given tiles. */
export function around(map: GameMap, tiles: [number, number][], r: number): Set<number> {
  const out = new Set<number>();
  for (const [x, y] of tiles) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (map.inside(x + dx, y + dy)) {
          out.add(map.index(x + dx, y + dy));
        }
      }
    }
  }
  return out;
}

/** Houses grouped into neighbourhoods: houses within a short walk of each other belong together. */
function neighbourhoods(map: GameMap): [number, number][][] {
  const seen = new Uint8Array(map.width * map.height);
  const out: [number, number][][] = [];
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (seen[map.index(x, y)] || !map.has(x, y, Flag.Building)) {
        continue;
      }
      const group: [number, number][] = [[x, y]];
      seen[map.index(x, y)] = 1;
      for (let i = 0; i < group.length; i++) {
        const [gx, gy] = group[i];
        for (let dy = -NEIGHBOURS; dy <= NEIGHBOURS; dy++) {
          for (let dx = -NEIGHBOURS; dx <= NEIGHBOURS; dx++) {
            const nx = gx + dx;
            const ny = gy + dy;
            if (map.inside(nx, ny) && !seen[map.index(nx, ny)] && map.has(nx, ny, Flag.Building)) {
              seen[map.index(nx, ny)] = 1;
              group.push([nx, ny]);
            }
          }
        }
      }
      if (group.length >= MIN_HOUSES) {
        out.push(group);
      }
    }
  }
  return out;
}

/**
 * Tiles from each tile to the nearest of the given tiles, up to max; 255 beyond. Diagonal
 * steps count as one, so everything within a distance forms squares around the tiles.
 */
export function reachFrom(map: GameMap, tiles: Iterable<[number, number]>, max: number): Uint8Array {
  const dist = new Uint8Array(map.width * map.height).fill(255);
  let frontier: number[] = [];
  for (const [x, y] of tiles) {
    const i = map.index(x, y);
    dist[i] = 0;
    frontier.push(i);
  }
  for (let d = 1; d <= max && frontier.length > 0; d++) {
    const next: number[] = [];
    for (const i of frontier) {
      const x = i % map.width;
      const y = (i - x) / map.width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (map.inside(x + dx, y + dy)) {
            const j = map.index(x + dx, y + dy);
            if (dist[j] === 255) {
              dist[j] = d;
              next.push(j);
            }
          }
        }
      }
    }
    frontier = next;
  }
  return dist;
}

const COMPASS = ["øst", "sørøst", "sør", "sørvest", "vest", "nordvest", "nord", "nordøst"];

/** Stations, car parks and neighbourhoods that skiers set out from. */
export function findTrailheads(map: GameMap): Trailhead[] {
  const heads: Trailhead[] = [];
  for (const p of map.pois) {
    if (p.kind === "station") {
      heads.push({ kind: "station", name: `${p.name} stasjon`, x: p.x, y: p.y, rate: 9, reach: 5, houses: 0, served: 0, houseTiles: [], catchment: around(map, [[p.x, p.y]], 5), entry: null, network: 0, today: 0 });
    } else if (p.kind === "parking") {
      heads.push({ kind: "parking", name: p.name ? `P ${p.name}` : "Parkering", x: p.x, y: p.y, rate: 8, reach: 4, houses: 0, served: 0, houseTiles: [], catchment: around(map, [[p.x, p.y]], 4), entry: null, network: 0, today: 0 });
    }
  }
  const places = map.pois.filter((p) => p.kind === "place" && p.name);
  const homes = neighbourhoods(map)
    .sort((a, b) => b.length - a.length)
    .map((houses) => {
      const x = Math.round(houses.reduce((s, h) => s + h[0], 0) / houses.length);
      const y = Math.round(houses.reduce((s, h) => s + h[1], 0) / houses.length);
      const reach = Math.ceil(Math.max(...houses.map(([hx, hy]) => Math.hypot(hx - x, hy - y)))) + HOMES_REACH;
      return { x, y, houses, reach };
    });
  const named = new Set<string>();
  for (const { x, y, houses, reach } of homes) {
    const near = places.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    let name = near ? `boligfeltet ved ${near.name}` : "boligfeltet";
    if (near && named.has(name)) {
      const dir = COMPASS[Math.round(((Math.atan2(y - near.y, x - near.x) / (Math.PI * 2)) * 8 + 8)) % 8];
      name = `husene ${dir} for ${near.name}`;
    }
    named.add(name);
    heads.push({
      kind: "homes",
      name,
      x,
      y,
      rate: 0,
      reach,
      houses: houses.length,
      served: 0,
      houseTiles: houses,
      catchment: around(map, houses, HOMES_REACH),
      entry: null,
      network: 0,
      today: 0,
    });
  }
  return heads;
}

/**
 * How much more a network draws than a 3 km loop. Norwegians travel for long tracks, so
 * visitors by car and train come in step with the length; locals ski from the door anyway.
 */
export function networkPull(kind: TrailheadKind, tiles: number, tileSize: number): number {
  const km = (tiles * tileSize) / 1000;
  return kind === "homes" ? 0.5 + 0.5 * Math.sqrt(km / 3) : Math.max(0.3, Math.pow(km / 3, 0.8));
}

export const MEMBERSHIP_FEE = 400;

export interface TripVerdict {
  kind: string;
  quality: number;
  variety: number;
  longEnough: number;
  penalty: number;
  roadMood: number;
  travelled: number;
  goal: number;
  cabin: boolean;
}

/** Per kind of skier: how many finished a trip, how many were happy, and the averages of what made the verdict. */
export interface SurveyTally {
  kind: string;
  n: number;
  happy: number;
  satisfaction: number;
  quality: number;
  roadMood: number;
  longEnough: number;
  variety: number;
}

/** A trip this good counts as a happy skier. */
const HAPPY = 0.6;

export function emptyDay(): DayStats {
  return { skiers: 0, donations: 0, members: 0, satisfaction: 0, finished: 0, waffles: 0, waffleIncome: 0 };
}

export interface DayStats {
  skiers: number;
  donations: number;
  members: number;
  satisfaction: number;
  finished: number;
  waffles: number;
  /** What the waffles earned after ingredients. */
  waffleIncome: number;
}

export class Crowd {
  readonly layer = new Container();
  readonly bubbles = new Container();
  readonly trailheads: Trailhead[] = [];
  readonly skiers: Skier[] = [];
  /** 0 … 1: what people say about the club's tracks. */
  reputation = 0.5;
  /** The day's føremelding promised more than the tracks could deliver. */
  hype = false;
  /** Turnout from the latest Varingen front page: above 1 after good press, below after bad. */
  press = 1;
  readonly lights = new Graphics();
  private darkShare = 0;
  today: DayStats = emptyDay();
  /** The club's waffle stands. */
  kiosks: Kiosk[] = [];
  /** The latest finished trips and what made them good or bad, for balancing runs. */
  readonly verdicts: (TripVerdict & { satisfaction: number })[] = [];
  /** Running totals per kind of skier since the last survey. */
  private readonly survey = new Map<string, SurveyTally>();

  /** What each kind of skier has thought since the last time anyone asked; starts a fresh count. */
  takeSurvey(): SurveyTally[] {
    const out = [...this.survey.values()].map((t) => ({
      ...t,
      satisfaction: t.satisfaction / t.n,
      quality: t.quality / t.n,
      roadMood: t.roadMood / t.n,
      longEnough: t.longEnough / t.n,
      variety: t.variety / t.n,
    }));
    this.survey.clear();
    return out;
  }
  private arrivals = new Map<Trailhead, number>();
  private talk: { c: Container; ttl: number; skier: Skier }[] = [];
  private popups: { t: Text; ttl: number }[] = [];

  constructor(
    private readonly map: GameMap,
    private readonly earn: (amount: number) => void,
  ) {
    for (const h of findTrailheads(map)) {
      this.addTrailhead(h);
    }
  }

  /** Whether any skier is within r tiles of a tile right now. */
  near(x: number, y: number, r: number): boolean {
    return this.skiers.some((s) => Math.abs(s.px - (x + 0.5)) < r && Math.abs(s.py - (y + 0.5)) < r);
  }

  private readonly owners = new Map<number, Trailhead[]>();

  /** A trailhead that opens during the game, such as the chair-lift's top station. */
  addTrailhead(h: Trailhead) {
    this.trailheads.push(h);
    for (const i of h.catchment) {
      const list = this.owners.get(i);
      if (list) {
        list.push(h);
      } else {
        this.owners.set(i, [h]);
      }
    }
  }

  /** The chair-lift is running, so skiers can arrive at its top station. */
  liftRunning = false;

  /** The trailheads whose catchment covers a tile. */
  headsAt(x: number, y: number): Trailhead[] {
    return this.map.inside(x, y) ? (this.owners.get(this.map.index(x, y)) ?? []) : [];
  }

  /** Which trailheads have a track close enough to walk to, and how much track they lead to. */
  connect(tracks: TrackNetwork) {
    const sizes = new Map<string, number>();
    const best = new Map<Trailhead, number>();
    for (const h of this.trailheads) {
      h.entry = null;
      h.network = 0;
    }
    for (const [x, y] of tracks.each()) {
      for (const h of this.headsAt(x, y)) {
        const d = Math.hypot(x - h.x, y - h.y);
        if (d < (best.get(h) ?? Infinity)) {
          best.set(h, d);
          h.entry = [x, y];
        }
      }
    }
    const walk = reachFrom(this.map, tracks.each(), HOMES_REACH);
    for (const h of this.trailheads) {
      if (h.kind === "homes") {
        h.served = h.entry ? h.houseTiles.filter(([x, y]) => walk[this.map.index(x, y)] <= HOMES_REACH).length : 0;
        h.rate = h.served * SKIERS_PER_HOUSE;
      }
      if (h.entry) {
        const key = `${h.entry[0]},${h.entry[1]}`;
        if (!sizes.has(key)) {
          const component = componentOf(tracks, h.entry);
          for (const k of component) {
            sizes.set(k, component.size);
          }
        }
        h.network = sizes.get(key)!;
      }
    }
  }

  /** How keen people are to go skiing right now, 0 … ~3. */
  appetite(clock: GameClock, weather: Weather): number {
    const day = clock.day;
    const { out, dark } = outing(day, clock.hourOfDay);
    this.darkShare = out > 0 ? (dark ? 1 : 0) : 0;
    let sky = 1;
    if (weather.precipRate > 0) {
      sky = weather.temperature > 0.8 ? 0.12 : weather.precipRate > 1 ? 0.6 : 0.9;
    } else {
      sky = 1.25;
    }
    if (weather.temperature < -15) {
      sky *= 0.5;
    }
    return out * holiday(day).factor * sky * this.mood();
  }

  /** What the club's name and offer add to anyone's urge to go. */
  private mood(): number {
    return (0.3 + 1.4 * this.reputation) * (this.hype ? 1.25 : 1) * this.press * (1 + kioskDraw(this.kiosks));
  }

  /** Roughly how many would set out from a trailhead on a clear Saturday, given a network of so many tiles. */
  fineSaturday(h: Trailhead, day: number, networkTiles: number, rate = h.rate): number {
    let saturday = day;
    while (!isWeekend(saturday) || !isWeekend(saturday + 1)) {
      saturday++;
    }
    let sum = 0;
    for (let hour = 0; hour < 24; hour += 0.25) {
      sum += outing(saturday, hour).out * 0.25;
    }
    return rate * sum * 1.25 * this.mood() * networkPull(h.kind, networkTiles, this.map.tileSize);
  }

  update(hours: number, clock: GameClock, weather: Weather, tracks: TrackNetwork) {
    if (hours <= 0) {
      return;
    }
    const appetite = this.appetite(clock, weather);
    const before = clock.hours - hours;
    const trainArrived = Math.floor(before - 0.25) !== Math.floor(clock.hours - 0.25);
    for (const h of this.trailheads) {
      if (!h.entry || appetite <= 0 || (h.kind === "lift" && !this.liftRunning)) {
        continue;
      }
      let n = 0;
      const rate = h.rate * appetite * networkPull(h.kind, h.network, this.map.tileSize);
      if (h.kind === "station") {
        n = trainArrived ? Math.round(rate * (0.6 + Math.random() * 0.8)) : 0;
      } else {
        const acc = (this.arrivals.get(h) ?? Math.random()) + rate * hours;
        n = Math.floor(acc);
        this.arrivals.set(h, acc - n);
      }
      for (let i = 0; i < n && this.skiers.length < 400; i++) {
        this.spawn(h);
      }
    }

    const say = (s: Skier, text: string) => this.say(s, text);
    const cabins = this.kiosks.filter((k) => k.kind === "cabin").map((k) => k.spot);
    for (const s of this.skiers) {
      s.update(hours, this.map, tracks, weather, say, cabins);
    }
    for (const s of this.skiers.filter((s) => s.done)) {
      this.leave(s);
    }
    this.sellWaffles(clock, weather);
  }

  /** Skiers passing an open stand may stop for a waffle: once per stand per trip. */
  private sellWaffles(clock: GameClock, weather: Weather) {
    for (const k of this.kiosks) {
      if (k.kind === "cabin") {
        const [cx, cy] = k.spot;
        for (const s of this.skiers) {
          if (!s.visitedCabin && Math.hypot(s.px - (cx + 0.5), s.py - (cy + 0.5)) <= KIOSK_REACH) {
            s.visitedCabin = true;
          }
        }
      }
      if (!k.isOpen(clock.day, clock.hourOfDay)) {
        continue;
      }
      const [kx, ky] = k.spot;
      for (const s of this.skiers) {
        if (s.passedKiosks.has(k) || Math.hypot(s.px - (kx + 0.5), s.py - (ky + 0.5)) > KIOSK_REACH) {
          continue;
        }
        s.passedKiosks.add(k);
        if (!k.hasWaffles(clock.day) || Math.random() > k.appealOn(clock.day) * coldAppetite(weather.temperature)) {
          continue;
        }
        const net = k.salePriceOn(clock.day) - k.spec.ingredients;
        k.soldToday++;
        this.today.waffles++;
        this.today.waffleIncome += net;
        this.earn(net);
        this.popup(`🧇 +${net} kr`, (kx + 0.5) * PX, (ky - 0.6) * PX);
      }
    }
  }

  private spawn(h: Trailhead) {
    const r = Math.random();
    const kind = this.darkShare > 0 ? (r < 0.08 ? KINDS.family : r < 0.75 ? KINDS.fitness : KINDS.racer)
      : h.kind === "homes" ? (r < 0.55 ? KINDS.family : r < 0.92 ? KINDS.fitness : KINDS.racer)
      : h.kind === "station" ? (r < 0.35 ? KINDS.family : r < 0.85 ? KINDS.fitness : KINDS.racer)
      : r < 0.3 ? KINDS.family : r < 0.7 ? KINDS.fitness : KINDS.racer;
    // Nobody plans a 10 km trip on a 500 m loop: the trip shrinks to what is on offer.
    const wanted = kind.minTiles + Math.random() * (kind.maxTiles - kind.minTiles);
    const goal = Math.max(10, Math.min(wanted, h.network * 1.6));
    const skier = new Skier(kind, h.entry!, h, goal);
    this.skiers.push(skier);
    this.layer.addChild(skier.sprite.root);
    h.today++;
    this.today.skiers++;
  }

  private leave(s: Skier) {
    this.skiers.splice(this.skiers.indexOf(s), 1);
    s.sprite.root.destroy({ children: true });
    this.talk = this.talk.filter((t) => {
      if (t.skier === s) {
        t.c.destroy({ children: true });
        return false;
      }
      return true;
    });
    if (this.hype && s.satisfaction < 0.7) {
      s.satisfaction *= 0.75;
    }
    const donation = Math.round(s.kind.donation * s.satisfaction * (Math.random() < 0.6 ? 1 : 0));
    this.reputation = Math.max(0.05, this.reputation + (s.satisfaction - this.reputation) * 0.004);
    this.today.finished++;
    this.today.satisfaction += s.satisfaction;
    if (s.verdict) {
      const t = this.survey.get(s.verdict.kind) ?? { kind: s.verdict.kind, n: 0, happy: 0, satisfaction: 0, quality: 0, roadMood: 0, longEnough: 0, variety: 0 };
      t.n++;
      t.happy += s.satisfaction >= HAPPY ? 1 : 0;
      t.satisfaction += s.satisfaction;
      t.quality += s.verdict.quality;
      t.roadMood += s.verdict.roadMood;
      t.longEnough += s.verdict.longEnough;
      t.variety += s.verdict.variety;
      this.survey.set(s.verdict.kind, t);
      this.verdicts.push({ ...s.verdict, satisfaction: s.satisfaction });
      if (this.verdicts.length > MAX_VERDICTS) {
        this.verdicts.shift();
      }
    }
    if (s.satisfaction > 0.6 && Math.random() < 0.03 * s.satisfaction) {
      this.earn(MEMBERSHIP_FEE);
      this.today.members++;
      this.popup(`Nytt medlem! +${MEMBERSHIP_FEE} kr`, s.px * PX, s.py * PX - 14);
    } else if (donation > 0) {
      this.earn(donation);
      this.today.donations += donation;
      this.popup(`+${donation} kr`, s.px * PX, s.py * PX - 14);
    } else if (s.bored && Math.random() < 0.3) {
      this.popup(pick(COMPLAINTS.short), s.px * PX, s.py * PX - 14);
    }
  }

  private say(s: Skier, text: string) {
    if (this.talk.length > 6) {
      return;
    }
    const t = new Text({
      text,
      style: { fontFamily: "system-ui, sans-serif", fontSize: 10, fontWeight: "600", fill: 0x23323d },
      resolution: 3,
    });
    const w = t.width + 8;
    const h = t.height + 4;
    const c = new Container();
    const g = new Graphics()
      .roundRect(-w / 2, -h - 5, w, h, 4)
      .moveTo(-3, -5.5)
      .lineTo(0, 0)
      .lineTo(3, -5.5)
      .fill(0xffffff)
      .roundRect(-w / 2, -h - 5, w, h, 4)
      .stroke({ width: 1, color: 0x23323d });
    t.position.set(-w / 2 + 4, -h - 3);
    c.addChild(g, t);
    this.bubbles.addChild(c);
    this.talk.push({ c, ttl: 3, skier: s });
  }

  private popup(text: string, x: number, y: number) {
    const t = new Text({
      text,
      style: { fontFamily: "system-ui, sans-serif", fontSize: 11, fontWeight: "800", fill: 0x1f8a3a, stroke: { color: 0xffffff, width: 3 } },
      resolution: 3,
    });
    t.anchor.set(0.5, 1);
    t.position.set(x, y);
    this.bubbles.addChild(t);
    this.popups.push({ t, ttl: 1.6 });
  }

  /** Close the books for the day and start a fresh tally. */
  endDay(): DayStats {
    const stats = { ...this.today };
    this.today = emptyDay();
    this.hype = false;
    for (const k of this.kiosks) {
      k.soldToday = 0;
    }
    for (const h of this.trailheads) {
      h.today = 0;
    }
    return stats;
  }

  animate(dt: number, detail: boolean, darkness: number) {
    this.lights.clear();
    for (const s of this.skiers) {
      s.animate(dt, detail);
      if (detail && darkness > 0.15) {
        s.drawHeadlamp(this.lights, darkness);
      }
    }
    for (const t of this.talk) {
      t.ttl -= dt;
      t.c.position.set(t.skier.px * PX, t.skier.py * PX - 14);
      t.c.alpha = Math.min(1, t.ttl * 3);
      t.c.visible = detail;
    }
    for (const t of this.talk.filter((t) => t.ttl <= 0)) {
      t.c.destroy({ children: true });
    }
    this.talk = this.talk.filter((t) => t.ttl > 0);
    for (const p of this.popups) {
      p.ttl -= dt;
      p.t.y -= dt * 14;
      p.t.alpha = Math.min(1, p.ttl * 2);
      p.t.visible = detail;
    }
    for (const p of this.popups.filter((p) => p.ttl <= 0)) {
      p.t.destroy();
    }
    this.popups = this.popups.filter((p) => p.ttl > 0);
  }
}
