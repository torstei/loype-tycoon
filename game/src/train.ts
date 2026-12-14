import { type Model, type Vec3 } from "./snowcat";
import { TRAIN_DATA } from "./train-data";

/** Per triangle, what part of a carriage it is, where that matters. */
export const CarPart = {
  /** A passenger window, lit after dark. */
  WINDOW: 1,
  /** Head lamps, at the front of the train. */
  HEAD: 2,
  /** Tail lamps, at the back. */
  TAIL: 4,
  /** The roof and the bellows, painted lighter on the map, where they are what shows from above. */
  ROOF: 8,
  BELLOWS: 16,
} as const;

const POS_SCALE = 1 / 1024;

/** A carriage, from the joint behind it to the joint ahead or the tip of its nose. */
export interface Carriage extends Model {
  /** In metres. */
  length: number;
}

/** Where an end carriage's lamps are, for the glow after dark. */
export const TRAIN_LIGHTS = {
  head: [[11.0, 0.5, 1.6], [11.0, -0.5, 1.6]] as Vec3[],
  tail: [[11.0, 0.25, 1.6], [11.0, -0.25, 1.6]] as Vec3[],
};

/** How high the top of the rails is above the ground. */
export const RAIL_HEIGHT = 0.4;

function decode(text: string): Carriage[] {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "TRN2") {
    throw new Error("train-data.ts is not a train model");
  }
  let at = 6;
  return Array.from({ length: view.getUint16(4, true) }, () => {
    const length = view.getUint16(at, true) / 100;
    const v = view.getUint16(at + 2, true);
    const t = view.getUint16(at + 4, true);
    at += 6;
    const positions = new Float32Array(v * 3);
    for (let i = 0; i < v * 3; i++, at += 2) {
      positions[i] = view.getInt16(at, true) * POS_SCALE;
    }
    const indices = new Uint16Array(t * 3);
    for (let i = 0; i < t * 3; i++, at += 2) {
      indices[i] = view.getUint16(at, true);
    }
    const take = (n: number) => bytes.slice(at, (at += n));
    return { length, positions, indices, colours: take(t * 3), flags: take(t) };
  });
}

const [END, PLAIN, PANTOGRAPH] = decode(TRAIN_DATA);

/**
 * The carriages of one train, front to back: x forward, y to the left, z up from the rails, the
 * driver's cab of an end carriage at +x. The last one is turned round, its cab at the back.
 */
export const TRAIN_SET: Carriage[] = [END, PLAIN, PANTOGRAPH, PLAIN, END];
