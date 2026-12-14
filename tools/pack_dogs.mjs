#!/usr/bin/env node
// Build the skijorer's huskies, Manu and Nanook, for the game from the procedural sled dog in the
// mushing simulator (web/src/dog.ts there), posed through one stride of a lope.
//
//     MUSHING=/path/to/mushing-simulator tools/pack_dogs.mjs
//
// Writes game/src/dog-data.ts: one base64 string of, little-endian,
//
//     "DOG1", u8 dog count D, u8 frame count F, u16 vertex count V, u16 triangle count T
//     T x 3 u16    vertex indices
//     F x V x 3 i16   positions per frame, 1/4096 m, x forward, y to the left, z up, the point
//                     between the hips on the ground at 0; the dogs differ only in colour
//     D x T x 3 u8    sRGB colour per dog

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ts = createRequire(join(ROOT, "game", "package.json"))("typescript");
const OUT = join(ROOT, "game", "src", "dog-data.ts");
const MUSHING = process.env.MUSHING ?? resolve(ROOT, "..", "mushing-simulator");
/** Sides round each tube: enough for a dog a few metres from the camera. */
const SEGS = 6;
const FRAMES = 6;
/** A lope, pulling. */
const SPEED = 6;
const STRIDE_HZ = 2.4;
const POS_SCALE = 4096;

const hex = (n) => [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
/** Manu light grey, Nanook darker, both in orange harness as on the map. */
const DOGS = [
  { saddle: hex(0x6b737d), light: hex(0xe6e4df), harness: hex(0xe8591a), saddleDepth: 0.95 },
  { saddle: hex(0x3a3f46), light: hex(0xd9d5cc), harness: hex(0xe8591a), saddleDepth: 1.1 },
];

function replaceOnce(text, from, to) {
  if (text.split(from).length !== 2) {
    throw new Error(`dog.ts has changed: expected one ${JSON.stringify(from)}`);
  }
  return text.replace(from, to);
}

// dog.ts builds its meshes from module-level settings and keeps addDog to itself: take a copy with
// fewer sides, without its imports from the simulator, that hands out what is needed here.
let source = readFileSync(join(MUSHING, "web", "src", "dog.ts"), "utf8");
source = replaceOnce(source, 'import type { Vec3 } from "./gl";', "type Vec3 = [number, number, number];");
source = replaceOnce(source, 'import { ROAD_FLOATS } from "./roads";', "const ROAD_FLOATS = 9;");
source = replaceOnce(source, "const SEGS = 12;", `const SEGS = ${SEGS};`);
source += "\nexport { addDog, Body };\n";
const tmp = mkdtempSync(join(tmpdir(), "pack-dogs-"));
let dog;
try {
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  writeFileSync(join(tmp, "dog.mjs"), js);
  dog = await import(pathToFileURL(join(tmp, "dog.mjs")).href);
} finally {
  rmSync(tmp, { recursive: true });
}

const ground = () => 0;
/** The dog posed at stride frame `f`, as dog.ts builds it: x forward, y up, z to the right, with colours. */
const posed = (look, f) => {
  const body = new dog.Body();
  dog.addDog(body, look, { pos: [0, 0, 0], heading: 0, speed: SPEED, time: f / FRAMES / STRIDE_HZ, ground }, 0);
  return body;
};
const frames = Array.from({ length: FRAMES }, (_, f) => posed(DOGS[0], f));
const n = frames[0].v.length / 9;
const indices = frames[0].i;
for (const [k, look] of DOGS.entries()) {
  for (let f = 0; f < FRAMES; f++) {
    const body = k === 0 ? frames[f] : posed(look, f);
    if (body.v.length !== n * 9 || body.i.some((x, j) => x !== indices[j]) || body.v.some((x, j) => j % 9 < 3 && x !== frames[f].v[j])) {
      throw new Error("the dogs' meshes differ in more than colour");
    }
  }
}
// Points that coincide in every frame (tube seams, the tips of the round ends) are merged, and
// triangles left without area dropped.
const quantised = frames.map((body) =>
  Array.from({ length: n }, (_, k) => [body.v[k * 9], -body.v[k * 9 + 2], body.v[k * 9 + 1]].map((c) => Math.round(c * POS_SCALE))),
);
const merged = new Map();
const remap = Array.from({ length: n }, (_, k) => {
  const key = quantised.map((q) => q[k].join(",")).join("/");
  if (!merged.has(key)) {
    merged.set(key, { id: merged.size, k });
  }
  return merged.get(key).id;
});
const kept = [];
for (let t = 0; t < indices.length / 3; t++) {
  const [a, b, c] = [0, 1, 2].map((j) => remap[indices[t * 3 + j]]);
  if (a !== b && b !== c && a !== c) {
    kept.push(t);
  }
}
const V = merged.size;
const T = kept.length;
if (V > 0xffff) {
  throw new Error(`${V} vertices do not fit 16-bit indices`);
}
const firsts = [...merged.values()].map((m) => m.k);
const tri = Uint16Array.from(kept.flatMap((t) => [0, 1, 2].map((j) => remap[indices[t * 3 + j]])));
const positions = quantised.map((q) => Buffer.from(Int16Array.from(firsts.flatMap((k) => q[k])).buffer));
// One colour per triangle, the mean of its corners; the coat hardly changes over the stride.
const colours = DOGS.map((look, d) => {
  const v = (d === 0 ? frames[0] : posed(look, 0)).v;
  return Buffer.from(
    kept.flatMap((t) => [6, 7, 8].map((c) => Math.round(Math.min(1, Math.max(0, [0, 1, 2].reduce((s, j) => s + v[indices[t * 3 + j] * 9 + c], 0) / 3)) * 255))),
  );
});
const head = Buffer.alloc(10);
head.write("DOG1", 0, "latin1");
head.writeUInt8(DOGS.length, 4);
head.writeUInt8(FRAMES, 5);
head.writeUInt16LE(V, 6);
head.writeUInt16LE(T, 8);
const out = Buffer.concat([head, Buffer.from(tri.buffer), ...positions, ...colours]);
const text = out.toString("base64");
const lines = [];
for (let i = 0; i < text.length; i += 96) {
  lines.push(`  "${text.slice(i, i + 96)}"`);
}
writeFileSync(OUT, `// Generated by tools/pack_dogs.mjs from the mushing simulator's sled dog; see that script for the layout.\nexport const DOG_DATA =\n${lines.join(" +\n")};\n`);
console.log(`game/src/dog-data.ts: ${DOGS.length} dogs, ${FRAMES} frames, ${V} vertices, ${T} triangles, ${out.length} bytes`);
