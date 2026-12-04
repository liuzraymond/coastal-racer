import { Vector3 } from 'three';
import type { ControlPoint, Track } from './track';

/**
 * The circuit is authored as a polygon with a corner radius at each vertex.
 * That gives straights joined by arcs of known radius, which is then
 * resampled, smoothed and given height and banking.
 * Plan view: x is east, z is south. The lap runs clockwise (mostly right turns).
 */
interface Corner { x: number; z: number; y: number; r: number }

const SCALE = 0.82;
const HAIRPIN_RADIUS = 24;
const sc = (x: number, z: number, y: number, r: number): Corner => ({ x: x * SCALE, z: z * SCALE, y, r });

const HAIRPIN_IN = sc(40, 760, 15, HAIRPIN_RADIUS);
const HAIRPIN_OUT: Corner = { ...HAIRPIN_IN, x: HAIRPIN_IN.x - 2 * HAIRPIN_RADIUS };
const AFTER_HAIRPIN: Corner = { x: HAIRPIN_OUT.x, z: 560 * SCALE, y: 12, r: 60 };
const TUNNEL_EXIT = sc(-260, 420, 6, 100);

const CORNERS: Corner[] = [
  sc(-350, 0, 10, 80),     // onto the main straight
  sc(420, 0, 10, 110),     // turn 1
  sc(500, 280, 20, 150),   // long climbing sweep
  sc(360, 520, 30, 90),
  sc(140, 440, 33, 70),    // left-hander at the top of the hill
  sc(40, 600, 23, 60),
  HAIRPIN_IN,
  HAIRPIN_OUT,
  AFTER_HAIRPIN,           // left, into the tunnel
  TUNNEL_EXIT,
  sc(-460, 520, 5, 80),
  sc(-560, 300, 7, 100),
];

const START = { x: -150 * SCALE, z: 0 };
// A hump on the main straight: cars at full speed leave the ground over it.
const CREST = { x: 100 * SCALE, z: 0, height: 2.2, sigma: 16 };
const TUNNEL_MID = { x: (AFTER_HAIRPIN.x + TUNNEL_EXIT.x) / 2, z: (AFTER_HAIRPIN.z + TUNNEL_EXIT.z) / 2 };
const TUNNEL_LENGTH = 120;

const SPACING = 4;
const SMOOTH_HALF_WINDOW = 3;
const SMOOTH_PASSES = 2;
const MAX_BANK = 0.1;
const BANK_PER_CURVATURE = 6;

interface RawPoint { x: number; z: number; bank: number; cornerMid: number | null }

function buildOutline(): RawPoint[] {
  const pts: RawPoint[] = [];
  const n = CORNERS.length;
  const arcs = CORNERS.map((v, i) => {
    const p = CORNERS[(i - 1 + n) % n], q = CORNERS[(i + 1) % n];
    const inLen = Math.hypot(v.x - p.x, v.z - p.z), outLen = Math.hypot(q.x - v.x, q.z - v.z);
    const ix = (v.x - p.x) / inLen, iz = (v.z - p.z) / inLen;
    const ox = (q.x - v.x) / outLen, oz = (q.z - v.z) / outLen;
    const cross = ix * oz - iz * ox; // > 0 is a right turn with x east, z south
    const theta = Math.atan2(Math.abs(cross), ix * ox + iz * oz);
    const sign = Math.sign(cross) || 1;
    const t = v.r * Math.tan(theta / 2);
    const sx = v.x - ix * t, sz = v.z - iz * t;
    // Normal pointing toward the inside of the turn.
    const nx = -iz * sign, nz = ix * sign;
    return { v, theta, sign, sx, sz, ex: v.x + ox * t, ez: v.z + oz * t, cx: sx + nx * v.r, cz: sz + nz * v.r };
  });
  arcs.forEach((a, i) => {
    const steps = Math.max(4, Math.ceil((a.v.r * a.theta) / 2));
    const a0 = Math.atan2(a.sz - a.cz, a.sx - a.cx);
    const bank = a.sign * Math.min(MAX_BANK, BANK_PER_CURVATURE / a.v.r);
    for (let k = 0; k <= steps; k++) {
      const ang = a0 + a.sign * a.theta * (k / steps);
      pts.push({
        x: a.cx + Math.cos(ang) * a.v.r, z: a.cz + Math.sin(ang) * a.v.r, bank,
        cornerMid: k === Math.floor(steps / 2) ? i : null,
      });
    }
    const next = arcs[(i + 1) % n];
    const len = Math.hypot(next.sx - a.ex, next.sz - a.ez);
    const count = Math.floor(len / 2);
    for (let k = 1; k < count; k++) {
      const f = k / count;
      pts.push({ x: a.ex + (next.sx - a.ex) * f, z: a.ez + (next.sz - a.ez) * f, bank: 0, cornerMid: null });
    }
  });
  return pts;
}

