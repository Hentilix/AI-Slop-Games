import {
  getEnhanceCost,
  getEnhanceSuccessRate,
  getPetEffectiveStats,
  MAX_ENHANCE_PER_TIER,
  MAX_ENHANCE_TOTAL_STACKS,
  MAX_PET_TIER,
  MUTATION_FAIL_TIER_DROP,
  MUTATION_FAIL_REFUND,
  SKILL_SPECS,
} from '../config/constants.ts';
import { getLevelConfig, LEVEL_LIST } from '../config/levels.ts';
import type {
  EnhanceAffix,
  EnhanceAffixStat,
  GameEvent,
  GameState,
  LevelId,
  Pet,
  Skill,
} from '../sim/types.ts';
import { getBrowserStorage, loadProgress } from './progress.ts';

export interface HudCallbacks {
  onSelectLevel: (levelId: LevelId) => void;
  onEnhance: (petId: number) => void;
  onCloseTowerPanel: () => void;
  onSkillClick: (skill: Skill) => void;
  onEvolve: (choice: 'safe' | 'mutation') => void;
  onPauseToggle: () => void;
  onMuteToggle: () => boolean;
  onRestart: () => void;
  onOpenMenu: () => void;
}

const AFFIX_LABELS: Record<EnhanceAffixStat, string> = {
  attack: '攻击力',
  speed: '攻速',
  critChance: '暴击率',
  critMultiplier: '爆伤',
};

export function formatEnhanceButtonState(
  pet: Pick<Pet, 'tier' | 'enhanceCountAtTier' | 'enhancements'>,
  crystals: number,
  running: boolean,
): { main: string; sub: string; disabled: boolean } {
  if (pet.enhancements.totalSuccesses >= MAX_ENHANCE_TOTAL_STACKS) {
    return {
      main: '✨ 总强化已达上限',
      sub: `总强化 ${pet.enhancements.totalSuccesses}/${MAX_ENHANCE_TOTAL_STACKS} · 已达全局上限`,
      disabled: true,
    };
  }
  if (pet.enhanceCountAtTier >= MAX_ENHANCE_PER_TIER) {
    return {
      main: '✨ 本阶已强化满',
      sub: pet.tier >= MAX_PET_TIER
        ? '已达满阶满强化'
        : `进度 ${MAX_ENHANCE_PER_TIER}/${MAX_ENHANCE_PER_TIER} · 进化后重置`,
      disabled: true,
    };
  }
  const cost = getEnhanceCost(pet.tier);
  const ratePct = Math.round(getEnhanceSuccessRate(pet.tier) * 100);
  return {
    main: `✨ 随机强化 · 💎 ${cost}`,
    sub: `成功率 ${ratePct}% · 本阶 ${pet.enhanceCountAtTier}/${MAX_ENHANCE_PER_TIER}`,
    disabled: !running || crystals < cost,
  };
}

function formatStars(count: number): string {
  return '★'.repeat(count) + '☆'.repeat(3 - count);
}

function formatAffix(affix: EnhanceAffix): string {
  return `${AFFIX_LABELS[affix.stat]} +${Math.round(affix.delta * 100)}%`;
}

function summarizeEnhancements(pet: Pet): string {
  const parts: string[] = [];
  if (pet.enhancements.attackBonus > 0) parts.push(`攻+${Math.round(pet.enhancements.attackBonus * 100)}%`);
  if (pet.enhancements.speedBonus > 0) parts.push(`速+${Math.round(pet.enhancements.speedBonus * 100)}%`);
  if (pet.enhancements.critChanceBonus > 0) parts.push(`暴+${Math.round(pet.enhancements.critChanceBonus * 100)}%`);
  if (pet.enhancements.critMultiplierBonus > 0) {
    parts.push(`爆伤+${Math.round(pet.enhancements.critMultiplierBonus * 100)}%`);
  }
  return parts.length > 0 ? `符文：${parts.join(' · ')}` : '暂无符文词条';
}

export class HudController {
  private readonly hudTop: HTMLElement;
  private readonly hudDock: HTMLElement;
  private readonly towerPanel: HTMLElement;
  private readonly enhanceToast: HTMLElement;
  private readonly waveBanner: HTMLElement;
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
  private readonly hudThreat: HTMLElement;

  private readonly btnPause: HTMLButtonElement;
  private readonly btnMute: HTMLButtonElement;

