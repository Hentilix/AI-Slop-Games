import { getOverdriveMeta, WEAPONS } from '../config/weapons';
import { getWaveDef, TOTAL_CAMPAIGN_WAVES } from '../config/waves';
import type { GameMode, SimState } from '../sim/types';

interface FloatingItem {
  el: HTMLDivElement;
  x: number;
  y: number;
  vy: number;
  age: number;
  maxAge: number;
}

interface ModeRecord {
  bestWave: number;
  bestKills: number;
  bestStreak: number;
  cleared: boolean;
}

const STORAGE_KEY = 'three-lane-defense-records-v1';

export interface HudCallbacks {
  onStartOrRestart: (mode: GameMode) => void;
  onEnterEndless: () => void;
  onSelectMode: (mode: GameMode) => void;
  onTogglePause: () => void;
  onReturnToMenu: () => void;
  onToggleMute: () => boolean;
  onDebugSkipWave: () => void;
  onDebugAddSquad: () => void;
}

export class GameHud {
  private hudEl = document.getElementById('hud')!;
  private waveEl = document.getElementById('hud-wave')!;
  private waveProgressEl = document.getElementById('hud-wave-progress')!;
  private squadEl = document.getElementById('hud-squad')!;
  private hpFillEl = document.getElementById('hud-hp-fill')!;
  private hpTextEl = document.getElementById('hud-hp-text')!;
  private weaponTierEl = document.getElementById('hud-weapon-tier')!;
  private weaponNameEl = document.getElementById('hud-weapon-name')!;
  private overdriveEl = document.getElementById('hud-overdrive')!;
  private streakEl = document.getElementById('hud-streak')!;
  private centerHintEl = document.getElementById('hud-center-hint')!;
  private dangerVignetteEl = document.getElementById('danger-vignette')!;
  private eliteBannerEl = document.getElementById('elite-banner')!;
  private upgradeToastEl = document.getElementById('upgrade-toast')!;
  private floatingLayer = document.getElementById('floating-layer')!;
  private debugPanel = document.getElementById('debug-panel')!;
  private pauseBtn = document.getElementById('btn-pause') as HTMLButtonElement;
  private muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;

  private pauseOverlayEl = document.getElementById('pause-overlay')!;
  private resumeBtn = document.getElementById('btn-resume') as HTMLButtonElement;
  private pauseRestartBtn = document.getElementById('btn-pause-restart') as HTMLButtonElement;
  private pauseMenuBtn = document.getElementById('btn-pause-menu') as HTMLButtonElement;

  private overlayEl = document.getElementById('overlay')!;
  private overlayTitleEl = document.getElementById('overlay-title')!;
  private overlayDescEl = document.getElementById('overlay-desc')!;
  private modeSelectorEl = document.getElementById('mode-selector')!;
  private bestRecordBarEl = document.getElementById('best-record-bar')!;
  private newRecordBadgeEl = document.getElementById('new-record-badge')!;
  private overlayStatsEl = document.getElementById('overlay-stats')!;
  private primaryBtn = document.getElementById('btn-primary') as HTMLButtonElement;
  private secondaryBtn = document.getElementById('btn-secondary') as HTMLButtonElement;
  private backMenuBtn = document.getElementById('btn-back-menu') as HTMLButtonElement;
  private modeButtons: HTMLButtonElement[];

  private toastTimer = 0;
  private lastPhase = '';
  private lastPaused = false;
  private selectedMode: GameMode = 'classic';
  private records: Record<GameMode, ModeRecord>;
  private floats: FloatingItem[] = [];
  private debugEnabled: boolean;
  private debugTextEl: HTMLDivElement | null = null;

