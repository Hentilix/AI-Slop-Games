export const SIM_DT = 1 / 60;

// World coordinate system (X = left/right, Z = depth: far negative -> player positive)
// Slightly widened right lane so two side-by-side choice crates have crisp aiming separation
export const WORLD_MIN_X = -6.2;
export const WORLD_MAX_X = 7.0;
export const WORLD_CENTER_X = (WORLD_MIN_X + WORLD_MAX_X) * 0.5;

// Three lanes
export const LEFT_LANE_MIN_X = -6.2;
export const LEFT_LANE_MAX_X = -2.8;
export const LEFT_LANE_CENTER_X = -4.5;

export const CENTER_LANE_MIN_X = -2.8;
export const CENTER_LANE_MAX_X = 2.2;
export const CENTER_LANE_CENTER_X = -0.3;

export const RIGHT_LANE_MIN_X = 2.2;
export const RIGHT_LANE_MAX_X = 7.0;
export const RIGHT_LANE_CENTER_X = 4.6;
export const RIGHT_CRATE_SLOT_X = [3.4, 5.8] as const;

// Depth markers
export const SPAWN_Z = -38.0;
export const MAX_RIGHT_CRATES = 8;
export const RIGHT_CONVEYOR_SPEED = 1.45;
export const RIGHT_CRATE_SPAWN_Z = -30.0;
export const RIGHT_CRATE_INITIAL_FRONT_Z = -2.0;
export const RIGHT_CRATE_PITCH = 14.0;
export const RIGHT_CRATE_EXPIRE_Z = 7.4;
export const RIGHT_CRATE_SHOOTABLE_MIN_Z = -32.0;
export const LEFT_BLOCKER_Z = 5.4;
export const DEFENSE_LINE_Z = 8.0;
export const PLAYER_Z = 11.2;
export const DESPAWN_Z = 15.0;

// Player movement
export const PLAYER_MIN_X = -5.15;
export const PLAYER_MAX_X = 6.05;
export const PLAYER_FOLLOW_SPEED = 24.0;
export const PLAYER_KEY_SPEED = 11.5;

// Squad & Defense
export const INITIAL_SQUAD_COUNT = 1;
export const MAX_VISUAL_SQUAD_UNITS = 24;
export const MAX_FIRE_STREAMS = 8;
export const GOLD_MERGE_RATIO = 5;
export const INITIAL_DEFENSE_HP = 10;
export const BASE_PICKUP_HALF_WIDTH = 1.05;

// Entity limits (aligned with InstancedMesh capacities)
export const MAX_ENEMIES = 900;
export const MAX_BULLETS = 420;
export const MAX_REINFORCEMENT_TILES = 48;
export const MAX_MULTIPLIER_GATES = 4;

// Center-lane x2 / x3 multiplier gates (Multiplier Gates mode)
export const GATE_HALF_W = 1.05;
export const GATE_MIN_X = CENTER_LANE_MIN_X + GATE_HALF_W + 0.12;
export const GATE_MAX_X = CENTER_LANE_MAX_X - GATE_HALF_W - 0.12;

// Left lane reinforcement conveyor (tightly packed train)
export const REINFORCEMENT_TILE_DEPTH = 1.65;
export const REINFORCEMENT_TILE_PITCH = 1.82; // Tight ~0.17 seam between consecutive tiles
export const LEFT_TILE_BASE_SPEED = 6.2;

// Weapon Crate bounds (two side-by-side choice crates in Right Lane)
export const CRATE_HALF_W = 1.02;
export const CRATE_HALF_D = 1.12;

// Left lane blocker bounds
export const BLOCKER_HALF_W = 1.48;
export const BLOCKER_HALF_D = 0.65;
