// Every tuning number in the game lives here.
// Units: metres, seconds, radians, kilograms.

export const PHYSICS_STEP = 1 / 60;
export const MAX_STEPS_PER_FRAME = 5;

// Track
export const TRACK_HALF_WIDTH = 9;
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

// Car body
export const CAR_MASS = 1200;
/** Half extents of the chassis collider: width, height, length. */
export const CAR_HALF_EXTENTS = { x: 0.95, y: 0.4, z: 2.2 };
/** The chassis collider has rounded edges so it slides along barriers instead of catching. */
export const CAR_CORNER_RADIUS = 0.15;
/** Metres ahead that contacts are predicted for fast-moving cars. */
export const CAR_CCD_PREDICTION = 4;
/** Centre of mass sits this far below the chassis centre. */
export const CAR_COM_DROP = 0.35;
/** Roll and pitch inertia are multiplied by this to calm the body. */
export const CAR_INERTIA_SCALE = 1.6;
export const CAR_CHASSIS_FRICTION = 0.25;
export const CAR_CHASSIS_RESTITUTION = 0.15;
export const CAR_SPAWN_HEIGHT = 0.75;

// Wheels and suspension
export const WHEEL_RADIUS = 0.34;
export const WHEEL_HALF_TRACK = 0.85;
export const WHEEL_AXLE_Z = 1.4;
export const WHEEL_MOUNT_Y = -0.1;
export const SUSPENSION_REST = 0.3;
export const SUSPENSION_TRAVEL = 0.25;
export const SUSPENSION_STIFFNESS = 45;
export const SUSPENSION_COMPRESSION = 4.2;
export const SUSPENSION_RELAXATION = 5.2;
export const SUSPENSION_MAX_FORCE = 80000;
/** Side grip budget as a multiple of wheel load. */
export const WHEEL_FRICTION_SLIP = 2.2;
export const WHEEL_SIDE_STIFFNESS = 1.0;

// Drive
export const CAR_TOP_SPEED = 69.4; // 250 km/h
/** Acceleration at standstill, m/s². Falls linearly with speed. */
export const CAR_ACCEL = 11;
/** Fraction of acceleration lost by the time the car reaches top speed. */
export const CAR_ACCEL_FALLOFF = 0.75;
export const CAR_BRAKE_DECEL = 22;
export const CAR_COAST_DECEL = 1.5;
export const CAR_REVERSE_SPEED = 9;
export const CAR_REVERSE_ACCEL = 6;
/** Above its current top speed (after a boost ends) the car slows at this rate. */
export const CAR_OVERSPEED_DECEL = 6;

// Steering
export const CAR_WHEELBASE = 2.8;
export const STEER_MAX = 0.55;
/** Steering is limited so cornering never asks for more than this, m/s². */
export const STEER_LATERAL_ACCEL = 20;
export const STEER_RATE = 2.2; // rad/s toward the target angle
export const STEER_RETURN_RATE = 4.0;

// Drift
export const DRIFT_MIN_SPEED = 12;
export const DRIFT_MIN_SLIP = 0.15;
/** Tyre grip budget while drifting; small, because the slide is steered directly. */
export const DRIFT_TYRE_FRICTION_SLIP = 0.2;
export const DRIFT_ENGAGE_TIME = 0.12;
export const DRIFT_RECOVER_TIME = 0.3;
/** Slip angle held at full lock. */
export const DRIFT_TARGET_SLIP = 0.5;
/** Share of the target slip held at the lightest steering input. */
export const DRIFT_MIN_SLIP_FRACTION = 0.6;
/** How hard the nose is pulled toward the target slip angle, 1/s. */
export const DRIFT_SLIP_GAIN = 4;
export const DRIFT_YAW_RESPONSE = 12; // 1/s
export const DRIFT_MAX_YAW_RATE = 2.6; // rad/s
/** Sideways acceleration of the car's path at full lock in a drift, m/s². */
export const DRIFT_LATERAL_ACCEL = 17;
/** Speed scrubbed off by a full-lock drift, m/s². */
export const DRIFT_DRAG = 2.5;

// Assists
export const DOWNFORCE = 3.0; // N per (m/s)²
export const ROLL_DAMPING = 6; // 1/s, applied to roll rate while wheels touch
export const AIR_ANGULAR_DAMPING = 2.5;
export const AIR_RIGHTING = 14; // angular accel per radian of tilt while airborne
export const UPSIDE_DOWN_UP_Y = 0.25;

