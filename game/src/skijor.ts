import { Container, Graphics, Sprite, Text } from "pixi.js";
import { DOG_COLLAR, DOG_LEAD, DOG_SPACING, DOG_TAIL } from "./dogmodel";
import { dogFrame, MAP_VIEW, mapOffset, UNITS_PER_METRE } from "./modelsprites";
import { SKIER_BELT, SKIER_HEADLAMP, SKIJORER } from "./skiermodel";
import { GameClock } from "./clock";
import { GameMap } from "./map";
import { PX } from "./render";
import { SkierSprite } from "./skiers";
import { TrackNetwork } from "./tracks";

/** The valley floor, where he trains the dogs. */
const VALLEY_BELOW = 215;
const SPEED = 95;
/** How much larger than life the team is drawn on the map; the dogs more, to be seen at all. */
const SCALE = 1.25;
const DOG_SCALE = 1.8;
const SESSION_TILES = 140;
const WINDOWS: [number, number][] = [[5.5, 8.5], [20, 23.5]];

const QUOTES = [
  "Manu! Nanook! Ikke den elgen!",
  "Hei hei! Vi bare suser forbi!",
  "Nanook, VENSTRE! …Den andre venstre.",
  "Manu har funnet noe ekkelt i snøen.",
  "De er ikke farlige, de vil bare løpe!",
  "Fint spor! Hundene godkjenner.",
  "Vi har vært ute siden fem. Hundene altså. Jeg har ikke hatt noe valg.",
  "Nanook spiste nettopp en vott. Er den din?",
];

/** Manu or Nanook, baked from the 3D model, with a shadow on the snow. */
class Husky {
  readonly root = new Container();
  private readonly shadow = new Graphics().ellipse(0, 0, 4.5, 1.8).fill({ color: 0x3c548c, alpha: 0.2 });
  private readonly figure = new Sprite();

  constructor(private readonly dog: number) {
    this.figure.scale.set(UNITS_PER_METRE / MAP_VIEW.scale);
    this.root.addChild(this.shadow, this.figure);
    this.root.scale.set(DOG_SCALE);
  }

  /** Loping towards `heading`, `phase` strides along. */
  pose(heading: number, phase: number) {
    this.shadow.rotation = heading;
    const frame = dogFrame(this.dog, heading, phase);
    this.figure.texture = frame.texture;
    this.figure.pivot.set(frame.footX, frame.footY);
  }
}

/** A red-bearded man skijoring through the valley at dawn and late at night with Manu and Nanook. */
export class Skijorer {
  readonly layer = new Container();
  private readonly skier = new SkierSprite(SKIJORER, SCALE);
  private readonly dogs = [new Husky(0), new Husky(1)];
  private readonly dogRoots = this.dogs.map((d) => d.root);
  private readonly line = new Graphics();
  /** Placed above the night overlay by the caller. */
  readonly bubble = new Container();
  private bubbleTtl = 0;
  private active = false;
  private sessionKey = "";
  private px = 0;
  private py = 0;
  private heading = 0;
  private shown = 0;
  private stride = 0;
  private travelled = 0;
  private previous: [number, number] | null = null;
  private target: [number, number] = [0, 0];
  private route: [number, number][] | null = null;

  constructor(private readonly map: GameMap) {
    this.layer.addChild(this.line, this.skier.root, ...this.dogRoots);
    this.layer.visible = false;
  }

