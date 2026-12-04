import { describe, expect, test } from 'vitest';
import { fitTrackToBox } from '../src/ui/minimap';
import { realTrack } from './helpers';

describe('fitTrackToBox', () => {
  const track = realTrack();
  const size = 180, pad = 12;
  const map = fitTrackToBox(track, size, pad);

  test('every track point lands inside the padded box', () => {
    for (let s = 0; s < track.length; s += 5) {
      const p = track.pointAt(s);
      const [x, y] = map(p.x, p.z);
      expect(x).toBeGreaterThanOrEqual(pad - 1e-6);
      expect(x).toBeLessThanOrEqual(size - pad + 1e-6);
      expect(y).toBeGreaterThanOrEqual(pad - 1e-6);
      expect(y).toBeLessThanOrEqual(size - pad + 1e-6);
    }
  });

  test('the longer axis of the track touches the padding on both sides', () => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let s = 0; s < track.length; s += 1) {
      const p = track.pointAt(s);
      const [x, y] = map(p.x, p.z);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const longer = Math.max(maxX - minX, maxY - minY);
    expect(longer).toBeCloseTo(size - 2 * pad, 0);
  });

  test('scale is the same on both axes, north is up and east is right', () => {
    const [x0, y0] = map(0, 0);
    const [x1, y1] = map(100, 0);
    const [x2, y2] = map(0, 100);
    expect(x1 - x0).toBeGreaterThan(0);
    expect(y1 - y0).toBeCloseTo(0, 6);
    expect(y2 - y0).toBeCloseTo(x1 - x0, 6); // z is south, so +z goes down the map
    expect(x2 - x0).toBeCloseTo(0, 6);
  });
});
