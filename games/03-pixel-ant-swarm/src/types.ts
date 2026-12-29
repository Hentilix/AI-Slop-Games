export type ColorId =
  | 'black'
  | 'purple'
  | 'magenta'
  | 'pink'
  | 'amber'
  | 'teal'
  | 'coral'
  | 'cream';

export interface ColorStyle {
  id: ColorId;
  label: string;
  fill: string;
  light: string;
  dark: string;
  text: string;
}

export const COLOR_PALETTE: Record<ColorId, ColorStyle> = {
  black: {
    id: 'black',
    label: '炭黑',
    fill: '#3a3942',
    light: '#5a5866',
    dark: '#232229',
    text: '#ffffff',
  },
  purple: {
    id: 'purple',
    label: '深紫',
    fill: '#9b2cf5',
    light: '#b965ff',
    dark: '#6c14b8',
    text: '#ffffff',
  },
  magenta: {
    id: 'magenta',
    label: '洋红',
    fill: '#ef2ea7',
    light: '#ff66c4',
    dark: '#b31278',
    text: '#ffffff',
  },
  pink: {
    id: 'pink',
    label: '柔粉',
    fill: '#f7a8f2',
    light: '#ffd0fc',
    dark: '#d474cf',
    text: '#5c2359',
  },
  amber: {
    id: 'amber',
    label: '琥珀',
    fill: '#f59e0b',
    light: '#fbbf24',
    dark: '#b45309',
    text: '#ffffff',
  },
  teal: {
    id: 'teal',
    label: '翠青',
    fill: '#14b8a6',
    light: '#5eead4',
    dark: '#0f766e',
    text: '#ffffff',
  },
  coral: {
    id: 'coral',
    label: '珊瑚',
    fill: '#f43f5e',
    light: '#fb7185',
    dark: '#be123c',
    text: '#ffffff',
  },
  cream: {
    id: 'cream',
    label: '奶白',
    fill: '#fef3c7',
    light: '#fffbeb',
    dark: '#d9c282',
    text: '#6b4f1d',
  },
};

export type PixelState = 'empty' | 'present' | 'claimed' | 'removed';

export interface PixelCell {
  row: number;
  col: number;
  color: ColorId | null;
  state: PixelState;
  exposed: boolean;
  popFlash: number;
}

export interface AntJar {
  id: string;
  color: ColorId;
  count: number;
  maxCount: number;
  linkId: string | null;
}

export interface StagingSlot {
  jar: AntJar | null;
  deployCooldown: number;
  shakeTimer: number;
  stalled: boolean;
  flashTimer: number;
}

export type AntPhase = 'entering' | 'patrolling' | 'turning_in' | 'carrying';
export type TrackSide = 'bottom' | 'right' | 'top' | 'left';

export interface AntWaypoint {
  x: number;
  y: number;
  phase: AntPhase;
}

export interface PatrolTrackBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  perimeter: number;
}

export interface SlotClearFx {
  x: number;
  y: number;
  w: number;
  h: number;
  color: ColorId;
  life: number;
  maxLife: number;
}

export interface AntAgent {
  id: number;
  color: ColorId;
  rainbow: boolean;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  targetRow: number;
  targetCol: number;
  phase: AntPhase;
  waypoints: AntWaypoint[];
  waypointIndex: number;
  speed: number;
  spawnAge: number;
  angle: number;
  legPhase: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface PowerupCharges {
  expandSlot: number;
  shuffle: number;
  rainbow: number;
}

export type GameStatus = 'playing' | 'stalled' | 'victory' | 'defeat';

export type SimEventType =
  | 'deploy'
  | 'deploy_blocked'
  | 'linked_blocked'
  | 'ant_launch'
  | 'pixel_bite'
  | 'ant_deliver'
  | 'slot_cleared'
  | 'powerup'
  | 'victory'
  | 'defeat';

export interface SimEvent {
  type: SimEventType;
  color?: ColorId;
}

export interface LevelDef {
  id: number;
  name: string;
  subtitle: string;
  art: string[];
  legend: Record<string, ColorId>;
  linkPairs: number;
  jarMin: number;
  jarMax: number;
  parSeconds: number;
  seed: number;
}

export interface LayoutMetrics {
  worldW: number;
  worldH: number;
  boardX: number;
  boardY: number;
  boardW: number;
  boardH: number;
  holeX: number;
  holeY: number;
  holeR: number;
  slotY: number;
  slotH: number;
  queueTopY: number;
  queueColW: number;
  queueRowH: number;
  queueGapX: number;
  queueGapY: number;
  powerupY: number;
}

export const LAYOUT: LayoutMetrics = {
  worldW: 420,
  worldH: 760,
  boardX: 20,
  boardY: 56,
  boardW: 380,
  boardH: 316,
  holeX: 210,
  holeY: 406,
  holeR: 18,
  slotY: 440,
  slotH: 58,
  queueTopY: 516,
  queueColW: 72,
  queueRowH: 54,
  queueGapX: 12,
  queueGapY: 6,
  powerupY: 716,
};

export interface SimState {
  levelId: number;
  levelName: string;
  rows: number;
  cols: number;
  grid: PixelCell[][];
  totalPixels: number;
  bittenPixels: number;
  deliveredPixels: number;
  columns: AntJar[][];
  slots: StagingSlot[];
  slotVisualX: number[];
  colShiftOffset: number[];
  slotClearFxs: SlotClearFx[];
  maxSlots: number;
  ants: AntAgent[];
  particles: Particle[];
  floatingTexts: FloatingText[];
  powerups: PowerupCharges;
  usedPowerups: number;
  speedMultiplier: 1 | 2;
  elapsed: number;
  stalledTimer: number;
  holePulse: number;
  status: GameStatus;
  nextAntId: number;
  hoverColumn: number | null;
  toastText: string;
  toastTimer: number;
  events: SimEvent[];
}
