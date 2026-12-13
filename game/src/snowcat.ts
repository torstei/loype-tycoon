import { SNOWCAT_DATA } from "./snowcat-data";

export type Vec3 = [number, number, number];

/** The snowcat as triangles in metres: x forward, y to the left, z up, the tracks on z = 0. */
export interface Model {
  positions: Float32Array;
  indices: Uint16Array;
  /** sRGB, three per triangle. */
  colours: Uint8Array;
  /** Per triangle, `Part` flags. */
  flags: Uint8Array;
}

export const Part = {
  /** Shines after dark. */
  LAMP: 1,
  /** The cab, which the driver sees from inside. */
  CAB: 2,
} as const;

const POS_SCALE = 1 / 4096;

/** Where its lights are on the model, for the glow after dark. */
export const SNOWCAT_LIGHTS = {
  tail: [[-1.86, 0.6, 0.85], [-1.86, -0.6, 0.85]] as Vec3[],
  head: [[2.14, 0.6, 1.36], [2.14, -0.6, 1.36]] as Vec3[],
  beacon: [-0.9, 0, 3.0] as Vec3,
};

/** The driver's eyes on the model. */
export const SNOWCAT_SEAT: Vec3 = [-0.6, 0, 2.15];

/** The front of the cab sloping back from the bonnet to the roof: its x at a height. */
const screenX = (z: number) => 0.62 - (0.32 * (z - 1.75)) / 0.95;
const [SILL, HEAD] = [1.86, 2.6];

/** The cab's glass, each pane round its edge; the cab in between is the frame round the view. */
export const SNOWCAT_WINDOWS: Vec3[][] = [
  [[screenX(SILL), -0.98, SILL], [screenX(SILL), 0.98, SILL], [screenX(HEAD), 0.98, HEAD], [screenX(HEAD), -0.98, HEAD]],
  ...[-1, 1].flatMap((s): Vec3[][] => [
    [[screenX(SILL) - 0.1, s * 1.05, SILL], [-0.42, s * 1.05, SILL], [-0.42, s * 1.05, HEAD], [screenX(HEAD) - 0.1, s * 1.05, HEAD]],
    [[-0.5, s * 1.05, SILL], [-1.3, s * 1.05, SILL], [-1.3, s * 1.05, HEAD], [-0.5, s * 1.05, HEAD]],
  ]),
  [[-1.5, -0.8, 1.9], [-1.5, 0.8, 1.9], [-1.5, 0.8, 2.55], [-1.5, -0.8, 2.55]],
];

/** The top of the dashboard, under the windscreen. */
export const SNOWCAT_DASH: Vec3[] = [[0.1, -1.0, 1.8], [0.1, 1.0, 1.8], [screenX(1.8), 1.0, 1.8], [screenX(1.8), -1.0, 1.8]];

/** Gunnar's things: where each sits in the cab. */
export const SNOWCAT_CAB = {
  gauge: [0.4, 0.32, 1.84] as Vec3,
  note: [0.42, -0.12, 1.85] as Vec3,
  thermos: [0.38, -0.5, 1.8] as Vec3,
  levers: [[0.25, 0.5, 1.8], [0.25, -0.35, 1.8]] as Vec3[],
  leverTop: 1.92,
  pennant: [screenX(2.35) - 0.02, 0.5, 2.35] as Vec3,
  wiper: [[screenX(SILL) - 0.01, 0.05, SILL + 0.02], [screenX(2.35) - 0.01, -0.38, 2.35]] as Vec3[],
  mirrors: [[0.5, 1.32, 2.05], [0.5, -1.32, 2.05]] as Vec3[],
};

function decode(text: string): Model {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "CAT1") {
    throw new Error("snowcat-data.ts is not a snowcat model");
  }
  const v = view.getUint16(4, true);
  const t = view.getUint16(6, true);
  let at = 8;
  const positions = new Float32Array(v * 3);
  for (let i = 0; i < v * 3; i++, at += 2) {
    positions[i] = view.getInt16(at, true) * POS_SCALE;
  }
  const indices = new Uint16Array(t * 3);
  for (let i = 0; i < t * 3; i++, at += 2) {
    indices[i] = view.getUint16(at, true);
  }
  const colours = bytes.slice(at, at + t * 3);
  at += t * 3;
  const flags = bytes.slice(at, at + t);
  return { positions, indices, colours, flags };
}

export const SNOWCAT: Model = decode(SNOWCAT_DATA);
