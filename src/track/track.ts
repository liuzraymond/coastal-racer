import { CatmullRomCurve3, Vector3 } from 'three';

export interface ControlPoint {
  x: number;
  y: number;
  z: number;
  /** Radians; positive lowers the right-hand edge of the road. */
  bank: number;
}

export interface Projection {
  /** Arc length along the centre line, 0..length. */
  s: number;
  /** Metres to the right of the centre line. */
  lateral: number;
}

const CURVATURE_SMOOTH = 4;
const PROJECT_WINDOW = 60;

/**
 * A closed centre line sampled about every metre, with a road frame
 * (tangent, right, up) and signed curvature at each sample.
 */
export class Track {
  readonly length: number;
  readonly halfWidth: number;
  private readonly n: number;
  private readonly ds: number;
  private readonly pos: Float64Array;
  private readonly tan: Float64Array;
  private readonly right: Float64Array;
  private readonly up: Float64Array;
  private readonly kappa: Float64Array;

  private constructor(points: Vector3[], banks: number[], length: number, halfWidth: number) {
    const n = points.length;
    this.n = n;
    this.length = length;
    this.ds = length / n;
    this.halfWidth = halfWidth;
    this.pos = new Float64Array(n * 3);
    this.tan = new Float64Array(n * 3);
    this.right = new Float64Array(n * 3);
    this.up = new Float64Array(n * 3);
    this.kappa = new Float64Array(n);

    const t = new Vector3(), r = new Vector3(), u = new Vector3();
    const worldUp = new Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      const p = points[i];
      this.pos.set([p.x, p.y, p.z], i * 3);
      t.subVectors(points[(i + 1) % n], points[(i - 1 + n) % n]).normalize();
      r.crossVectors(t, worldUp).normalize();
      u.crossVectors(r, t);
      const c = Math.cos(banks[i]), sn = Math.sin(banks[i]);
      const rx = r.x * c - u.x * sn, ry = r.y * c - u.y * sn, rz = r.z * c - u.z * sn;
      const ux = u.x * c + r.x * sn, uy = u.y * c + r.y * sn, uz = u.z * c + r.z * sn;
      this.tan.set([t.x, t.y, t.z], i * 3);
      this.right.set([rx, ry, rz], i * 3);
      this.up.set([ux, uy, uz], i * 3);
    }

    // Signed curvature from the change of heading in plan view; positive = right turn.
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = ((i - 1 + n) % n) * 3, b = ((i + 1) % n) * 3;
      const ax = this.tan[a], az = this.tan[a + 2], bx = this.tan[b], bz = this.tan[b + 2];
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      const cross = (ax * bz - az * bx) / (la * lb);
      const dot = (ax * bx + az * bz) / (la * lb);
      raw[i] = Math.atan2(cross, dot) / (2 * this.ds);
    }
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = -CURVATURE_SMOOTH; k <= CURVATURE_SMOOTH; k++) sum += raw[(i + k + n) % n];
      this.kappa[i] = sum / (2 * CURVATURE_SMOOTH + 1);
    }
  }

  static fromControlPoints(points: ControlPoint[], halfWidth: number): Track {
    const n = points.length;
    const curve = new CatmullRomCurve3(
      points.map((p) => new Vector3(p.x, p.y, p.z)), true, 'centripetal',
    );
    // Fine polyline, uniform in the curve parameter within each segment.
    const fine: Vector3[] = [];
    const fineBank: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[(i + 1) % n];
      const chord = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      const sub = Math.min(400, Math.max(4, Math.ceil(chord / 0.2)));
      for (let j = 0; j < sub; j++) {
        const f = j / sub;
        fine.push(curve.getPoint((i + f) / n));
        fineBank.push(a.bank + (b.bank - a.bank) * f);
      }
    }
    const m = fine.length;
    const cum = new Float64Array(m + 1);
    for (let i = 0; i < m; i++) cum[i + 1] = cum[i] + fine[i].distanceTo(fine[(i + 1) % m]);
    const length = cum[m];
    const count = Math.max(8, Math.round(length));
    const out: Vector3[] = [];
    const banks: number[] = [];
    let seg = 0;
    for (let k = 0; k < count; k++) {
      const s = (k / count) * length;
      while (seg < m - 1 && cum[seg + 1] < s) seg++;
      const span = cum[seg + 1] - cum[seg] || 1;
      const f = (s - cum[seg]) / span;
      out.push(new Vector3().lerpVectors(fine[seg], fine[(seg + 1) % m], f));
      banks.push(fineBank[seg] + (fineBank[(seg + 1) % m] - fineBank[seg]) * f);
    }
    return new Track(out, banks, length, halfWidth);
  }

  private wrap(s: number): number {
    const w = s % this.length;
    return w < 0 ? w + this.length : w;
  }

  private sample(table: Float64Array, s: number, out: Vector3, normalize: boolean): Vector3 {
    const f = this.wrap(s) / this.ds;
    const i = Math.floor(f) % this.n;
    const j = (i + 1) % this.n;
    const w = f - Math.floor(f);
    out.set(
      table[i * 3] + (table[j * 3] - table[i * 3]) * w,
      table[i * 3 + 1] + (table[j * 3 + 1] - table[i * 3 + 1]) * w,
      table[i * 3 + 2] + (table[j * 3 + 2] - table[i * 3 + 2]) * w,
    );
    return normalize ? out.normalize() : out;
  }

  /** s wraps modulo length. */
  pointAt(s: number, out = new Vector3()): Vector3 { return this.sample(this.pos, s, out, false); }
  tangentAt(s: number, out = new Vector3()): Vector3 { return this.sample(this.tan, s, out, true); }
  /** Includes bank. */
  rightAt(s: number, out = new Vector3()): Vector3 { return this.sample(this.right, s, out, true); }
  upAt(s: number, out = new Vector3()): Vector3 { return this.sample(this.up, s, out, true); }

  /** Signed, 1/m, positive = right turn. */
  curvatureAt(s: number): number {
    const f = this.wrap(s) / this.ds;
    const i = Math.floor(f) % this.n;
    const w = f - Math.floor(f);
    return this.kappa[i] + (this.kappa[(i + 1) % this.n] - this.kappa[i]) * w;
  }

  /** Nearest centre-line point; searches near hintS when given, else the whole lap. */
  project(pos: Vector3, hintS?: number): Projection {
    const n = this.n;
    let from = 0, count = n;
    if (hintS !== undefined) {
      const w = Math.ceil(PROJECT_WINDOW / this.ds);
      from = Math.round(this.wrap(hintS) / this.ds) - w;
      count = Math.min(n, 2 * w + 1);
    }
    let best = 0, bestD = Infinity;
    for (let k = 0; k < count; k++) {
      const i = (((from + k) % n) + n) % n;
      const dx = pos.x - this.pos[i * 3], dy = pos.y - this.pos[i * 3 + 1], dz = pos.z - this.pos[i * 3 + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    const b = best * 3;
    const dx = pos.x - this.pos[b], dy = pos.y - this.pos[b + 1], dz = pos.z - this.pos[b + 2];
    const along = dx * this.tan[b] + dy * this.tan[b + 1] + dz * this.tan[b + 2];
    const lateral = dx * this.right[b] + dy * this.right[b + 1] + dz * this.right[b + 2];
    return { s: this.wrap(best * this.ds + along), lateral };
  }

  /** Signed shortest distance along the track from a to b, in (-length/2, length/2]. */
  delta(a: number, b: number): number {
    let d = (b - a) % this.length;
    if (d > this.length / 2) d -= this.length;
    if (d <= -this.length / 2) d += this.length;
    return d;
  }
}
