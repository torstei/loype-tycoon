/**
 * A game controller, read through the Gamepad API in the standard (Xbox) layout.
 *
 * On the map the sticks walk the crew and move the camera. Whenever a dialog or menu is open the
 * controller moves between its buttons instead, and Y does the same for the toolbar. Everything
 * else is sent on as the key the keyboard already uses for it, so the two never drift apart.
 */

export type PadContext = "map" | "photo" | "drive";

export interface PadGame {
  context(): PadContext;
  step(dx: number, dy: number): void;
  pan(dx: number, dy: number): void;
  /** What a click on the crew's tile would do. */
  press(): void;
  zoom(steps: number): void;
}

const A = 0, B = 1, X = 2, Y = 3, LB = 4, RB = 5, LT = 6, RT = 7, VIEW = 8, MENU = 9;
const UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;

const STICK_DEADZONE = 0.5;
const PAN_DEADZONE = 0.2;
const PAN_SPEED = 1100;
const REPEAT_DELAY = 0.3;
const REPEAT_EVERY = 0.11;
const ZOOM_REPEAT_EVERY = 0.35;

/** Front to back: the first of these that is open takes the controller. The overview stays open while playing, so Y reaches it instead. */
const PANELS = [
  "#start", "#touch-tips", "#crossing", "#build-plan", "#season", "#game-menu", "#accounts", "#kiosk", "#lift",
  "#speed-menu", "#tool-menu", "#report", "#paper", "#feed", "#inspect",
];
const FOCUSABLE = "button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1'])";

const shown = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

function sendKey(code: string, key = code) {
  const init = { code, key, bubbles: true, cancelable: true };
  document.body.dispatchEvent(new KeyboardEvent("keydown", init));
  document.body.dispatchEvent(new KeyboardEvent("keyup", init));
}

/** Which way a held input points, and when it next fires. */
class Repeater {
  private held: string | null = null;
  private next = 0;

  /** True when `dir` should act now: on the first frame, then after a pause, then steadily. */
  fire(dir: string | null, now: number, every = REPEAT_EVERY, repeat = true): boolean {
    if (dir !== this.held) {
      this.held = dir;
      this.next = now + REPEAT_DELAY;
      return dir !== null;
    }
    if (dir === null || !repeat || now < this.next) {
      return false;
    }
    this.next = now + every;
    return true;
  }
}

export class Gamepads {
  private game: PadGame | null = null;
  private pressed: boolean[] = [];
  private readonly walk = new Repeater();
  private readonly zoomRepeat = new Repeater();
  private last = performance.now() / 1000;
  private running = false;
  /** The button the controller is on, when it is moving between buttons rather than on the map. */
  private focused: HTMLElement | null = null;
  /** The open panel the controller was put into, or "bar" for the toolbar on Y. */
  private scope: string | null = null;
  /** Its place among the panel's buttons, for when the panel is drawn anew. */
  private index = 0;
  private manual = false;
  private dismissed = false;
  private seen = "";
  private backFrom: string | null = null;
  private onConnect: (() => void) | null = null;

  constructor() {
    // Xbox's browser drives a mouse pointer with the controller unless the page asks for the pad itself.
    const nav = navigator as Navigator & { gamepadInputEmulation?: string };
    if ("gamepadInputEmulation" in nav) {
      nav.gamepadInputEmulation = "gamepad";
    }
    window.addEventListener("gamepadconnected", () => {
      document.documentElement.classList.add("pad");
      this.onConnect?.();
      this.start();
    });
    if (navigator.getGamepads?.().some((p) => p)) {
      document.documentElement.classList.add("pad");
      this.start();
    }
  }

  attach(game: PadGame, onConnect: () => void) {
    this.game = game;
    this.onConnect = onConnect;
    if (this.running) {
      onConnect();
    }
  }

