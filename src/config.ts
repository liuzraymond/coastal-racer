// Every tuning number in the game lives here.
// Units: metres, seconds, radians, kilograms.

export const PHYSICS_STEP = 1 / 60;
export const MAX_STEPS_PER_FRAME = 5;

// Track
export const TRACK_HALF_WIDTH = 7;
export const BARRIER_HEIGHT = 1.2;
export const ROAD_SEGMENT_LENGTH = 2;
/** Road surface extends this far past the barrier face so wheels never find an edge. */
export const ROAD_MARGIN = 1.5;
export const BARRIER_THICKNESS = 0.4;
/** Collision walls are much taller than the visible barrier so airborne cars stay in. */
export const BARRIER_COLLIDER_HEIGHT = 10;
export const BARRIER_COLLIDER_SECTION = 3;
export const BARRIER_FRICTION = 0.05;
export const BARRIER_RESTITUTION = 0.1;

// Physics
export const GRAVITY = -9.81 * 2;
