import { BASE_SUMMON_COST, SKILL_SPECS } from '../config/constants.ts';
import { getLevelConfig, LEVEL_LIST } from '../config/levels.ts';
import type { GameState, LevelId, Skill } from '../sim/types.ts';
import { getBrowserStorage, loadProgress } from './progress.ts';

export interface HudCallbacks {
  onSelectLevel: (levelId: LevelId) => void;
  onSummon: () => void;
  onUpgrade: (stat: 'attack' | 'rotation') => void;
  onSkillClick: (skill: Skill) => void;
  onEvolve: (choice: 'safe' | 'mutation') => void;
  onPauseToggle: () => void;
  onMuteToggle: () => boolean;
  onRestart: () => void;
  onOpenMenu: () => void;
}

function formatStars(count: number): string {
  return '★'.repeat(count) + '☆'.repeat(3 - count);
}

export class HudController {
  private readonly hudTop: HTMLElement;
  private readonly hudDock: HTMLElement;
  private readonly aimBanner: HTMLElement;
  private readonly menuOverlay: HTMLElement;
  private readonly pauseOverlay: HTMLElement;
  private readonly evolveOverlay: HTMLElement;
  private readonly resultOverlay: HTMLElement;

  private readonly levelGrid: HTMLElement;
  private readonly hudLevelName: HTMLElement;
  private readonly hudWave: HTMLElement;
  private readonly hudHp: HTMLElement;
  private readonly hudCrystals: HTMLElement;

  private readonly btnPause: HTMLButtonElement;
  private readonly btnMute: HTMLButtonElement;
  private readonly btnSummon: HTMLButtonElement;
  private readonly costSummon: HTMLElement;
  private readonly btnUpgAtk: HTMLButtonElement;
  private readonly labelUpgAtk: HTMLElement;
  private readonly costUpgAtk: HTMLElement;
  private readonly btnUpgRot: HTMLButtonElement;
  private readonly labelUpgRot: HTMLElement;
  private readonly costUpgRot: HTMLElement;

  private readonly btnMeteor: HTMLButtonElement;
  private readonly metaMeteor: HTMLElement;
  private readonly btnFreeze: HTMLButtonElement;
  private readonly metaFreeze: HTMLElement;
  private readonly btnBelt: HTMLButtonElement;
  private readonly metaBelt: HTMLElement;

  private readonly evolveTitle: HTMLElement;
  private readonly evoChance: HTMLElement;
  private readonly btnEvoMutation: HTMLButtonElement;
  private readonly btnEvoSafe: HTMLButtonElement;

  private readonly resultEyebrow: HTMLElement;
  private readonly resultTitle: HTMLElement;
  private readonly resultStars: HTMLElement;
  private readonly resultDesc: HTMLElement;
  private readonly resultStats: HTMLElement;
  private readonly btnNextLevel: HTMLButtonElement;

  private readonly callbacks: HudCallbacks;
  private currentResultLevel: LevelId = 1;
  private lastEvolveKey = '';
  private lastResultKey = '';

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;

    this.hudTop = document.getElementById('hud-top')!;
    this.hudDock = document.getElementById('hud-dock')!;
    this.aimBanner = document.getElementById('aim-banner')!;
    this.menuOverlay = document.getElementById('menu-overlay')!;
    this.pauseOverlay = document.getElementById('pause-overlay')!;
    this.evolveOverlay = document.getElementById('evolve-overlay')!;
    this.resultOverlay = document.getElementById('result-overlay')!;

    this.levelGrid = document.getElementById('level-grid')!;
    this.hudLevelName = document.getElementById('hud-level-name')!;
    this.hudWave = document.getElementById('hud-wave')!;
    this.hudHp = document.getElementById('hud-hp')!;
    this.hudCrystals = document.getElementById('hud-crystals')!;

    this.btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
    this.btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
    this.btnSummon = document.getElementById('btn-summon') as HTMLButtonElement;
    this.costSummon = document.getElementById('cost-summon')!;
    this.btnUpgAtk = document.getElementById('btn-upg-atk') as HTMLButtonElement;
    this.labelUpgAtk = document.getElementById('label-upg-atk')!;
    this.costUpgAtk = document.getElementById('cost-upg-atk')!;
    this.btnUpgRot = document.getElementById('btn-upg-rot') as HTMLButtonElement;
    this.labelUpgRot = document.getElementById('label-upg-rot')!;
    this.costUpgRot = document.getElementById('cost-upg-rot')!;

    this.btnMeteor = document.getElementById('btn-skill-meteor') as HTMLButtonElement;
    this.metaMeteor = document.getElementById('meta-skill-meteor')!;
    this.btnFreeze = document.getElementById('btn-skill-freeze') as HTMLButtonElement;
    this.metaFreeze = document.getElementById('meta-skill-freeze')!;
    this.btnBelt = document.getElementById('btn-skill-belt') as HTMLButtonElement;
    this.metaBelt = document.getElementById('meta-skill-belt')!;