  private readonly tpTier: HTMLElement;
  private readonly tpName: HTMLElement;
  private readonly tpElevation: HTMLElement;
  private readonly tpCross: HTMLElement;
  private readonly tpStars: HTMLElement;
  private readonly tpStats: HTMLElement;
  private readonly tpAffixes: HTMLElement;
  private readonly tpBoundAlert: HTMLElement;
  private readonly tpLockHint: HTMLElement;
  private readonly btnEnhance: HTMLButtonElement;
  private readonly btnEnhanceMain: HTMLElement;
  private readonly btnEnhanceSub: HTMLElement;

  private readonly skillButtons: Record<Skill, { btn: HTMLButtonElement; meta: HTMLElement; mask: HTMLElement }>;

  private readonly evolveTitle: HTMLElement;
  private readonly evoMutName: HTMLElement;
  private readonly evoSafeName: HTMLElement;
  private readonly evoChance: HTMLElement;
  private readonly evoMutDesc: HTMLElement;
  private readonly evoSafeDesc: HTMLElement;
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
  private currentSelectedPetId: number | null = null;
  private lastEvolveKey = '';
  private lastResultKey = '';
  private toastTimerId: number | null = null;
  private waveBannerTimerId: number | null = null;

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;

    this.hudTop = document.getElementById('hud-top')!;
    this.hudDock = document.getElementById('hud-dock')!;
    this.towerPanel = document.getElementById('tower-panel')!;
    this.enhanceToast = document.getElementById('enhance-toast')!;
    this.waveBanner = document.getElementById('wave-banner')!;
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
    this.hudThreat = document.getElementById('hud-threat')!;

    this.btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
    this.btnMute = document.getElementById('btn-mute') as HTMLButtonElement;

    this.tpTier = document.getElementById('tp-tier')!;
    this.tpName = document.getElementById('tp-name')!;
    this.tpElevation = document.getElementById('tp-elevation')!;
    this.tpCross = document.getElementById('tp-cross')!;
    this.tpStars = document.getElementById('tp-stars')!;
    this.tpStats = document.getElementById('tp-stats')!;
    this.tpAffixes = document.getElementById('tp-affixes')!;
    this.tpBoundAlert = document.getElementById('tp-bound-alert')!;
    this.tpLockHint = document.getElementById('tp-lock-hint')!;
    this.btnEnhance = document.getElementById('btn-enhance') as HTMLButtonElement;
    this.btnEnhanceMain = document.getElementById('btn-enhance-main')!;
    this.btnEnhanceSub = document.getElementById('btn-enhance-sub')!;

    const bindSkill = (skill: Skill) => {
      const btn = document.getElementById(`btn-skill-${skill}`) as HTMLButtonElement;
      const meta = document.getElementById(`meta-skill-${skill}`)!;
      const mask = btn.querySelector('.cd-mask') as HTMLElement;
      return { btn, meta, mask };
    };

    this.skillButtons = {
      knockback: bindSkill('knockback'),
      slow: bindSkill('slow'),
      meteor: bindSkill('meteor'),
      frenzy: bindSkill('frenzy'),
    };

    this.evolveTitle = document.getElementById('evolve-title')!;
    this.evoMutName = document.getElementById('evo-mut-name')!;
    this.evoSafeName = document.getElementById('evo-safe-name')!;
    this.evoChance = document.getElementById('evo-chance')!;
    this.evoMutDesc = document.getElementById('evo-mut-desc')!;
    this.evoSafeDesc = document.getElementById('evo-safe-desc')!;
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

    document.getElementById('btn-tp-close')!.addEventListener('click', () => this.callbacks.onCloseTowerPanel());
    this.btnEnhance.addEventListener('click', () => {
      if (this.currentSelectedPetId !== null) {
        this.callbacks.onEnhance(this.currentSelectedPetId);
      }
    });

