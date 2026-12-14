import { SKIER_DATA } from "./skier-data";

/** Which skier the photo shows: the parts each kind wears, as in `SkierStride.kinds`. */
export type Outfit = "family" | "fitness" | "racer" | "skijorer";
export const OUTFIT_BIT: Record<Outfit, number> = { family: 1, fitness: 2, racer: 4, skijorer: 8 };

/** Colours a part takes from the skier rather than the model; `SKI` keeps its own colour. */
export const Role = { NONE: 0, JACKET: 1, HAT: 2, TROUSERS: 3, SKI: 4 } as const;

/** The skier at one moment of the stride, as triangles in metres: x forward, y to the left, z up. */
export interface SkierStride {
  positions: Float32Array;
  indices: Uint16Array;
  /** sRGB, three per triangle. */
  colours: Uint8Array;
  /** Per triangle, a `Role`. */
  roles: Uint8Array;
  /** Per triangle, the `OUTFIT_BIT`s of the kinds that wear it. */
  kinds: Uint8Array;
}

const POS_SCALE = 1 / 4096;

/** The red-bearded skijorer who runs Manu and Nanook, in green. */
export const SKIJORER = { outfit: "skijorer", jacket: 0x2f7d4a, hat: 0x23323d } as const;
/** The front of the skijorer's belt, where the dog line is clipped on. */
export const SKIER_BELT: [number, number, number] = [0.15, 0, 0.95];

/** The front of the hat, where a headlamp sits. */
export const SKIER_HEADLAMP: [number, number, number] = [0.25, 0, 1.66];

function decode(text: string): SkierStride[] {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "SKR1") {
    throw new Error("skier-data.ts is not a skier model");
  }
  let at = 6;
  return Array.from({ length: view.getUint16(4, true) }, () => {
    const v = view.getUint16(at, true);
    const t = view.getUint16(at + 2, true);
    at += 4;
    const positions = new Float32Array(v * 3);
    for (let i = 0; i < v * 3; i++, at += 2) {
      positions[i] = view.getInt16(at, true) * POS_SCALE;
    }
    const indices = new Uint16Array(t * 3);
    for (let i = 0; i < t * 3; i++, at += 2) {
      indices[i] = view.getUint16(at, true);
    }
    const take = (n: number) => bytes.slice(at, (at += n));
    return { positions, indices, colours: take(t * 3), roles: take(t), kinds: take(t) };
  });
}

/** Left leg forward, legs passing, right leg forward. */
export const SKIER_STRIDES = decode(SKIER_DATA);

/** The stride frame for a skier's stride phase, which runs as the map's figure does: sin > 0 has the left leg forward. */
export function strideFrame(stride: number): SkierStride {
  const s = Math.sin(stride);
  return SKIER_STRIDES[s > 0.45 ? 0 : s < -0.45 ? 2 : 1];
}
