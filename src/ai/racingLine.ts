import { Vector3 } from 'three';
import type { Track } from '../track/track';
import * as C from '../config';

function smoothLoop(values: Float32Array, halfWindow: number): Float32Array {
  const n = values.length;
  const out = new Float32Array(n);
  let sum = 0;
  for (let k = -halfWindow; k <= halfWindow; k++) sum += values[(k + n) % n];
  for (let i = 0; i < n; i++) {
    out[i] = sum / (2 * halfWindow + 1);
    sum += values[(i + halfWindow + 1) % n] - values[(i - halfWindow + n) % n];
  }
  return out;
}

/**
 * The line bots aim for, stored per metre as a sideways offset from the centre
 * line, plus the speed each part of it can be taken at.
 */
export class RacingLine {
  private readonly n: number;
  private readonly offset: Float32Array;
  /** Unsigned curvature of the line itself, 1/m. */
  private readonly lineCurvature: Float32Array;
  private readonly profiles = new Map<string, Float32Array>();

  constructor(private readonly track: Track) {
    const n = (this.n = Math.round(track.length));
    const kappa = new Float32Array(n);
    for (let i = 0; i < n; i++) kappa[i] = track.curvatureAt(i);

    // Inside at the apex, outside on the way in and out.
    const apex = smoothLoop(smoothLoop(kappa, 25), 25);
    const wide = smoothLoop(smoothLoop(kappa, 90), 60);
    const max = Math.min(C.BOT_LINE_MAX_OFFSET, track.halfWidth - 2);
    let raw: Float32Array = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = C.BOT_LINE_APEX_GAIN * apex[i] - C.BOT_LINE_ENTRY_GAIN * wide[i];
      raw[i] = Math.max(-max, Math.min(max, v));
    }
    raw = smoothLoop(smoothLoop(raw, 16), 14);
    this.offset = raw;

    // Curvature of the offset line, from its heading change in plan view.
    const px = new Float32Array(n), pz = new Float32Array(n);
    const p = new Vector3(), r = new Vector3();
    for (let i = 0; i < n; i++) {
      track.pointAt(i, p).addScaledVector(track.rightAt(i, r), raw[i]);
      px[i] = p.x; pz[i] = p.z;
    }
    const span = 4;
    const curv = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - span + n) % n, b = (i + span) % n;
      const ax = px[i] - px[a], az = pz[i] - pz[a], bx = px[b] - px[i], bz = pz[b] - pz[i];
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      const turn = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
      curv[i] = Math.abs(turn) / ((la + lb) / 2);
    }
    this.lineCurvature = smoothLoop(curv, 5);
  }

  private index(s: number): number {
    const i = Math.round(s) % this.n;
    return i < 0 ? i + this.n : i;
  }

  /** Metres right of centre, always at least 2 m inside the barriers. */
  offsetAt(s: number): number {
    const f = ((s % this.n) + this.n) % this.n;
    const i = Math.floor(f) % this.n, w = f - Math.floor(f);
    return this.offset[i] + (this.offset[(i + 1) % this.n] - this.offset[i]) * w;
  }

  /** Unsigned curvature of the line at s. */
  curvatureAt(s: number): number {
    return this.lineCurvature[this.index(s)];
  }

  /** Point on the line at s, shifted a further `extra` metres to the right. */
  pointAt(s: number, extra = 0, out = new Vector3()): Vector3 {
    const lateral = Math.max(-this.track.halfWidth + 1.4, Math.min(this.track.halfWidth - 1.4, this.offsetAt(s) + extra));
    return this.track.pointAt(s, out).addScaledVector(this.track.rightAt(s), lateral);
  }

  /**
   * Speed limit at s for a cornering budget (m/s²), never needing more than brakeDecel to reach.
   * Profiles are cached, so callers should pass budgets from a small set of values.
   */
  speedAt(s: number, lateralAccel: number, topSpeed: number, brakeDecel: number): number {
    const key = `${lateralAccel.toFixed(2)}|${topSpeed.toFixed(1)}|${brakeDecel.toFixed(2)}`;
    let profile = this.profiles.get(key);
    if (!profile) {
      if (this.profiles.size > 400) this.profiles.clear();
      profile = this.buildProfile(lateralAccel, topSpeed, brakeDecel);
      this.profiles.set(key, profile);
    }
    return profile[this.index(s)];
  }

  private buildProfile(lateralAccel: number, topSpeed: number, brakeDecel: number): Float32Array {
    const n = this.n;
    const v = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      v[i] = Math.min(topSpeed, Math.sqrt(lateralAccel / Math.max(1e-5, this.lineCurvature[i])));
    }
    // Backward passes (twice round the loop) so every slow point can be braked for.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const next = v[(i + 1) % n];
        v[i] = Math.min(v[i], Math.sqrt(next * next + 2 * brakeDecel));
      }
    }
    return v;
  }
}