// Camera
export const CAMERA_DISTANCE = 6.5;
export const CAMERA_HEIGHT = 2.4;
export const CAMERA_LOOK_AHEAD = 5;
export const CAMERA_FOV = 62;
export const CAMERA_FOV_SPEED = 13; // extra degrees at top speed
export const CAMERA_FOV_BOOST = 10; // extra degrees at the strongest boost
export const CAMERA_STIFFNESS = 7; // 1/s; higher follows more tightly
export const CAMERA_SHAKE_DECAY = 6;

// Colors (natural palette)
export const COLORS = {
  sky: 0x9fc4dc,
  horizon: 0xd6e4ea,
  sea: 0x2f6f8f,
  asphalt: '#3b3e43',
  roadLine: '#e8e6dc',
  barrier: 0xb9b7ae,
  sand: 0xcdbb8c,
  grass: 0x6f8f4e,
  rock: 0x8a8378,
  cliff: 0x9b8f7c,
  palmTrunk: 0x7a6248,
  palmLeaf: 0x4f7a3a,
  cars: [0xc8452c, 0x2b5f9e, 0xe0b53a, 0x3f8f5a, 0xd9d6cf, 0x2a2c30],
};

// Nitro (bar runs 0..1)
export const NITRO_MIN_TO_START = 0.05;
export const NITRO_BURN_DRAIN = 0.25; // per second: a full bar lasts 4 s
export const NITRO_BURN_BOOST = { accelMul: 1.5, topSpeedMul: 1.2 };
export const NITRO_PERFECT_BOOST = { accelMul: 1.9, topSpeedMul: 1.3 };
export const NITRO_PERFECT_SWEEP = 0.8; // seconds the marker takes to cross the bar
export const NITRO_PERFECT_ZONE: [number, number] = [0.55, 0.75];
export const NITRO_SHOCKWAVE_MIN = 0.999;
export const NITRO_SHOCKWAVE_TIME = 2.0;
export const NITRO_SHOCKWAVE_BOOST = { accelMul: 2.5, topSpeedMul: 1.45 };
export const NITRO_TRICKLE = 0.01; // per second while idle
export const NITRO_DRIFT_GAIN = 0.2; // per second at full angle and speed
export const NITRO_DRIFT_FULL_SLIP = 0.6;
export const NITRO_DRIFT_FULL_SPEED = 41.7; // 150 km/h
export const NITRO_AIR_GAIN = 0.15; // per second
export const NITRO_NEAR_MISS_GAIN = 0.08;
export const NITRO_TAKEDOWN_GAIN = 0.5;

// Race
export const RACE_LAPS = 3;
export const RACE_COUNTDOWN = 3;
export const RACE_CHECKPOINTS = 8;
export const WRONG_WAY_TIME = 1;
/** A jump in track position larger than this in one step is a teleport, not driving. */
export const TELEPORT_DISTANCE = 40;

// Grid
export const CAR_COUNT = 6;
export const GRID_FIRST_ROW = 12; // metres behind the line
export const GRID_ROW_SPACING = 9;
export const GRID_LATERAL = 2.5;

// Bots
export const BOT_LATERAL_ACCEL = 17; // m/s² cornering budget at cornerGrip 1
export const BOT_BRAKE_DECEL = 15;
export const BOT_LINE_MAX_OFFSET = 5;
export const BOT_LINE_APEX_GAIN = 420; // metres of offset per unit curvature
export const BOT_LINE_ENTRY_GAIN = 300;
export const BOT_LOOKAHEAD_BASE = 8;
export const BOT_LOOKAHEAD_PER_SPEED = 0.35;
export const BOT_DRIFT_CURVATURE = 0.009; // drift in corners tighter than about 110 m (track curvature)
export const BOT_DRIFT_MIN_SPEED = 16;
export const BOT_NITRO_LOOK = 150; // metres of clear road needed to boost
export const BOT_NITRO_MIN_LEVEL = 0.3;
export const BOT_MISTAKE_DELAY = 0.4; // seconds of late braking
export const BOT_CORNERS_PER_LAP = 9;

// Catch-up
export const CATCHUP_FULL_GAP = 300; // metres at which the effect is strongest
export const CATCHUP_DEAD_ZONE = 40;
export const CATCHUP_SLOWDOWN = 0.05;
export const CATCHUP_BRAKE_MARGIN = 0.1;
export const CATCHUP_NITRO_FILL = 0.5;
export const CATCHUP_ENGINE = 0.05;

