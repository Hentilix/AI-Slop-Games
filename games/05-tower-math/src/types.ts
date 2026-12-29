export type MonsterKind = 'goblin' | 'skeleton' | 'orc' | 'knight' | 'demon' | 'dragon';

export type RoomEntity =
  | { type: 'monster'; kind: MonsterKind; value: number }
  | { type: 'add'; value: number }
  | { type: 'mul'; value: number }
  | { type: 'sub'; value: number }
  | { type: 'div'; value: number }
  | { type: 'sword'; value: number }
  | { type: 'shield'; value: number }
  | { type: 'chest'; value: number; multiplier?: boolean };

export interface RoomDef {
  id: string;
  entities: RoomEntity[];
}

export interface TowerDef {
  id: string;
  name: string;
  theme: 'stone' | 'crimson' | 'shadow' | 'dragon';
  lockedUntilPrevCleared?: boolean;
  /** Floors ordered bottom-to-top (index 0 = ground floor). */
  rooms: RoomDef[];
}

export interface LevelDef {
  id: string;
  index: number;
  name: string;
  subtitle: string;
  startPower: number;
  startShields?: number;
  towers: TowerDef[];
  isEndless?: boolean;
  seed?: number;
}

export interface RoomState {
  id: string;
  towerIndex: number;
  floorIndex: number;
  entities: RoomEntity[];
  cleared: boolean;
}

export interface TowerState {
  id: string;
  name: string;
  theme: TowerDef['theme'];
  lockedUntilPrevCleared: boolean;
  rooms: RoomState[];
}

export type GameStatus = 'playing' | 'victory' | 'defeat';

export interface HistorySnapshot {
  heroPower: number;
  heroShields: number;
  heroWeaponBonus: number;
  heroLocation: { towerIndex: number; floorIndex: number } | null;
  score: number;
  moves: number;
  clearedIds: string[];
  status: GameStatus;
  defeatRoomId: string | null;
}

export interface AttackEvent {
  roomId: string;
  towerIndex: number;
  floorIndex: number;
  outcome: 'victory' | 'survive' | 'defeat';
  powerBefore: number;
  powerAfter: number;
  shieldsBefore: number;
  shieldsAfter: number;
  shieldUsed: boolean;
  slainMonsters: MonsterKind[];
  pickedSword: boolean;
  pickedShield: boolean;
  triggeredTrap: boolean;
  triggeredMultiplier: boolean;
  towerConquered: boolean;
}

export interface AttackPreview {
  reachable: boolean;
  outcome: 'victory' | 'survive' | 'defeat';
  powerBefore: number;
  powerAfter: number;
  shieldsBefore: number;
  shieldsAfter: number;
  shieldUsed: boolean;
  neededPower?: number;
}

export interface GameState {
  level: LevelDef;
  heroPower: number;
  heroShields: number;
  heroWeaponBonus: number;
  /** null = Hero is on the home tower (left). Otherwise inside a conquered room. */
  heroLocation: { towerIndex: number; floorIndex: number } | null;
  towers: TowerState[];
  status: GameStatus;
  defeatRoomId: string | null;
  score: number;
  moves: number;
  undosUsed: number;
  hintsUsed: number;
  history: HistorySnapshot[];
}

export interface CampaignSave {
  stars: Record<string, number>;
  bestPower: Record<string, number>;
  endlessBestStage: number;
  muted: boolean;
}
