import { Container, Sprite, Texture } from "pixi.js";
import { GameMap } from "./map";
import { Ground, snowKey } from "./melt";
import { CHUNK, ChunkDrawing, landscapeFields, LandscapeFields, PX, renderChunk, SHADOW_SCALE } from "./render";
import { renderShadows } from "./shadows";
import { Sun, sunStep } from "./sun";

/** Milliseconds a frame may spend drawing shadows again as the sun moves. */
const SHADOW_BUDGET_MS = 4;

interface Chunk {
  sprite: Sprite;
  used: number;
  snow: string;
  drawing: ChunkDrawing;
  shadow?: Sprite;
  /** The sun the shadow was drawn for; empty when it must be drawn again. */
  sun: string;
}

/** Chunks kept drawn at once; each is 800×800 px, so this caps the landscape at about 100 MB. */
const MAX_CHUNKS = 40;

/**
 * The detailed landscape, drawn chunk by chunk as it comes into view and forgotten again when
 * it has been out of view the longest. The overview map underneath stands in until a chunk is ready.
 * When the snow changes enough to show, chunks in view are drawn again one by one, each staying
 * as it was until its new drawing replaces it. The sun's shadows lie on top, in a layer of their
 * own, drawn again as the sun moves.
 */
export class LandscapeChunks {
  readonly layer = new Container();
  private readonly land = new Container();
  private readonly shade = new Container();
  readonly fields: LandscapeFields;
  private readonly chunks = new Map<string, Chunk>();
  private sun: Sun = { altitude: 0, azimuth: Math.PI };
  private sunKey = "";
  private current: Ground | undefined;
  private snow = "vinter";
  private readonly lowest: number;
  private readonly highest: number;
  private readonly deepestNeed: number;
  private frame = 0;
  private readonly cols: number;
  private readonly rows: number;

  constructor(private readonly map: GameMap) {
    this.fields = landscapeFields(map);
    this.layer.addChild(this.land, this.shade);
    this.shade.alpha = 0;
    this.cols = Math.ceil(map.width / CHUNK);
    this.rows = Math.ceil(map.height / CHUNK);
    let lowest = Infinity;
    let highest = -Infinity;
    for (const e of map.elevation) {
      lowest = Math.min(lowest, e);
      highest = Math.max(highest, e);
    }
    this.lowest = lowest;
    this.highest = highest;
    this.deepestNeed = this.fields.need.reduce((a, b) => Math.max(a, b), -Infinity);
  }

  /**
   * Follow the snow and the new grass, given as fixed profiles, so chunks drawn later under the
   * same key match those drawn earlier. Returns whether it now looks different from before.
   */
  setGround(ground: Ground): boolean {
    const key = this.snowKey(ground);
    if (key === this.snow) {
      return false;
    }
    this.snow = key;
    this.current = key === "vinter" ? undefined : ground;
    return true;
  }

  /** What the ground looks like: the same key means the same drawing. */
  snowKey(ground: Ground): string {
    return snowKey(ground, this.lowest, this.highest, this.deepestNeed);
  }

  /**
   * Where the sun stands, and how strongly its shadows show: none at night, faint under cloud.
   * The shadows follow it in steps, a few chunks a frame.
   */
  setSun(sun: Sun, strength: number) {
    this.shade.alpha = strength;
    if (strength <= 0) {
      return;
    }
    const step = sunStep(sun);
    this.sun = step.sun;
    this.sunKey = step.key;
  }

  /** The ground the chunks are drawn for, or nothing in deep winter. */
  get ground(): Ground | undefined {
    return this.current;
  }

