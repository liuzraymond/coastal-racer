import { beforeAll, describe, expect, test } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { Track } from '../src/track/track';
import { COASTAL_CIRCUIT } from '../src/track/trackData';
import { buildBarriers, buildRoad } from '../src/track/trackMesh';
import { createWorld, initPhysics, type PhysicsWorld } from '../src/physics/world';
import { BARRIER_HEIGHT, TRACK_HALF_WIDTH } from '../src/config';

const track = Track.fromControlPoints(COASTAL_CIRCUIT, TRACK_HALF_WIDTH);

describe('road and barrier geometry', () => {
  test('road has two vertices per 2 m cross-section (first one repeated to close the loop) and valid indices', () => {
    const road = buildRoad(track);
    const sections = Math.ceil(track.length / 2);
    expect(road.positions.length / 3).toBe(2 * (sections + 1));
    expect(road.indices.length).toBe(sections * 6);
    for (const i of road.indices) expect(i).toBeLessThan(road.positions.length / 3);
    expect(road.uvs!.length / 2).toBe(road.positions.length / 3);
  });

  test('road triangles face up', () => {
    const { positions: p, indices: ix } = buildRoad(track);
    for (let t = 0; t < ix.length; t += 3) {
      const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3];
      const ux = p[b] - p[a], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vz = p[c + 2] - p[a + 2];
      expect(uz * vx - ux * vz).toBeGreaterThan(0); // y of the face normal
    }
  });

  test('barriers have valid indices and the requested height', () => {
    const wall = buildBarriers(track, BARRIER_HEIGHT);
    for (const i of wall.indices) expect(i).toBeLessThan(wall.positions.length / 3);
    const base = track.pointAt(0).y;
    let top = -Infinity;
    for (let i = 0; i < 12; i++) top = Math.max(top, wall.positions[i * 3 + 1]);
    expect(top - base).toBeCloseTo(BARRIER_HEIGHT, 0);
  });
});

describe('track colliders', () => {
  let pw: PhysicsWorld;
  beforeAll(async () => {
    await initPhysics();
    pw = createWorld(track);
    pw.world.step();
  });

  test('a ray straight down hits the road everywhere on the centre line', () => {
    for (let k = 0; k < 50; k++) {
      const s = (k / 50) * track.length;
      const p = track.pointAt(s);
      const hit = pw.world.castRay(new RAPIER.Ray({ x: p.x, y: p.y + 5, z: p.z }, { x: 0, y: -1, z: 0 }), 20, true);
      expect(hit, `no road at s=${s}`).not.toBeNull();
      expect(hit!.timeOfImpact).toBeGreaterThan(4.8);
      expect(hit!.timeOfImpact).toBeLessThan(5.2);
      expect(hit!.collider.parent()!.handle).toBe(pw.roadBody.handle);
    }
  });

  test('a ray sideways hits a barrier at the half width, on both sides', () => {
    for (let k = 0; k < 50; k++) {
      const s = (k / 50) * track.length;
      const p = track.pointAt(s).addScaledVector(track.upAt(s), 0.6);
      for (const side of [1, -1]) {
        const d = track.rightAt(s).multiplyScalar(side); // in the road plane, so banking is followed
        const hit = pw.world.castRay(new RAPIER.Ray(p, d), 30, true);
        expect(hit, `no barrier at s=${s} side=${side}`).not.toBeNull();
        expect(hit!.timeOfImpact).toBeGreaterThan(TRACK_HALF_WIDTH - 0.3);
        expect(hit!.timeOfImpact).toBeLessThan(TRACK_HALF_WIDTH + 0.3);
        expect(hit!.collider.parent()!.handle).toBe(pw.barrierBody.handle);
      }
    }
  });

  test('gravity is twice Earth and the timestep is 1/60', () => {
    expect(pw.world.gravity.y).toBeCloseTo(-19.62, 2);
    expect(pw.world.timestep).toBeCloseTo(1 / 60, 6);
  });
});
