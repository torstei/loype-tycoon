import { DOG_DATA } from "./dog-data";

/** Manu and Nanook loping, as triangles in metres: x forward, y to the left, z up, between the hips on the ground at 0. */
export interface DogModel {
  /** Positions at each moment of one stride. */
  frames: Float32Array[];
  indices: Uint16Array;
  /** sRGB, three per triangle, for each dog. */
  coats: Uint8Array[];
}

/** Where the tug line meets the harness over the tail, and the collar, in the dog's metres. */
export const DOG_TAIL: [number, number, number] = [-0.34, 0, 0.56];
export const DOG_COLLAR: [number, number, number] = [0.36, 0, 0.56];
/** The dogs run side by side this far apart, this far ahead of the skijorer's feet. */
export const DOG_SPACING = 0.46;
export const DOG_LEAD = 2.2;
/** Strides a second, whatever the speed. */
export const DOG_STRIDE_HZ = 2.4;

function decode(text: string): DogModel {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "DOG1") {
    throw new Error("dog-data.ts is not a dog model");
  }
  const [dogs, count, v, t] = [bytes[4], bytes[5], view.getUint16(6, true), view.getUint16(8, true)];
  let at = 10;
  const indices = new Uint16Array(t * 3);
  for (let i = 0; i < t * 3; i++, at += 2) {
    indices[i] = view.getUint16(at, true);
  }
  const frames = Array.from({ length: count }, () => {
    const p = new Float32Array(v * 3);
    for (let i = 0; i < v * 3; i++, at += 2) {
      p[i] = view.getInt16(at, true) / 4096;
    }
    return p;
  });
  const coats = Array.from({ length: dogs }, () => bytes.slice(at, (at += t * 3)));
  return { frames, indices, coats };
}

export const DOGS = decode(DOG_DATA);

/** The frame for a gait phase counted in strides. */
export function dogFrame(phase: number): Float32Array {
  const n = DOGS.frames.length;
  return DOGS.frames[((Math.floor(phase * n) % n) + n) % n];
}