  /** Make sure the chunks covering a world-pixel rectangle are drawn, a few per frame. */
  update(x0: number, y0: number, x1: number, y1: number, budgetMs = 12) {
    this.frame++;
    const size = CHUNK * PX;
    const cx0 = Math.max(0, Math.floor(x0 / size));
    const cy0 = Math.max(0, Math.floor(y0 / size));
    const cx1 = Math.min(this.cols - 1, Math.floor(x1 / size));
    const cy1 = Math.min(this.rows - 1, Math.floor(y1 / size));
    const midX = (x0 + x1) / 2 / size;
    const midY = (y0 + y1) / 2 / size;
    const missing: [number, number][] = [];
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = this.chunks.get(`${cx},${cy}`);
        if (c) {
          c.used = this.frame;
        }
        if (!c || c.snow !== this.snow) {
          missing.push([cx, cy]);
        }
      }
    }
    // Nearest the middle of the screen first; always at least one per frame.
    missing.sort((a, b) => Math.hypot(a[0] + 0.5 - midX, a[1] + 0.5 - midY) - Math.hypot(b[0] + 0.5 - midX, b[1] + 0.5 - midY));
    const start = performance.now();
    for (const [cx, cy] of missing) {
      this.draw(cx, cy);
      if (performance.now() - start > budgetMs) {
        break;
      }
    }
    if (this.shade.alpha > 0) {
      const stale: [number, number][] = [];
      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const c = this.chunks.get(`${cx},${cy}`);
          if (c && c.sun !== this.sunKey) {
            stale.push([cx, cy]);
          }
        }
      }
      stale.sort((a, b) => Math.hypot(a[0] + 0.5 - midX, a[1] + 0.5 - midY) - Math.hypot(b[0] + 0.5 - midX, b[1] + 0.5 - midY));
      const shadeStart = performance.now();
      for (const [cx, cy] of stale) {
        this.drawShadow(cx, cy);
        if (performance.now() - shadeStart > (budgetMs > 100 ? budgetMs : SHADOW_BUDGET_MS)) {
          break;
        }
      }
    }
    this.evict();
  }

  /** Draw everything at once; for screenshots and tests. */
  drawAll() {
    for (let cy = 0; cy < this.rows; cy++) {
      for (let cx = 0; cx < this.cols; cx++) {
        if (this.chunks.get(`${cx},${cy}`)?.snow !== this.snow) {
          this.draw(cx, cy);
        }
        if (this.shade.alpha > 0 && this.chunks.get(`${cx},${cy}`)?.sun !== this.sunKey) {
          this.drawShadow(cx, cy);
        }
      }
    }
  }

  get size(): number {
    return this.chunks.size;
  }

  private draw(cx: number, cy: number) {
    const key = `${cx},${cy}`;
    const drawing = renderChunk(this.map, cx, cy, this.fields, this.current);
    const sprite = new Sprite(Texture.from(drawing.canvas));
    sprite.position.set(cx * CHUNK * PX, cy * CHUNK * PX);
    this.land.addChild(sprite);
    const old = this.chunks.get(key);
    old?.sprite.destroy({ texture: true, textureSource: true });
    // The old shadow stays until the new one is drawn: it is near enough.
    this.chunks.set(key, { sprite, used: this.frame, snow: this.snow, drawing, shadow: old?.shadow, sun: "" });
  }

  private drawShadow(cx: number, cy: number) {
    const c = this.chunks.get(`${cx},${cy}`)!;
    const shadow = new Sprite(Texture.from(renderShadows(this.map, cx, cy, this.sun, c.drawing, { highest: this.highest })));
    shadow.position.set(cx * CHUNK * PX, cy * CHUNK * PX);
    shadow.scale.set(1 / SHADOW_SCALE);
    this.shade.addChild(shadow);
    c.shadow?.destroy({ texture: true, textureSource: true });
    c.shadow = shadow;
    c.sun = this.sunKey;
  }

  private evict() {
    if (this.chunks.size <= MAX_CHUNKS) {
      return;
    }
    const oldest = [...this.chunks.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [key, c] of oldest.slice(0, this.chunks.size - MAX_CHUNKS)) {
      if (c.used === this.frame) {
        break;
      }
      c.sprite.destroy({ texture: true, textureSource: true });
      c.shadow?.destroy({ texture: true, textureSource: true });
      this.chunks.delete(key);
    }
  }
}