function smoothstep(f: number): number { return f * f * (3 - 2 * f); }

function buildCircuit(): ControlPoint[] {
  const outline = buildOutline();
  const m = outline.length;
  const cum: number[] = [0];
  for (let i = 0; i < m; i++) {
    const a = outline[i], b = outline[(i + 1) % m];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const total = cum[m];

  // Resample to even spacing, carrying the distance of each corner's midpoint.
  const count = Math.round(total / SPACING);
  let xs: number[] = [], zs: number[] = [], banks: number[] = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const d = (k / count) * total;
    while (seg < m - 1 && cum[seg + 1] < d) seg++;
    const f = (d - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
    const a = outline[seg], b = outline[(seg + 1) % m];
    xs.push(a.x + (b.x - a.x) * f);
    zs.push(a.z + (b.z - a.z) * f);
    banks.push(a.bank + (b.bank - a.bank) * f);
  }
  const smooth = (v: number[]) => v.map((_, i) => {
    let sum = 0;
    for (let k = -SMOOTH_HALF_WINDOW; k <= SMOOTH_HALF_WINDOW; k++) sum += v[(i + k + count) % count];
    return sum / (2 * SMOOTH_HALF_WINDOW + 1);
  });
  for (let p = 0; p < SMOOTH_PASSES; p++) { xs = smooth(xs); zs = smooth(zs); banks = smooth(banks); }

  // Heights: ease between corner midpoints, then add the crest.
  const mids = outline
    .map((p, i) => (p.cornerMid === null ? null : { d: cum[i], y: CORNERS[p.cornerMid].y }))
    .filter((v): v is { d: number; y: number } => v !== null)
    .sort((a, b) => a.d - b.d);
  const heightAt = (d: number): number => {
    for (let i = 0; i < mids.length; i++) {
      const a = mids[i], b = mids[(i + 1) % mids.length];
      const bd = i === mids.length - 1 ? b.d + total : b.d;
      const dd = d < a.d && i === mids.length - 1 ? d + total : d;
      if (dd >= a.d && dd <= bd) return a.y + (b.y - a.y) * smoothstep((dd - a.d) / (bd - a.d));
    }
    return mids[0].y;
  };
  const nearest = (x: number, z: number): number => {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < count; i++) {
      const d = (xs[i] - x) ** 2 + (zs[i] - z) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };
  const crestIndex = nearest(CREST.x, CREST.z);
  const startIndex = nearest(START.x, START.z);

  const points: ControlPoint[] = [];
  for (let k = 0; k < count; k++) {
    const i = (startIndex + k) % count;
    let off = Math.abs(i - crestIndex);
    off = Math.min(off, count - off) * (total / count);
    const bump = CREST.height * Math.exp(-(off * off) / (2 * CREST.sigma * CREST.sigma));
    points.push({ x: xs[i], y: heightAt((i / count) * total) + bump, z: zs[i], bank: banks[i] });
  }
  return points;
}

export const COASTAL_CIRCUIT: ControlPoint[] = buildCircuit();

/** Start and end (metres along the lap) of the tunnel. */
export function tunnelRange(track: Track): [number, number] {
  const mid = track.project(new Vector3(TUNNEL_MID.x, track.pointAt(0).y, TUNNEL_MID.z));
  // Height is unknown here, so project in plan view by taking the nearest sample's height.
  const refined = track.project(new Vector3(TUNNEL_MID.x, track.pointAt(mid.s).y, TUNNEL_MID.z)).s;
  return [refined - TUNNEL_LENGTH / 2, refined + TUNNEL_LENGTH / 2];
}
