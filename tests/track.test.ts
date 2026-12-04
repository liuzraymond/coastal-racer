import { describe, expect, test } from 'vitest';
import { Vector3 } from 'three';
import { Track, type ControlPoint } from '../src/track/track';
import { COASTAL_CIRCUIT, tunnelRange } from '../src/track/trackData';
import { TRACK_HALF_WIDTH } from '../src/config';

function circle(radius: number, n: number): ControlPoint[] {
  // Clockwise seen from above (x east, z south), so it is a right-hand turn throughout.
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return { x: Math.cos(a) * radius, y: 0, z: Math.sin(a) * radius, bank: 0 };
  });
}

describe('Track on a 100 m circle', () => {
  const track = Track.fromControlPoints(circle(100, 36), 7);

  test('length is within 1% of the circumference', () => {
    expect(Math.abs(track.length - 628.3) / 628.3).toBeLessThan(0.01);
  });

  test('curvature is within 5% of 1/100 everywhere, and positive for a right turn', () => {
    for (let s = 0; s < track.length; s += 7) {
      expect(track.curvatureAt(s)).toBeGreaterThan(0.0095);
      expect(track.curvatureAt(s)).toBeLessThan(0.0105);
    }
  });

  test('pointAt wraps', () => {
    expect(track.pointAt(40 + track.length).distanceTo(track.pointAt(40))).toBeLessThan(1e-6);
    expect(track.pointAt(-10).distanceTo(track.pointAt(track.length - 10))).toBeLessThan(1e-6);
  });

  test('project returns arc length and signed lateral offset', () => {
    const s = 200;
    const p = track.pointAt(s).addScaledVector(track.rightAt(s), 3);
    const proj = track.project(p);
    expect(Math.abs(track.delta(s, proj.s))).toBeLessThan(0.3);
    expect(proj.lateral).toBeCloseTo(3, 1);
    // Right of a clockwise circle is toward the centre.
    expect(new Vector3(p.x, 0, p.z).length()).toBeLessThan(100);
    const left = track.pointAt(s).addScaledVector(track.rightAt(s), -3);
    expect(track.project(left, s - 20).lateral).toBeCloseTo(-3, 1);
  });

  test('frames are orthonormal and up points up', () => {
    for (let s = 0; s < track.length; s += 50) {
      const t = track.tangentAt(s), r = track.rightAt(s), u = track.upAt(s);
      expect(t.length()).toBeCloseTo(1, 5);
      expect(Math.abs(t.dot(r))).toBeLessThan(1e-5);
      expect(Math.abs(t.dot(u))).toBeLessThan(1e-5);
      expect(u.y).toBeGreaterThan(0.9);
    }
  });

  test('delta is the signed shortest way round', () => {
    expect(track.delta(track.length - 5, 5)).toBeCloseTo(10, 6);
    expect(track.delta(5, track.length - 5)).toBeCloseTo(-10, 6);
    expect(track.delta(10, 30)).toBeCloseTo(20, 6);
  });
});

describe('the coastal circuit', () => {
  const track = Track.fromControlPoints(COASTAL_CIRCUIT, TRACK_HALF_WIDTH);
  const radiusAt = (s: number) => 1 / Math.max(1e-9, Math.abs(track.curvatureAt(s)));

  test('lap length is 2300 to 2700 m', () => {
    expect(track.length).toBeGreaterThan(2300);
    expect(track.length).toBeLessThan(2700);
  });

  test('the start straight around s = 0 is at least 350 m', () => {
    let ahead = 0, behind = 0;
    while (ahead < track.length && radiusAt(ahead) > 500) ahead++;
    while (behind < track.length && radiusAt(-behind) > 500) behind++;
    expect(ahead + behind).toBeGreaterThanOrEqual(350);
    expect(behind).toBeGreaterThanOrEqual(60); // room for the grid behind the line
  });

  test('exactly one hairpin of radius 18 to 25 m; nothing else tighter than 40 m', () => {
    const tight: number[] = [];
    for (let s = 0; s < track.length; s++) if (radiusAt(s) < 40) tight.push(s);
    expect(tight.length).toBeGreaterThan(20);
    const span = tight[tight.length - 1] - tight[0];
    expect(span).toBeLessThan(140); // one contiguous region
    const minRadius = Math.min(...tight.map(radiusAt));
    expect(minRadius).toBeGreaterThanOrEqual(18);
    expect(minRadius).toBeLessThanOrEqual(25);
  });

  test('height range is at least 20 m and the road is never steeper than 12%', () => {
    let lo = Infinity, hi = -Infinity;
    for (let s = 0; s < track.length; s++) {
      const y = track.pointAt(s).y;
      lo = Math.min(lo, y); hi = Math.max(hi, y);
      expect(Math.abs(track.tangentAt(s).y)).toBeLessThan(0.12);
    }
    expect(hi - lo).toBeGreaterThanOrEqual(20);
    expect(lo).toBeGreaterThan(2); // stays above the sea
  });

  test('there is a crest sharp enough to unload the car', () => {
    let sharpest = 0;
    for (let s = 0; s < track.length; s++) {
      const bend = (track.tangentAt(s).y - track.tangentAt(s + 1).y); // >0 means convex
      sharpest = Math.max(sharpest, bend);
    }
    expect(sharpest).toBeGreaterThan(0.006);
  });

  test('the centre line never comes within 30 m of itself', () => {
    const pts: Vector3[] = [];
    for (let s = 0; s < track.length; s += 5) pts.push(track.pointAt(s));
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        if (Math.abs(track.delta(i * 5, j * 5)) < 80) continue;
        expect(pts[i].distanceTo(pts[j])).toBeGreaterThan(30);
      }
    }
  });

  test('the tunnel is a 120 m stretch away from the start line', () => {
    const [a, b] = tunnelRange(track);
    expect(b - a).toBeCloseTo(120, 0);
    expect(a).toBeGreaterThan(400);
    expect(b).toBeLessThan(track.length - 200);
  });
});
