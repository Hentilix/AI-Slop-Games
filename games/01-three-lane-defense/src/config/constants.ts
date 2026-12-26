export const SIM_DT = 1 / 60;

// World coordinate system (X = left/right, Z = depth: far negative -> player positive)
export const WORLD_MIN_X = -6.0;
export const WORLD_MAX_X = 6.0;

// Three lanes
export const LEFT_LANE_MIN_X = -6.0;
export const LEFT_LANE_MAX_X = -2.5;
export const LEFT_LANE_CENTER_X = -4.25;

export const CENTER_LANE_MIN_X = -2.5;
export const CENTER_LANE_MAX_X = 2.5;
export const CENTER_LANE_CENTER_X = 0.0;

export const RIGHT_LANE_MIN_X = 2.5;
export const RIGHT_LANE_MAX_X = 6.0;
export const RIGHT_LANE_CENTER_X = 4.25;

// Depth markers
export const SPAWN_Z = -38.0;
export const CRATE_Z = 4.5;
export const LEFT_BLOCKER_Z = 5.4;
export const DEFENSE_LINE_Z = 8.0;
export const PLAYER_Z = 11.2;
export const DESPAWN_Z = 15.0;

// Player movement
export const PLAYER_MIN_X = -5.05;
export const PLAYER_MAX_X = 5.05;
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
export const MAX_BULLETS = 320;
export const MAX_REINFORCEMENT_TILES = 48;

// Left lane reinforcement conveyor (tightly packed train)
export const REINFORCEMENT_TILE_DEPTH = 1.65;
export const REINFORCEMENT_TILE_PITCH = 1.82; // Tight ~0.17 seam between consecutive tiles
export const LEFT_TILE_BASE_SPEED = 5.4;

// Weapon Crate bounds
export const CRATE_HALF_W = 1.45;
export const CRATE_HALF_D = 1.35;

// Left lane blocker bounds
export const BLOCKER_HALF_W = 1.55;
export const BLOCKER_HALF_D = 0.65;
