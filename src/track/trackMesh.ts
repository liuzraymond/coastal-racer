import { Vector3 } from 'three';
import type { Track } from './track';
import { BARRIER_THICKNESS, ROAD_MARGIN, ROAD_SEGMENT_LENGTH } from '../config';

/** Plain arrays so both the renderer and the physics world can use them. */
export interface TriMesh {
  positions: Float32Array;
  indices: Uint32Array;
  uvs?: Float32Array;
}

const ROAD_TEXTURE_REPEAT = 8;

/** Road surface: one cross-section (left, right) every ROAD_SEGMENT_LENGTH metres. */
export function buildRoad(track: Track): TriMesh {
  const sections = Math.ceil(track.length / ROAD_SEGMENT_LENGTH);
  const half = track.halfWidth + ROAD_MARGIN;
  const positions = new Float32Array(sections * 6);
  const uvs = new Float32Array(sections * 4);
  const indices = new Uint32Array(sections * 6);
  const p = new Vector3(), r = new Vector3();
  // v must tile cleanly round the closed loop.
  const repeats = Math.round(track.length / ROAD_TEXTURE_REPEAT);
  for (let i = 0; i < sections; i++) {
    const s = (i / sections) * track.length;
    track.pointAt(s, p);
    track.rightAt(s, r);
    positions.set([p.x - r.x * half, p.y - r.y * half, p.z - r.z * half], i * 6);
    positions.set([p.x + r.x * half, p.y + r.y * half, p.z + r.z * half], i * 6 + 3);
    const v = (i / sections) * repeats;
    uvs.set([0, v, 1, v], i * 4);
    const l0 = i * 2, r0 = l0 + 1;
    const l1 = ((i + 1) % sections) * 2, r1 = l1 + 1;
    indices.set([l0, r0, l1, r0, r1, l1], i * 6);
  }
  // The last section wraps to v = 0; nudge its far edge by duplicating is avoided
  // because repeats is a whole number and the texture wraps.
  return { positions, indices, uvs };
}

/** Visible barriers on both sides: an inner face and a top face. */
export function buildBarriers(track: Track, height: number): TriMesh {
  const sections = Math.ceil(track.length / ROAD_SEGMENT_LENGTH);
  const positions = new Float32Array(sections * 2 * 3 * 3);
  const indices = new Uint32Array(sections * 2 * 12);
  const p = new Vector3(), r = new Vector3(), u = new Vector3();
  let pi = 0, ii = 0;
  for (let i = 0; i < sections; i++) {
    const s = (i / sections) * track.length;
    track.pointAt(s, p);
    track.rightAt(s, r);
    track.upAt(s, u);
    for (const side of [-1, 1]) {
      const inner = side * track.halfWidth;
      const outer = side * (track.halfWidth + BARRIER_THICKNESS);
      const put = (lat: number, h: number) => {
        positions[pi++] = p.x + r.x * lat + u.x * h;
        positions[pi++] = p.y + r.y * lat + u.y * h;
        positions[pi++] = p.z + r.z * lat + u.z * h;
      };
      put(inner, -0.2);
      put(inner, height);
      put(outer, height);
      const sideIndex = side < 0 ? 0 : 1;
      const a = (i * 2 + sideIndex) * 3;
      const b = (((i + 1) % sections) * 2 + sideIndex) * 3;
      // Wind so the inner face looks at the road and the top face looks up.
      const quads = side < 0
        ? [a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1]
        : [a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2];
      indices.set(quads, ii);
      ii += 12;
    }
  }
  return { positions, indices };
}