  /** Paths and forest roads on the valley floor, for mornings before anyone has built track there. */
  private fallbackRoute(): [number, number][] | null {
    const candidates = this.map.lines.filter((l) => {
      if (l.kind !== "path" && l.kind !== "forest_road") {
        return false;
      }
      const tiles = l.pts.map(([x, y]) => [Math.floor(x), Math.floor(y)] as [number, number]).filter(([x, y]) => this.map.inside(x, y));
      if (tiles.length < 4) {
        return false;
      }
      const mean = tiles.reduce((s, [x, y]) => s + this.map.elevationAt(x, y), 0) / tiles.length;
      const length = l.pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l.pts[i - 1][0], p[1] - l.pts[i - 1][1]) : 0), 0);
      return mean < VALLEY_BELOW && length > 15;
    });
    if (candidates.length === 0) {
      return null;
    }
    const l = candidates[Math.floor(Math.random() * candidates.length)];
    return [...l.pts, ...[...l.pts].reverse()].map(([x, y]) => [x - 0.5, y - 0.5] as [number, number]);
  }

  private valleyTracks(tracks: TrackNetwork): [number, number][] {
    return [...tracks.each()].filter(([x, y]) => this.map.elevationAt(x, y) < VALLEY_BELOW);
  }

  private start(tracks: TrackNetwork) {
    const valley = this.valleyTracks(tracks);
    this.route = null;
    if (valley.length >= 8) {
      const [x, y] = valley[Math.floor(Math.random() * valley.length)];
      this.px = x + 0.5;
      this.py = y + 0.5;
      this.target = [x, y];
    } else {
      this.route = this.fallbackRoute();
      if (!this.route) {
        return;
      }
      const first = this.route.shift()!;
      [this.px, this.py] = [first[0] + 0.5, first[1] + 0.5];
      this.target = first;
    }
    this.previous = null;
    this.travelled = 0;
    this.active = true;
    this.layer.visible = true;
  }

  update(hours: number, clock: GameClock, tracks: TrackNetwork) {
    const h = clock.hourOfDay;
    const window = WINDOWS.findIndex(([a, b]) => h >= a && h < b);
    if (!this.active && window >= 0) {
      const key = `${clock.day}:${window}`;
      if (key !== this.sessionKey) {
        this.sessionKey = key;
        // Some days the dogs get their way and it is a long walk instead.
        if (Math.random() < 0.8) {
          this.start(tracks);
        }
      }
    }
    if (!this.active) {
      return;
    }
    let budget = hours * SPEED;
    while (budget > 0 && this.active) {
      const cx = this.target[0] + 0.5;
      const cy = this.target[1] + 0.5;
      const dist = Math.hypot(cx - this.px, cy - this.py);
      if (dist > 0.05) {
        this.heading = Math.atan2(cy - this.py, cx - this.px);
      }
      if (dist > budget) {
        this.px += ((cx - this.px) / dist) * budget;
        this.py += ((cy - this.py) / dist) * budget;
        this.stride += budget * 1.4;
        return;
      }
      this.px = cx;
      this.py = cy;
      budget -= dist;
      this.stride += dist * 1.4;
      this.travelled += 1;
      this.next(tracks);
    }
  }

  private next(tracks: TrackNetwork) {
    if (this.travelled >= SESSION_TILES) {
      this.finish();
      return;
    }
    if (this.route) {
      const n = this.route.shift();
      if (!n) {
        this.finish();
        return;
      }
      this.target = [n[0], n[1]];
      return;
    }
    const [x, y] = this.target;
    const options = tracks
      .neighbours(x, y)
      .filter(([nx, ny]) => this.map.elevationAt(nx, ny) < VALLEY_BELOW + 15)
      .filter(([nx, ny]) => !this.previous || nx !== this.previous[0] || ny !== this.previous[1]);
    const choices = options.length > 0 ? options : tracks.neighbours(x, y);
    if (choices.length === 0) {
      this.finish();
      return;
    }
    this.previous = this.target;
    this.target = choices[Math.floor(Math.random() * choices.length)];
  }

  private finish() {
    this.active = false;
    this.layer.visible = false;
    this.bubbleTtl = 0;
    this.bubble.removeChildren().forEach((c) => c.destroy({ children: true }));
  }

  /** Click on him: one of the dogs is up to something. */
  poke(wx: number, wy: number): boolean {
    if (!this.active || !this.layer.visible) {
      return false;
    }
    const x = this.px * PX;
    const y = this.py * PX;
    const dogX = x + Math.cos(this.shown) * 14;
    const dogY = y + Math.sin(this.shown) * 14;
    if (Math.hypot(wx - x, wy - (y - 8)) > 16 && Math.hypot(wx - dogX, wy - dogY) > 12) {
      return false;
    }
    this.say(QUOTES[Math.floor(Math.random() * QUOTES.length)]);
    return true;
  }

  private say(text: string) {
    this.bubble.removeChildren().forEach((c) => c.destroy({ children: true }));
    const t = new Text({
      text,
      style: { fontFamily: "system-ui, sans-serif", fontSize: 11, fontWeight: "600", fill: 0x23323d },
      resolution: 3,
    });
    const w = t.width + 10;
    const h = t.height + 6;
    const g = new Graphics()
      .roundRect(-w / 2, -h - 6, w, h, 5)
      .moveTo(-4, -6.5)
      .lineTo(0, 0)
      .lineTo(4, -6.5)
      .fill(0xffffff)
      .roundRect(-w / 2, -h - 6, w, h, 5)
      .stroke({ width: 1.2, color: 0x23323d });
    t.position.set(-w / 2 + 5, -h - 3);
    this.bubble.addChild(g, t);
    this.bubbleTtl = 4;
  }

  animate(dt: number, detail: boolean, darkness: number, lights: Graphics) {
    if (!this.active) {
      return;
    }
    this.layer.visible = detail;
    let turn = this.heading - this.shown;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.shown += turn * Math.min(1, dt * 8);
    const a = this.shown;
    const x = this.px * PX;
    const y = this.py * PX + 2;
    this.skier.pose(this.stride, a);
    this.skier.root.position.set(x, y);

    // The dogs side by side ahead, the left one first, each a little out of step with the other.
    const dogPhase = this.stride * 0.41;
    const metre = UNITS_PER_METRE * SCALE;
    const [ux, uy] = [Math.cos(a), Math.sin(a)];
    const at = (p: readonly [number, number, number], ox: number, oy: number, scale = SCALE): [number, number] => {
      const [dx, dy] = mapOffset(p, a);
      return [ox + dx * scale, oy + dy * scale];
    };
    const ends = this.dogs.map((dog, i) => {
      const side = (i - 0.5) * DOG_SPACING * UNITS_PER_METRE * DOG_SCALE;
      const [dx, dy] = [x + ux * DOG_LEAD * metre + uy * side, y + uy * DOG_LEAD * metre - ux * side];
      dog.root.position.set(dx, dy);
      dog.pose(a, dogPhase + i * 0.37);
      return { tail: at(DOG_TAIL, dx, dy, DOG_SCALE), collar: at(DOG_COLLAR, dx, dy, DOG_SCALE) };
    });
    const belt = at(SKIER_BELT, x, y);
    // Tug lines from each harness meet behind the dogs, and the gangline runs back to the belt.
    const split = at([DOG_LEAD - 0.75, 0, DOG_TAIL[2] - 0.08], x, y);
    this.line.clear();
    this.line.moveTo(...belt).lineTo(...split);
    for (const e of ends) {
      this.line.moveTo(...split).lineTo(...e.tail);
    }
    this.line.moveTo(...ends[0].collar).lineTo(...ends[1].collar);
    this.line.stroke({ width: 0.5, color: 0xcc4761 });
    // Dogs further down the screen are drawn in front.
    const [near, far] = this.dogRoots[0].y > this.dogRoots[1].y ? [this.dogRoots[0], this.dogRoots[1]] : [this.dogRoots[1], this.dogRoots[0]];
    // Whatever is lower on the screen is nearer the viewer and drawn on top.
    const order = Math.sin(a) > 0.4 ? [this.skier.root, far, near] : [far, near, this.skier.root];
    order.forEach((c, i) => this.layer.setChildIndex(c, i + 1));

    this.bubble.visible = detail && this.bubbleTtl > 0;
    if (this.bubbleTtl > 0) {
      this.bubbleTtl -= dt;
      this.bubble.position.set(x, y - 18);
      this.bubble.alpha = Math.min(1, this.bubbleTtl * 3);
    }

    if (detail && darkness > 0.15) {
      const reach = 40;
      const spread = 0.42;
      lights
        .moveTo(x + Math.cos(a) * 3, y + Math.sin(a) * 3)
        .lineTo(x + Math.cos(a - spread) * reach, y + Math.sin(a - spread) * reach)
        .lineTo(x + Math.cos(a + spread) * reach, y + Math.sin(a + spread) * reach)
        .closePath()
        .fill({ color: 0xfff4c8, alpha: 0.3 * darkness });
      const [headX, headY] = at(SKIER_HEADLAMP, x, y);
      lights.circle(headX, headY, 4).fill({ color: 0xfff4c8, alpha: 0.25 * darkness });
      lights.circle(headX, headY, 1.3).fill({ color: 0xfffbe8, alpha: darkness });
    }
  }

  /** Where the team is for a photo, in tiles, and how it is moving; null when out of sight. */
  get photoPose(): { x: number; y: number; heading: number; stride: number; gait: number } | null {
    return this.active ? { x: this.px, y: this.py, heading: this.shown, stride: this.stride, gait: this.stride * 0.41 } : null;
  }

  get visibleAt(): { x: number; y: number } | null {
    return this.active ? { x: this.px * PX, y: this.py * PX } : null;
  }
}
