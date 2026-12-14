import { SPRUCE_DATA } from "./spruce-data";

/** What a triangle of the spruce is, which decides how it is coloured and lit. */
export const Bough = { BARK: 0, NEEDLES: 1, SNOW: 2 } as const;

/** The spruce as triangles, one unit tall: z up from the foot of the trunk. */
export interface Spruce {
  positions: Float32Array;
  indices: Uint16Array;
  /** sRGB, three per triangle. */
  colours: Uint8Array;
  /** Per triangle, a `Bough`. */
  kinds: Uint8Array;
  /** Per triangle, its outward normal. */
  normals: Float32Array;
}

const POS_SCALE = 1 / 4096;

function decode(text: string): Spruce[] {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "SPR2") {
    throw new Error("spruce-data.ts is not a spruce model");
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
    const colours = take(t * 3);
    const kinds = take(t);
    const normals = new Float32Array(t * 3);
    for (let i = 0; i < t; i++) {
      const [a, b, c] = [indices[i * 3] * 3, indices[i * 3 + 1] * 3, indices[i * 3 + 2] * 3];
      const e1 = [positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]];
      const e2 = [positions[c] - positions[a], positions[c + 1] - positions[a + 1], positions[c + 2] - positions[a + 2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const len = Math.hypot(n[0], n[1], n[2]) || 1;
      normals.set([n[0] / len, n[1] / len, n[2] / len], i * 3);
    }
    return { positions, indices, colours, kinds, normals };
  });
}

/** The spruce close up, and with fewer branches and sections for one seen from afar. */
export const [SPRUCE, SPRUCE_FAR] = decode(SPRUCE_DATA);