// Overtaking and avoidance
export const AVOID_CAR_WIDTH = 2.6; // lateral gap below which two cars would touch
export const AVOID_PASS_GAP = 3.2; // lateral distance kept from a car being passed
export const AVOID_MIN_ROOM = 2.4; // road needed beside a car to try that side
export const AVOID_RANGE_BASE = 8;
export const AVOID_RANGE_PER_CLOSING = 1.7; // seconds of closing speed to look ahead
export const AVOID_RANGE_MAX = 75;
export const AVOID_MIN_CLOSING = 1.5; // m/s faster than the car ahead before passing
export const AVOID_HOLD = 0.7; // seconds to keep the offset after the car is clear
export const AVOID_SHIFT_RATE = 5; // m/s of sideways line change
export const AVOID_EDGE_MARGIN = 1.6; // metres kept from the barrier
export const RAM_AGGRESSION = 0.7;
export const RAM_TIME = 0.5;

// Impacts, wrecks and respawn
/** Sudden change of horizontal velocity (m/s in one step) that counts as an impact. */
export const IMPACT_MIN_DV = 2.5;
export const WRECK_DV_CAR = 12;
export const WRECK_DV_WALL = 40;
/** A barrier hit only wrecks when the car was driving almost straight into it. */
export const WRECK_WALL_HEAD_ON = 0.9;
export const WRECK_UPSIDE_DOWN_TIME = 1.5;
export const WRECK_STUCK_TIME = 3;
export const WRECK_STUCK_DISTANCE = 5;
export const WRECK_TUMBLE_TIME = 2.0;
/** Spin given to a fresh wreck, rad/s, and its upward pop, m/s. */
export const WRECK_TUMBLE_SPIN = 5;
export const WRECK_TUMBLE_POP = 3;
export const RESPAWN_SPEED = 16.7; // 60 km/h
export const RESPAWN_BACK = 10;
export const RESPAWN_CLEARANCE = 8;
export const RESPAWN_GHOST_TIME = 1.5;
export const GHOST_CLEAR_DISTANCE = 4.5;
/** Extra shove given to a car hit by a drifting or shockwaving car. */
export const TAKEDOWN_DRIFT_MUL = 1.8;
export const TAKEDOWN_SHOCKWAVE_MUL = 2.5;
export const TAKEDOWN_CREDIT_TIME = 1;
export const NEAR_MISS_GAP = 1.5; // metres between car sides
export const NEAR_MISS_CLOSING = 5.6; // m/s
export const NEAR_MISS_COOLDOWN = 3;

// Barrier scraping
export const SCRAPE_MARGIN = 0.12; // how close to the wall counts as touching it
export const SCRAPE_DECEL = 3; // m/s² lost while rubbing along a barrier
export const SCRAPE_MIN_SPEED = 12;

// Impact pairing
/** Centre distance within which another car can be the other party to an impact. */
export const IMPACT_PAIR_DISTANCE = 5.6;
/** The other car must itself have been knocked at least this much (m/s) in the same step. */
export const IMPACT_PAIR_MIN_DV = 1;
export const NEAR_MISS_ALONG = 3; // metres along the track within which a pass counts
export const NEAR_MISS_AFTER_HIT = 0.5; // seconds after contact during which no near miss is given
export const RESULTS_DELAY = 2.2; // seconds between the flag and the results screen
export const FINISH_BRAKE = 0.6; // brake applied to the player's car after the flag
export const RAM_COOLDOWN = 4; // seconds before the same bot may ram again

// Forgiving barriers
/** Share of its speed a car keeps after glancing off a barrier, redirected along the road. */
export const WALL_SPEED_KEPT = 0.88;
/** Above this head-on factor a barrier hit is a real crash and gets no help. */
export const WALL_ASSIST_MAX_HEAD_ON = 0.75;
/** How quickly a car touching a barrier is turned to face along the road, 1/s. */
export const WALL_STRAIGHTEN_RATE = 5;
/** Seconds after bouncing off a barrier during which the car is helped to straighten. */
export const WALL_ASSIST_TIME = 0.7;
/** Sideways speed (m/s) given to a car bouncing off a barrier, back toward the road. */
export const WALL_PUSH_OFF = 1.5;