  constructor(callbacks: HudCallbacks) {
    this.records = this.loadRecords();
    this.modeButtons = Array.from(this.modeSelectorEl.querySelectorAll<HTMLButtonElement>('.mode-card'));

    for (const btn of this.modeButtons) {
      btn.addEventListener('click', () => {
        const mode = (btn.dataset.mode === 'gates' ? 'gates' : 'classic') as GameMode;
        this.setSelectedMode(mode);
        callbacks.onSelectMode(mode);
      });
    }

    this.primaryBtn.addEventListener('click', () => callbacks.onStartOrRestart(this.selectedMode));
    this.secondaryBtn.addEventListener('click', () => callbacks.onEnterEndless());
    this.backMenuBtn.addEventListener('click', () => callbacks.onReturnToMenu());
    this.pauseBtn.addEventListener('click', () => callbacks.onTogglePause());
    this.resumeBtn.addEventListener('click', () => callbacks.onTogglePause());
    this.pauseRestartBtn.addEventListener('click', () => callbacks.onStartOrRestart(this.selectedMode));
    this.pauseMenuBtn.addEventListener('click', () => callbacks.onReturnToMenu());
    this.muteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.muteBtn.textContent = muted ? '🔇' : '🔊';
    });

    this.debugEnabled = new URLSearchParams(window.location.search).get('debug') === '1';
    if (this.debugEnabled) {
      this.debugPanel.classList.remove('hidden');
      this.debugTextEl = document.createElement('div');
      this.debugPanel.appendChild(this.debugTextEl);

      const skipBtn = document.createElement('button');
      skipBtn.textContent = '跳波';
      skipBtn.onclick = () => callbacks.onDebugSkipWave();
      const addBtn = document.createElement('button');
      addBtn.textContent = '+10兵';
      addBtn.onclick = () => callbacks.onDebugAddSquad();
      this.debugPanel.appendChild(skipBtn);
      this.debugPanel.appendChild(addBtn);
    }

    this.renderBestRecordBar();
  }

  public setSelectedMode(mode: GameMode): void {
    this.selectedMode = mode;
    for (const btn of this.modeButtons) {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    }
    this.renderBestRecordBar();
  }

  public showUpgradeToast(text: string): void {
    this.upgradeToastEl.textContent = text;
    this.upgradeToastEl.classList.remove('hidden');
    this.toastTimer = 2.0;
  }

  public spawnFloatingText(screenX: number, screenY: number, text: string, colorHex: string): void {
    if (this.floats.length > 24) return;
    const el = document.createElement('div');
    el.className = 'float-text';
    el.textContent = text;
    el.style.color = colorHex;
    el.style.left = `${screenX}px`;
    el.style.top = `${screenY}px`;
    this.floatingLayer.appendChild(el);
    this.floats.push({ el, x: screenX, y: screenY, vy: -58, age: 0, maxAge: 0.72 });
  }

  public update(state: SimState, dt: number, fps: number, drawCalls: number): void {
    // Update floating text animations
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.age += dt;
      if (f.age >= f.maxAge) {
        f.el.remove();
        this.floats.splice(i, 1);
        continue;
      }
      f.y += f.vy * dt;
      const alpha = 1 - f.age / f.maxAge;
      f.el.style.top = `${f.y}px`;
      f.el.style.opacity = `${alpha.toFixed(2)}`;
    }

    if (this.toastTimer > 0 && !state.paused) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
      if (this.toastTimer === 0) {
        this.upgradeToastEl.classList.add('hidden');
      }
    }

    // Pause overlay sync
    if (state.paused !== this.lastPaused) {
      this.lastPaused = state.paused;
      this.pauseOverlayEl.classList.toggle('hidden', !state.paused);
      this.pauseBtn.textContent = state.paused ? '▶' : '⏸';
    }

    // Phase transitions
    if (state.phase !== this.lastPhase) {
      this.lastPhase = state.phase;
      this.syncOverlay(state);
    }

    // Danger red screen vignette
    const vignetteOpacity =
      state.phase === 'playing' && !state.paused
        ? Math.min(0.85, Math.max(state.breachFlashTimer * 2.1, state.defenseAlertTimer * 0.55))
        : 0;
    this.dangerVignetteEl.style.opacity = vignetteOpacity.toFixed(2);

    if (state.phase === 'title') return;

    this.hudEl.classList.remove('hidden');
    this.waveEl.textContent = state.endlessMode
      ? `∞ ${state.wave}`
      : `${state.wave} / ${TOTAL_CAMPAIGN_WAVES}`;
    this.squadEl.textContent = `${state.squadCount}`;
    this.centerHintEl.textContent = state.mode === 'gates' ? '⚡ 穿门倍增清怪' : '中路清怪';

    const def = getWaveDef(state.wave);
    const totalToSpawn = Math.max(1, def.mobCount + def.eliteCount);
    const spawned = state.waveMobsSpawned + state.waveElitesSpawned;
    const progressPct = Math.min(100, (spawned / totalToSpawn) * 100);
    this.waveProgressEl.style.width = `${progressPct.toFixed(1)}%`;

    const hpPct = Math.max(0, Math.min(100, (state.defenseHp / state.maxDefenseHp) * 100));
    this.hpFillEl.style.width = `${hpPct}%`;
    this.hpFillEl.classList.toggle('low', hpPct <= 35);
    this.hpTextEl.textContent = `${state.defenseHp}/${state.maxDefenseHp}`;

    const weapon = WEAPONS[state.weaponTier];
    if (state.overdriveLevel > 0) {
      const meta = getOverdriveMeta(state.overdriveLevel);
      this.weaponTierEl.textContent = `R${state.weaponRank}+${state.overdriveLevel}`;
      this.weaponNameEl.textContent = meta.name;
    } else {
      this.weaponTierEl.textContent = weapon.rank > 0 ? `R${weapon.rank}` : 'R0';
      this.weaponNameEl.textContent = weapon.name;
    }

    const buffs: string[] = [];
    if (state.damageMultiplier > 1.01) buffs.push(`伤x${state.damageMultiplier.toFixed(1)}`);
    if (state.fireRateMultiplier > 1.01) buffs.push(`速x${state.fireRateMultiplier.toFixed(1)}`);
    if (state.bonusPierce > 0) buffs.push(`穿+${state.bonusPierce}`);
    if (buffs.length > 0) {
      this.overdriveEl.textContent = buffs.join(' · ');
      this.overdriveEl.classList.remove('hidden');
    } else {
      this.overdriveEl.classList.add('hidden');
    }

    if (state.killStreak >= 10) {
      this.streakEl.textContent = `🔥 ${state.killStreak} 连杀`;
      this.streakEl.classList.remove('hidden');
    } else {
      this.streakEl.classList.add('hidden');
    }

    if (state.waveBannerTimer > 0 || state.defenseAlertTimer > 0.25) {
      this.eliteBannerEl.classList.remove('hidden');
      this.eliteBannerEl.textContent =
        state.defenseAlertTimer > 0.25 ? '🚨 精英怪逼近警戒线！快集火！' : '⚠️ 精英怪来袭！碰线即团灭！';
    } else {
      this.eliteBannerEl.classList.add('hidden');
    }

    if (this.debugEnabled && this.debugTextEl) {
      this.debugTextEl.innerHTML =
        `FPS: ${fps.toFixed(0)} | DC: ${drawCalls} | Mode: ${state.mode}<br>` +
        `Mobs: ${state.enemies.length} | Bullets: ${state.bullets.length} | Gates: ${state.multiplierGates.length}`;
    }
  }

  private syncOverlay(state: SimState): void {
    if (state.phase === 'playing') {
      this.overlayEl.classList.add('hidden');
      this.hudEl.classList.remove('hidden');
      return;
    }

    this.overlayEl.classList.remove('hidden');
    this.pauseOverlayEl.classList.add('hidden');

    if (state.phase === 'title') {
      this.hudEl.classList.add('hidden');
      this.setSelectedMode(state.mode);
      this.modeSelectorEl.classList.remove('hidden');
      this.newRecordBadgeEl.classList.add('hidden');
      this.backMenuBtn.classList.add('hidden');
      this.overlayTitleEl.textContent = '三栏守关';
      this.overlayDescEl.innerHTML =
        '把推特假广告做成真游戏。<br />' +
        '<strong>左栏</strong>连吃 <code>+1</code> 堆人海，<strong>中栏</strong>清怪/穿倍增门，<strong>右栏传送带二选一</strong>打爆即生效！';
      this.overlayStatsEl.classList.add('hidden');
      this.primaryBtn.textContent = '开始守关';
      this.secondaryBtn.classList.add('hidden');
      this.renderBestRecordBar();
      return;
    }

    this.modeSelectorEl.classList.add('hidden');
    this.bestRecordBarEl.classList.add('hidden');
    this.backMenuBtn.classList.remove('hidden');

    const isNewRecord = this.recordRun(state);
    this.newRecordBadgeEl.classList.toggle('hidden', !isNewRecord);

    const weapon = WEAPONS[state.weaponTier];
    const displayWeaponName =
      state.overdriveLevel > 0 ? getOverdriveMeta(state.overdriveLevel).name : weapon.name;
    const extraStatHtml =
      state.mode === 'gates'
        ? `<div class="stat-item"><span class="k">穿门倍增</span><span class="v">${state.stats.gatesTriggered}</span></div>`
        : `<div class="stat-item"><span class="k">最高连杀</span><span class="v">${state.stats.bestStreak}</span></div>`;

    this.overlayStatsEl.classList.remove('hidden');
    this.overlayStatsEl.innerHTML = `
      <div class="stat-item"><span class="k">到达波次</span><span class="v">Wave ${state.wave}</span></div>
      <div class="stat-item"><span class="k">击杀总数</span><span class="v">${state.stats.kills}</span></div>
      <div class="stat-item"><span class="k">峰值兵力</span><span class="v">${state.stats.peakSquad}</span></div>
      ${extraStatHtml}
      <div class="stat-item" style="grid-column: span 2"><span class="k">最高武器（${state.mode === 'gates' ? '倍增门模式' : '经典模式'}）</span><span class="v">${displayWeaponName}</span></div>
    `;

    if (state.phase === 'victory') {
      this.overlayTitleEl.textContent = '🎉 守关成功！';
      this.overlayDescEl.textContent = '你真正打穿了广告里永远卡在 1 HP 的终极关！';
      this.primaryBtn.textContent = '再来一局';
      this.secondaryBtn.textContent = '继续挑战无尽模式';
      this.secondaryBtn.classList.remove('hidden');
    } else {
      this.overlayTitleEl.textContent = '💥 防线崩塌';
      this.overlayDescEl.textContent =
        state.stats.cratesBroken === 0
          ? '提示：先去左栏接几个 +1，再去右栏瞄准传送带前排的武器箱，打爆一个即可升级！'
          : state.mode === 'gates'
            ? '提示：中路移动瞄准 ×2 / ×3 能量门打穿，双门对齐可触发 ×6 超级弹幕！'
            : '精英怪血厚且碰线即团灭，逼近时别贪武器箱，优先回中路集火！';
      this.primaryBtn.textContent = '再战一局';
      this.secondaryBtn.classList.add('hidden');
    }
  }

  private renderBestRecordBar(): void {
    const rec = this.records[this.selectedMode];
    if (!rec || (rec.bestWave === 0 && rec.bestKills === 0)) {
      this.bestRecordBarEl.classList.add('hidden');
      return;
    }
    const modeName = this.selectedMode === 'gates' ? '倍增门' : '经典';
    const clearTag = rec.cleared ? ' · 🏅已通关' : '';
    this.bestRecordBarEl.textContent = `🏆 ${modeName}最佳：Wave ${rec.bestWave} · ${rec.bestKills} 杀 · ${rec.bestStreak} 连杀${clearTag}`;
    this.bestRecordBarEl.classList.remove('hidden');
  }

  private loadRecords(): Record<GameMode, ModeRecord> {
    const fallback: Record<GameMode, ModeRecord> = {
      classic: { bestWave: 0, bestKills: 0, bestStreak: 0, cleared: false },
      gates: { bestWave: 0, bestKills: 0, bestStreak: 0, cleared: false },
    };
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<Record<GameMode, Partial<ModeRecord>>>;
      return {
        classic: { ...fallback.classic, ...parsed.classic },
        gates: { ...fallback.gates, ...parsed.gates },
      };
    } catch {
      return fallback;
    }
  }

  private recordRun(state: SimState): boolean {
    const rec = this.records[state.mode];
    let improved = false;
    if (state.wave > rec.bestWave) {
      rec.bestWave = state.wave;
      improved = true;
    }
    if (state.stats.kills > rec.bestKills) {
      rec.bestKills = state.stats.kills;
      improved = true;
    }
    if (state.stats.bestStreak > rec.bestStreak) {
      rec.bestStreak = state.stats.bestStreak;
    }
    if (state.phase === 'victory' && !rec.cleared) {
      rec.cleared = true;
      improved = true;
    }
    if (improved) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.records));
      } catch {
        // Ignore private browsing storage restrictions
      }
    }
    return improved;
  }
}