    (Object.keys(this.skillButtons) as Skill[]).forEach((skill) => {
      this.skillButtons[skill].btn.addEventListener('click', () => this.callbacks.onSkillClick(skill));
    });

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
      const badgeClass = lvl.hasHandPaintedMap ? 'art-badge is-handpainted' : 'art-badge is-classic';
      const badgeText = lvl.hasHandPaintedMap ? '🎨 手绘重制完全体' : lvl.artBadge;

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `level-card theme-${lvl.theme}`;
      card.innerHTML = `
        <div>
          <div class="level-card-head">
            <span class="level-card-title">${lvl.id}. ${lvl.name}</span>
            <span class="${badgeClass}">${badgeText}</span>
          </div>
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
    this.clearToasts();
    this.menuOverlay.classList.remove('hidden');
    this.hudTop.classList.add('hidden');
    this.hudDock.classList.add('hidden');
    this.towerPanel.classList.add('hidden');
    this.pauseOverlay.classList.add('hidden');
    this.evolveOverlay.classList.add('hidden');
    this.resultOverlay.classList.add('hidden');
    this.aimBanner.classList.add('hidden');
  }

  public showGame(): void {
    this.clearToasts();
    this.menuOverlay.classList.add('hidden');
    this.hudTop.classList.remove('hidden');
    this.hudDock.classList.remove('hidden');
    this.towerPanel.classList.add('hidden');
    this.pauseOverlay.classList.add('hidden');
    this.evolveOverlay.classList.add('hidden');
    this.resultOverlay.classList.add('hidden');
  }

  public showEnhanceToast(ev: Extract<GameEvent, { type: 'petEnhanced' }>): void {
    if (this.toastTimerId !== null) {
      window.clearTimeout(this.toastTimerId);
      this.toastTimerId = null;
    }

    const affixText = ev.affixes.map(formatAffix).join('、');
    this.enhanceToast.className = 'enhance-toast';

    if (ev.success && ev.mutated) {
      this.enhanceToast.classList.add('toast-mutation');
      this.enhanceToast.textContent = `🌟 [${ev.petName} Lv.${ev.tier}] 触发符文变异！${affixText}`;
    } else if (ev.success) {
      this.enhanceToast.classList.add('toast-success');
      this.enhanceToast.textContent = `✨ [${ev.petName} Lv.${ev.tier}] 强化成功！${affixText}`;
    } else {
      this.enhanceToast.classList.add('toast-fail');
      this.enhanceToast.textContent = `💨 [${ev.petName} Lv.${ev.tier}] 强化失败（消耗 ${ev.cost}💎，无降阶惩罚）`;
    }

    void this.enhanceToast.offsetWidth;
    this.enhanceToast.classList.remove('hidden');
    this.toastTimerId = window.setTimeout(() => {
      this.enhanceToast.classList.add('hidden');
      this.toastTimerId = null;
    }, 3500);
  }

  public showBoundToast(message = '🌿 该塔正被藤蔓捆绑，禁止拖拽/合成（击杀藤蔓萨满可立刻解绑）'): void {
    if (this.toastTimerId !== null) {
      window.clearTimeout(this.toastTimerId);
      this.toastTimerId = null;
    }

    this.enhanceToast.className = 'enhance-toast toast-bound';
    this.enhanceToast.textContent = message;
    void this.enhanceToast.offsetWidth;
    this.enhanceToast.classList.remove('hidden');
    this.toastTimerId = window.setTimeout(() => {
      this.enhanceToast.classList.add('hidden');
      this.toastTimerId = null;
    }, 2400);
  }

  public showWaveBanner(ev: Extract<GameEvent, { type: 'waveCleared' }>): void {
    if (this.waveBannerTimerId !== null) {
      window.clearTimeout(this.waveBannerTimerId);
      this.waveBannerTimerId = null;
    }
    this.waveBanner.textContent = `🏆 第 ${ev.wave} 波清空 +${ev.reward}💎`;
    void this.waveBanner.offsetWidth;
    this.waveBanner.classList.remove('hidden');
    this.waveBannerTimerId = window.setTimeout(() => {
      this.waveBanner.classList.add('hidden');
      this.waveBannerTimerId = null;
    }, 2600);
  }

  private clearToasts(): void {
    if (this.toastTimerId !== null) {
      window.clearTimeout(this.toastTimerId);
      this.toastTimerId = null;
    }
    if (this.waveBannerTimerId !== null) {
      window.clearTimeout(this.waveBannerTimerId);
      this.waveBannerTimerId = null;
    }
    this.enhanceToast.classList.add('hidden');
    this.waveBanner.classList.add('hidden');
  }

  public update(state: Readonly<GameState>, aimingMeteor: boolean, selectedPetId: number | null): void {
    const level = getLevelConfig(state.levelId);
    this.hudLevelName.textContent = level.name;
    this.hudWave.textContent = state.bossSpawned
      ? `BOSS · ${level.boss.name}`
      : `第 ${state.wave}/${state.totalWaves} 波`;
    this.hudHp.textContent = `${state.baseHp}/${state.maxBaseHp}`;
    this.hudCrystals.textContent = String(state.crystals);

    if (state.waveThreatScale > 1.0) {
      const armorNote = state.waveArmorBonus > 0 ? ` +${state.waveArmorBonus}甲` : '';
      this.hudThreat.textContent = `⚠ 增援 ×${state.waveThreatScale.toFixed(2)}${armorNote}`;
      this.hudThreat.classList.remove('hidden');
    } else {
      this.hudThreat.classList.add('hidden');
    }

    this.aimBanner.classList.toggle('hidden', !aimingMeteor);

    this.updateSkillButton('knockback', state, false);
    this.updateSkillButton('slow', state, false);
    this.updateSkillButton('meteor', state, aimingMeteor);
    this.updateSkillButton('frenzy', state, false);

    const selectedPet = selectedPetId !== null ? state.pets.find((p) => p.id === selectedPetId) ?? null : null;
    this.currentSelectedPetId = selectedPet ? selectedPet.id : null;
    this.updateTowerPanel(state, selectedPet);

    this.pauseOverlay.classList.toggle('hidden', state.phase !== 'paused');
    this.btnPause.textContent = state.phase === 'paused' ? '▶' : '⏸';

    if (state.phase === 'evolving' && state.pendingEvolution) {
      const pending = state.pendingEvolution;
      const key = `${pending.sourcePetId}:${pending.targetPetId}:${pending.tier}:${pending.mutationChance}`;
      if (this.lastEvolveKey !== key) {
        this.lastEvolveKey = key;
        const pct = Math.round(pending.mutationChance * 100);
        const nextTier = pending.tier + 1;
        this.evolveTitle.textContent = `${pending.tier}阶 + ${pending.tier}阶 终极进化`;
        this.evoMutName.textContent = nextTier === 5 ? '炎翼魔龙' : '圣翼龙王';
        this.evoSafeName.textContent = nextTier === 5 ? '翡翠森卫' : '圣翼龙王';
        this.evoChance.textContent = `成功率 ${pct}%`;
        this.evoMutDesc.innerHTML =
          `成功：T${nextTier} + <strong>1.5× 攻 + 🪽浮空跨层</strong><br />失败：降为 T${Math.max(1, pending.tier - MUTATION_FAIL_TIER_DROP)}，各词条仅保留较高值的一半，返还 ${MUTATION_FAIL_REFUND}💎`;
        this.evoSafeDesc.innerHTML =
          nextTier >= 6
            ? `100% 稳健晋升 T${nextTier} + <strong>🪽浮空跨层</strong><br />每项保留较高值，较低值折半叠加`
            : `100% 稳健晋升同层强力守卫<br />每项保留较高值，较低值折半叠加`;
      }
      this.evolveOverlay.classList.remove('hidden');
    } else {
      this.lastEvolveKey = '';
      this.evolveOverlay.classList.add('hidden');
    }

    if (state.phase === 'won' || state.phase === 'lost') {
      const key = `${state.levelId}:${state.phase}:${state.stars}:${state.kills}:${state.eggsHatched}:${state.totalCrystalsEarned}`;
      if (this.lastResultKey !== key) {
        this.lastResultKey = key;
        this.currentResultLevel = state.levelId;
        const won = state.phase === 'won';
        this.resultEyebrow.textContent = won ? 'STAGE CLEAR' : 'CASTLE FALLEN';
        this.resultTitle.textContent = won ? `${level.name} · 守卫成功！` : '防线城堡失守了…';
        this.resultStars.textContent = won ? formatStars(state.stars) : '☆☆☆';
        this.resultDesc.textContent = won
          ? state.stars === 3
            ? '满血完美防守！三颗星收入囊中！'
            : state.stars === 2
              ? '稳健击退 Boss！剩余半血以上获得二星。'
              : '险胜过关！巧用崖边浮空跨层与技能斩杀萨满可冲击满星。'
          : '怪物冲破了城堡大门，调整双路站位、进化路线与技能时机再来一局！';

        this.resultStats.innerHTML = `
          <div class="stat-box"><div class="stat-val">${state.kills}</div><div class="stat-lbl">击退怪物</div></div>
          <div class="stat-box"><div class="stat-val">${state.eggsHatched}</div><div class="stat-lbl">孵出宠物</div></div>
          <div class="stat-box"><div class="stat-val">${state.totalCrystalsEarned}💎</div><div class="stat-lbl">累计得钻</div></div>
        `;
        this.btnNextLevel.classList.toggle('hidden', !won || state.levelId >= 3);
      }
      this.resultOverlay.classList.remove('hidden');
    } else {
      this.lastResultKey = '';
      this.resultOverlay.classList.add('hidden');
    }
  }

  private updateTowerPanel(state: Readonly<GameState>, pet: Pet | null): void {
    if (!pet || state.phase === 'won' || state.phase === 'lost') {
      this.towerPanel.classList.add('hidden');
      return;
    }

    this.towerPanel.classList.remove('hidden');
    const level = getLevelConfig(state.levelId);
    const frenzyActive = state.activeEffects.frenzyTicks > 0;
    const stats = getPetEffectiveStats(pet, frenzyActive);

    this.tpTier.textContent = `T${pet.tier}`;
    this.tpTier.classList.toggle('is-mutation', pet.variant === 'mutation');
    this.tpName.textContent = stats.name;

    if (pet.slotId === null) {
      this.tpElevation.textContent = '待命台';
      this.tpElevation.className = 'tp-elev-badge is-bench';
    } else {
      const slot = level.slots[pet.slotId];
      const isHigh = slot.elevation === 1;
      this.tpElevation.textContent = isHigh ? '▲ 高地' : '▼ 低谷';
      this.tpElevation.className = isHigh ? 'tp-elev-badge' : 'tp-elev-badge is-low';
    }

    this.tpCross.classList.toggle('hidden', !stats.canCrossElevation);
    this.tpStars.textContent =
      pet.enhancements.totalSuccesses > 0 ? `★×${pet.enhancements.totalSuccesses}` : '';

    const spans = this.tpStats.querySelectorAll('span');
    if (spans.length === 4) {
      spans[0].textContent = `⚔ ${stats.damage}`;
      spans[1].textContent = `🌀 ${stats.angularSpeed.toFixed(1)}`;
      spans[2].textContent = `💥 ${Math.round(stats.critChance * 100)}%`;
      spans[3].textContent = `×${stats.critMultiplier.toFixed(2)}`;
    }
    this.tpAffixes.textContent = summarizeEnhancements(pet);

    if (pet.boundTicks > 0) {
      this.tpBoundAlert.textContent = `🌿 藤蔓捆绑剩余 ${(pet.boundTicks / 60).toFixed(1)}s · 停止攻击/禁拖（杀萨满解绑）`;
      this.tpBoundAlert.classList.remove('hidden');
    } else {
      this.tpBoundAlert.classList.add('hidden');
    }

    if (pet.tier < 4) {
      this.tpLockHint.classList.remove('hidden');
      this.btnEnhance.classList.add('hidden');
      return;
    }

    this.tpLockHint.classList.add('hidden');
    this.btnEnhance.classList.remove('hidden');

    const button = formatEnhanceButtonState(pet, state.crystals, state.phase === 'running');
    this.btnEnhanceMain.textContent = button.main;
    this.btnEnhanceSub.textContent = button.sub;
    this.btnEnhance.disabled = button.disabled;
  }

  private updateSkillButton(skill: Skill, state: Readonly<GameState>, isAiming: boolean): void {
    const { btn, meta, mask } = this.skillButtons[skill];
    const spec = SKILL_SPECS[skill];
    const cdTicks = state.cooldownTicks[skill];
    const cdSec = state.cooldowns[skill];
    const running = state.phase === 'running';

    const activeRemaining =
      skill === 'slow'
        ? state.activeEffects.slowRemaining
        : skill === 'frenzy'
          ? state.activeEffects.frenzyRemaining
          : 0;

    btn.classList.toggle('is-aiming', isAiming);
    btn.classList.toggle('is-active', activeRemaining > 0);
    const cdRatio = cdTicks > 0 ? Math.min(1, cdTicks / spec.cooldownTicks) : 0;
    mask.style.setProperty('--cd-ratio', cdRatio.toFixed(3));

    if (isAiming) {
      meta.textContent = '点战区释放';
      btn.disabled = false;
      return;
    }
    if (activeRemaining > 0) {
      meta.textContent = skill === 'frenzy' ? `🔥 ${activeRemaining.toFixed(1)}s` : `❄ ${activeRemaining.toFixed(1)}s`;
      btn.disabled = true;
      return;
    }
    if (cdTicks > 0) {
      meta.textContent = `${cdSec.toFixed(1)}s`;
      btn.disabled = true;
      return;
    }
    meta.textContent = `💎 ${spec.cost}`;
    btn.disabled = !running || state.crystals < spec.cost;
  }
}