  private start() {
    if (this.running) {
      return;
    }
    this.running = true;
    const frame = () => {
      this.poll();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private poll() {
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, now - this.last);
    this.last = now;
    const pad = navigator.getGamepads?.().find((p): p is Gamepad => !!p && p.connected);
    if (!pad) {
      return;
    }
    const down = (i: number) => (pad.buttons[i]?.value ?? 0) > 0.5;
    const hit = (i: number) => down(i) && !this.pressed[i];
    const axis = (i: number) => pad.axes[i] ?? 0;

    const dx = (down(RIGHT) ? 1 : 0) - (down(LEFT) ? 1 : 0);
    const dy = (down(DOWN) ? 1 : 0) - (down(UP) ? 1 : 0);
    const stick = this.direction(axis(0), axis(1));
    const dir = dx || dy ? ([dx, dy] as [number, number]) : stick;

    const panel = this.openPanel();
    const context = this.game?.context() ?? "map";
    this.followPanel(panel, context);

    if (hit(Y)) {
      this.toggleBar(panel);
    }

    if (this.scope) {
      this.buttons(dir, now, hit, panel);
      this.scroll(axis(2), axis(3), dt);
    } else if (context === "photo" || context === "drive") {
      this.photo(dir, now, hit, context);
    } else {
      this.map(dir, now, hit, axis(2), axis(3), dt);
    }
    if (!this.scope && this.game) {
      const zoom = (down(RT) ? 1 : 0) - (down(LT) ? 1 : 0);
      if (this.zoomRepeat.fire(zoom ? String(zoom) : null, now, ZOOM_REPEAT_EVERY)) {
        if (context === "map") {
          this.game.zoom(zoom);
        } else {
          sendKey(zoom > 0 ? "Equal" : "Minus", zoom > 0 ? "+" : "-");
        }
      }
    }
    if (hit(LB)) {
      sendKey("Comma", ",");
    }
    if (hit(RB)) {
      sendKey("Period", ".");
    }
    if (hit(MENU)) {
      sendKey("Space", " ");
    }
    if (hit(VIEW)) {
      sendKey("KeyH", "h");
    }
    this.pressed = pad.buttons.map((b) => b.value > 0.5);
  }

  /** The stick's direction in eight steps, or null when it rests in the middle. */
  private direction(x: number, y: number): [number, number] | null {
    if (Math.hypot(x, y) < STICK_DEADZONE) {
      return null;
    }
    const octant = Math.round(Math.atan2(y, x) / (Math.PI / 4));
    const angle = (octant * Math.PI) / 4;
    return [Math.round(Math.cos(angle)), Math.round(Math.sin(angle))];
  }

  private map(dir: [number, number] | null, now: number, hit: (i: number) => boolean, rx: number, ry: number, dt: number) {
    const game = this.game;
    if (!game) {
      return;
    }
    if (this.walk.fire(dir ? dir.join() : null, now) && dir) {
      game.step(dir[0], dir[1]);
    }
    const pan = (v: number) => (Math.abs(v) < PAN_DEADZONE ? 0 : Math.sign(v) * ((Math.abs(v) - PAN_DEADZONE) / (1 - PAN_DEADZONE)) ** 2);
    const px = pan(rx);
    const py = pan(ry);
    if (px || py) {
      game.pan(-px * PAN_SPEED * dt, -py * PAN_SPEED * dt);
    }
    if (hit(A)) {
      game.press();
    }
    if (hit(B)) {
      sendKey("Escape");
    }
    if (hit(X)) {
      sendKey("KeyT", "t");
    }
  }

  /** Behind the camera or at the wheel, the arrows already aim, tilt and steer. */
  private photo(dir: [number, number] | null, now: number, hit: (i: number) => boolean, context: PadContext) {
    const key = !dir ? null : dir[1] < 0 ? "ArrowUp" : dir[1] > 0 ? "ArrowDown" : dir[0] < 0 ? "ArrowLeft" : "ArrowRight";
    // A held turn would flick the wheel back and forth.
    if (this.walk.fire(key, now, REPEAT_EVERY, context === "photo") && key) {
      sendKey(key);
    }
    if (hit(A)) {
      sendKey("Enter");
    }
    if (hit(B)) {
      sendKey("Escape");
    }
    if (hit(X) && context === "drive") {
      sendKey("Backspace");
    }
  }

  private openPanel(): HTMLElement | null {
    for (const selector of PANELS) {
      const el = document.querySelector<HTMLElement>(selector);
      if (el && !el.hidden && shown(el) && this.targets(el).length > 0) {
        return el;
      }
    }
    return null;
  }

  /**
   * A panel that opens takes the controller, and the map gets it back when the panel closes. Y
   * hands it over by hand, which holds until the open panel or the mode changes.
   */
  private followPanel(panel: HTMLElement | null, context: PadContext) {
    const id = panel ? `#${panel.id}` : null;
    if (this.backFrom !== null) {
      // B did not close it: it has no Escape of its own, so B just lets go of it.
      this.dismissed ||= this.backFrom === id;
      this.backFrom = null;
    }
    const seen = `${id}|${context}`;
    if (seen !== this.seen) {
      this.seen = seen;
      this.dismissed = false;
      this.manual &&= this.scope === "bar";
    }
    let want: string | null;
    if (this.dismissed) {
      want = null;
    } else if (this.manual && this.scope) {
      want = this.scope === "bar" && id && id !== "#inspect" ? id : this.scope;
    } else {
      want = id && !(id === "#inspect" && context !== "map") ? id : null;
    }
    if (want !== this.scope) {
      this.go(want, panel);
    } else if (this.scope && this.focused && !this.focused.isConnected) {
      const all = this.targets(this.root(panel));
      this.focus(all[Math.min(this.index, all.length - 1)] ?? null);
    }
  }

  private toggleBar(panel: HTMLElement | null) {
    if (this.scope) {
      this.dismissed = panel !== null;
      this.manual = false;
      this.go(null, panel);
      return;
    }
    this.dismissed = false;
    this.manual = true;
    this.go(panel ? `#${panel.id}` : "bar", panel);
  }

  private go(scope: string | null, panel: HTMLElement | null) {
    this.scope = scope;
    const from = scope === "bar" ? document.getElementById("tools") ?? document.body : this.root(panel);
    this.focus(scope ? this.first(from) : null);
  }

  private root(panel: HTMLElement | null): HTMLElement {
    return this.scope === "bar" ? document.body : panel ?? document.body;
  }

  private targets(root: HTMLElement): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !(el as HTMLButtonElement).disabled && shown(el));
  }

  private first(root: HTMLElement): HTMLElement | null {
    const all = this.targets(root);
    return all.find((el) => el.classList.contains("primary")) ?? all[0] ?? null;
  }

  private focus(el: HTMLElement | null) {
    this.focused?.classList.remove("pad-focus");
    this.focused = el;
    if (el) {
      this.index = Math.max(0, this.targets(this.root(this.openPanel())).indexOf(el));
      el.classList.add("pad-focus");
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
    } else if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  private buttons(dir: [number, number] | null, now: number, hit: (i: number) => boolean, panel: HTMLElement | null) {
    const root = this.root(panel);
    if (this.walk.fire(dir ? dir.join() : null, now) && dir) {
      const next = this.neighbour(this.targets(root), dir);
      if (next) {
        this.focus(next);
      }
    }
    if (hit(A) && this.focused?.isConnected) {
      this.focused.click();
    }
    if (hit(B)) {
      if (this.scope === "bar") {
        this.manual = false;
        this.go(null, panel);
      } else {
        this.backFrom = this.scope;
        sendKey("Escape");
      }
    }
  }

  /** The nearest button in the direction pushed, favouring those straight ahead over those off to the side. */
  private neighbour(all: HTMLElement[], [dx, dy]: [number, number]): HTMLElement | null {
    const from = this.focused?.isConnected ? this.focused.getBoundingClientRect() : null;
    if (!from) {
      return all[0] ?? null;
    }
    const cx = from.left + from.width / 2;
    const cy = from.top + from.height / 2;
    let best: HTMLElement | null = null;
    let bestScore = Infinity;
    for (const el of all) {
      if (el === this.focused) {
        continue;
      }
      const r = el.getBoundingClientRect();
      const ex = Math.max(r.left - cx, 0, cx - r.right) * Math.sign(r.left + r.width / 2 - cx);
      const ey = Math.max(r.top - cy, 0, cy - r.bottom) * Math.sign(r.top + r.height / 2 - cy);
      const ahead = ex * dx + ey * dy;
      const centreAhead = (r.left + r.width / 2 - cx) * dx + (r.top + r.height / 2 - cy) * dy;
      if (centreAhead <= 1) {
        continue;
      }
      const aside = Math.abs(dx ? r.top + r.height / 2 - cy : r.left + r.width / 2 - cx);
      const score = Math.max(ahead, 0) + aside * 2;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    return best;
  }

  /** The right stick scrolls a long panel. */
  private scroll(rx: number, ry: number, dt: number) {
    if (Math.abs(ry) < PAN_DEADZONE && Math.abs(rx) < PAN_DEADZONE) {
      return;
    }
    let el: HTMLElement | null = this.focused;
    while (el && el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth) {
      el = el.parentElement;
    }
    el?.scrollBy(rx * 900 * dt, ry * 900 * dt);
  }
}