    this.evolveTitle = document.getElementById('evolve-title')!;
    this.evoChance = document.getElementById('evo-chance')!;
    this.btnEvoMutation = document.getElementById('btn-evolve-mutation') as HTMLButtonElement;
    this.btnEvoSafe = document.getElementById('btn-evolve-safe') as HTMLButtonElement;

    this.resultEyebrow = document.getElementById('result-eyebrow')!;
    this.resultTitle = document.getElementById('result-title')!;
    this.resultStars = document.getElementById('result-stars')!;
    this.resultDesc = document.getElementById('result-desc')!;
    this.resultStats = document.getElementById('result-stats')!;
    this.btnNextLevel = document.getElementById('btn-next-level') as HTMLButtonElement;

    this.bindEvents();
    this.renderLevelSelect();
  }

  private bindEvents(): void {
    this.btnPause.addEventListener('click', () => this.callbacks.onPauseToggle());
    this.btnMute.addEventListener('click', () => {
      const muted = this.callbacks.onMuteToggle();
      this.btnMute.textContent = muted ? '🔇' : '🔊';
    });
    document.getElementById('btn-levels')!.addEventListener('click', () => this.callbacks.onOpenMenu());

    this.btnSummon.addEventListener('click', () => this.callbacks.onSummon());
    this.btnUpgAtk.addEventListener('click', () => this.callbacks.onUpgrade('attack'));
    this.btnUpgRot.addEventListener('click', () => this.callbacks.onUpgrade('rotation'));

    this.btnMeteor.addEventListener('click', () => this.callbacks.onSkillClick('meteor'));
    this.btnFreeze.addEventListener('click', () => this.callbacks.onSkillClick('freeze'));
    this.btnBelt.addEventListener('click', () => this.callbacks.onSkillClick('beltStop'));

    this.btnEvoMutation.addEventListener('click', () => this.callbacks.onEvolve('mutation'));
    this.btnEvoSafe.addEventListener('click', () => this.callbacks.onEvolve('safe'));

    document.getElementById('btn-resume')!.addEventListener('click', () => this.callbacks.onPauseToggle());
    document.getElementById('btn-pause-restart')!.addEventListener('click', () => this.callbacks.onRestart());
    document.getElementById('btn-pause-menu')!.addEventListener('click', () => this.callbacks.onOpenMenu());

    this.btnNextLevel.addEventListener('click', () => {
      const next = Math.min(3, this.currentResultLevel + 1) as LevelId;
      this.callbacks.onSelectLevel(next);
    });
    document.getElementById('btn-result-replay')!.addEventListener('click', () => this.callbacks.onRestart());
    document.getElementById('btn-result-menu')!.addEventListener('click', () => this.callbacks.onOpenMenu());
  }

  public renderLevelSelect(): void {
    const progress = loadProgress(getBrowserStorage());
    this.levelGrid.innerHTML = '';

    for (const lvl of LEVEL_LIST) {
      const best = progress.stars[lvl.id];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `level-card theme-${lvl.theme}`;
      card.innerHTML = `
        <div>
          <div class="level-card-title">${lvl.id}. ${lvl.name}</div>
          <div class="level-card-sub">${lvl.subtitle} · Boss：${lvl.boss.name}</div>
        </div>
        <div class="level-card-right">
          <div class="level-stars">${formatStars(best)}</div>
          <div class="level-waves">${lvl.waves.length} 波 + Boss</div>
        </div>
      `;
      card.addEventListener('click', () => this.callbacks.onSelectLevel(lvl.id));
      this.levelGrid.appendChild(card);
    }
  }

  public showMenu(): void {
    this.renderLevelSelect();
    this.menuOverlay.classList.remove('hidden');
    this.hudTop.classList.add('hidden');
    this.hudDock.classList.add('hidden');
    this.pauseOverlay.classList.add('hidden');
    this.evolveOverlay.classList.add('hidden');
    this.resultOverlay.classList.add('hidden');
    this.aimBanner.classList.add('hidden');
  }

  public showGame(): void {
    this.menuOverlay.classList.add('hidden');
    this.hudTop.classList.remove('hidden');
    this.hudDock.classList.remove('hidden');
    this.pauseOverlay.classList.add('hidden');
    this.evolveOverlay.classList.add('hidden');
    this.resultOverlay.classList.add('hidden');
  }

  public update(state: Readonly<GameState>, aimingMeteor: boolean): void {
    const level = getLevelConfig(state.levelId);
    this.hudLevelName.textContent = level.name;
    this.hudWave.textContent = state.bossSpawned
      ? `BOSS · ${level.boss.name}`
      : `第 ${state.wave}/${state.totalWaves} 波`;
    this.hudHp.textContent = `${state.baseHp}/${state.maxBaseHp}`;
    this.hudCrystals.textContent = String(state.crystals);

    this.aimBanner.classList.toggle('hidden', !aimingMeteor);

    const running = state.phase === 'running';

    // Economy buttons
    this.costSummon.textContent = `💎 ${state.summonCost}`;
    this.btnSummon.disabled = !running || state.crystals < state.summonCost;

    this.labelUpgAtk.textContent = `⚔ 攻击 Lv${state.upgrades.attack}`;
    this.costUpgAtk.textContent = `💎 ${state.attackUpgradeCost}`;
    this.btnUpgAtk.disabled = !running || state.crystals < state.attackUpgradeCost;

    this.labelUpgRot.textContent = `🌀 转速 Lv${state.upgrades.rotation}`;
    this.costUpgRot.textContent = `💎 ${state.rotationUpgradeCost}`;
    this.btnUpgRot.disabled = !running || state.crystals < state.rotationUpgradeCost;

    // Skill buttons
    this.updateSkillButton(this.btnMeteor, this.metaMeteor, 'meteor', state, aimingMeteor);
    this.updateSkillButton(this.btnFreeze, this.metaFreeze, 'freeze', state, false);
    this.updateSkillButton(this.btnBelt, this.metaBelt, 'beltStop', state, false);

    // Pause overlay
    this.pauseOverlay.classList.toggle('hidden', state.phase !== 'paused');
    this.btnPause.textContent = state.phase === 'paused' ? '▶' : '⏸';

    // Evolution overlay (update inner DOM only on state change to avoid click interruption)
    if (state.phase === 'evolving' && state.pendingEvolution) {
      const pending = state.pendingEvolution;
      const key = `${pending.sourcePetId}:${pending.targetPetId}:${pending.tier}:${pending.mutationChance}`;
      if (this.lastEvolveKey !== key) {
        this.lastEvolveKey = key;
        const pct = Math.round(pending.mutationChance * 100);
        this.evolveTitle.textContent = `${pending.tier}阶 + ${pending.tier}阶 终极进化`;
        this.evoChance.textContent = `成功率 ${pct}%`;
        this.btnEvoMutation.querySelector('.evo-desc')!.innerHTML =
          `成功：T${pending.tier + 1} + <strong>1.5× 攻击力</strong><br />失败：降为 T${Math.max(1, pending.tier - 1)} 并返还 ${BASE_SUMMON_COST}💎`;
      }
      this.evolveOverlay.classList.remove('hidden');
    } else {
      this.lastEvolveKey = '';
      this.evolveOverlay.classList.add('hidden');
    }

    // Result overlay (update inner DOM only once per outcome)
    if (state.phase === 'won' || state.phase === 'lost') {
      const key = `${state.levelId}:${state.phase}:${state.stars}:${state.kills}:${state.eggsHatched}:${state.crystalsBroken}`;
      if (this.lastResultKey !== key) {
        this.lastResultKey = key;
        this.currentResultLevel = state.levelId;
        const won = state.phase === 'won';
        this.resultEyebrow.textContent = won ? 'STAGE CLEAR' : 'BASE FALLEN';
        this.resultTitle.textContent = won ? `${level.name} · 守卫成功！` : '萝卜城堡失守了…';
        this.resultStars.textContent = won ? formatStars(state.stars) : '☆☆☆';
        this.resultDesc.textContent = won
          ? state.stars === 3
            ? '满血完美防守！三颗星收入囊中！'
            : state.stars === 2
              ? '稳健击退 Boss！剩余半血以上获得二星。'
              : '险胜过关！调整咽喉布局与合成节奏可冲击满星。'
          : '怪物冲破了萝卜城堡，调整咽喉站位与支援技能再来一局！';

        this.resultStats.innerHTML = `
          <div class="stat-box"><div class="stat-val">${state.kills}</div><div class="stat-lbl">击退怪物</div></div>
          <div class="stat-box"><div class="stat-val">${state.eggsHatched}</div><div class="stat-lbl">孵出宠物</div></div>
          <div class="stat-box"><div class="stat-val">${state.crystalsBroken}</div><div class="stat-lbl">采碎水晶</div></div>
        `;
        this.btnNextLevel.classList.toggle('hidden', !won || state.levelId >= 3);
      }
      this.resultOverlay.classList.remove('hidden');
    } else {
      this.lastResultKey = '';
      this.resultOverlay.classList.add('hidden');
    }
  }

  private updateSkillButton(
    btn: HTMLButtonElement,
    meta: HTMLElement,
    skill: Skill,
    state: Readonly<GameState>,
    isAiming: boolean,
  ): void {
    const spec = SKILL_SPECS[skill];
    const cd = state.cooldowns[skill];
    const running = state.phase === 'running';

    btn.classList.toggle('is-aiming', isAiming);
    if (isAiming) {
      meta.textContent = '点击战场释放';
      btn.disabled = false;
      return;
    }
    if (cd > 0) {
      meta.textContent = `${cd.toFixed(1)}s`;
      btn.disabled = true;
      return;
    }
    meta.textContent = `💎 ${spec.cost}`;
    btn.disabled = !running || state.crystals < spec.cost;
  }
}
