import * as THREE from 'three';

export function createHazardStripeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#18181b';
  const stripeW = 36;
  for (let x = -64; x < canvas.width + 64; x += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + stripeW, 0);
    ctx.lineTo(x + stripeW - 36, canvas.height);
    ctx.lineTo(x - 36, canvas.height);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createConveyorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1e3a5f';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle side rails
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 0, 12, 256);
  ctx.fillRect(244, 0, 12, 256);

  // Downward-pointing chevrons
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const y of [64, 192]) {
    ctx.beginPath();
    ctx.moveTo(46, y - 34);
    ctx.lineTo(128, y + 26);
    ctx.lineTo(210, y - 34);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRoadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#272c3a';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle asphalt grain
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let i = 0; i < 180; i++) {
    const x = (i * 73) % 256;
    const y = (i * 137) % 256;
    ctx.fillRect(x, y, 3, 3);
  }

  // Center dashed road line
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fillRect(123, 20, 10, 96);
  ctx.fillRect(123, 148, 10, 96);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 10);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRightLaneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#2e2447';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(192, 132, 252, 0.22)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 236, 236);

  ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
  ctx.lineWidth = 7;
  for (const x of [64, 192]) {
    for (const y of [26, 90, 154, 218]) {
      ctx.beginPath();
      ctx.moveTo(x - 32, y);
      ctx.lineTo(x, y + 18);
      ctx.lineTo(x + 32, y);
      ctx.stroke();
    }
  }

  // Center dashed divider separating the two side-by-side choice sub-lanes
  ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
  ctx.fillRect(124, 18, 8, 92);
  ctx.fillRect(124, 146, 8, 92);

  ctx.fillStyle = '#a855f7';
  ctx.fillRect(0, 0, 10, 256);
  ctx.fillRect(246, 0, 10, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const tileTextureCache = new Map<number, THREE.CanvasTexture>();

export function getReinforcementTileTexture(value: number): THREE.CanvasTexture {
  const cached = tileTextureCache.get(value);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 160);
  if (value >= 4) {
    grad.addColorStop(0, '#fbbf24');
    grad.addColorStop(1, '#b45309');
  } else if (value === 3) {
    grad.addColorStop(0, '#c084fc');
    grad.addColorStop(1, '#7e22ce');
  } else if (value === 2) {
    grad.addColorStop(0, '#22c55e');
    grad.addColorStop(1, '#15803d');
  } else {
    grad.addColorStop(0, '#38bdf8');
    grad.addColorStop(1, '#0284c7');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 160);

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 240, 144);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 92px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 8;
  ctx.fillText(`+${value}`, 128, 86);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tileTextureCache.set(value, tex);
  return tex;
}

export interface DynamicLabelCanvas {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
}

export function createDynamicLabelCanvas(width = 256, height = 256): DynamicLabelCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, texture };
}

export function drawCrateFace(
  dlc: DynamicLabelCanvas,
  hp: number,
  maxHp: number,
  tag: string,
  title: string,
  rewardKind: 'weapon' | 'stat' | 'heal',
  isOverdrive: boolean,
  isFocused: boolean,
): void {
  const { ctx, canvas, texture } = dlc;
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));

  // Color-coded background by choice category
  const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
  if (rewardKind === 'heal') {
    bg.addColorStop(0, ratio < 0.35 ? '#15803d' : '#065f46');
    bg.addColorStop(1, '#022c22');
  } else if (rewardKind === 'stat') {
    bg.addColorStop(0, ratio < 0.35 ? '#b45309' : '#78350f');
    bg.addColorStop(1, '#451a03');
  } else if (isOverdrive) {
    bg.addColorStop(0, '#92400e');
    bg.addColorStop(1, '#451a03');
  } else {
    bg.addColorStop(0, ratio < 0.35 ? '#7f1d1d' : '#312e81');
    bg.addColorStop(1, ratio < 0.35 ? '#450a0a' : '#1e1b4b');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Outer metallic frame (bright glowing rim when player is locked onto this choice crate)
  const borderColor = isFocused
    ? '#fef08a'
    : rewardKind === 'heal'
      ? '#4ade80'
      : rewardKind === 'stat'
        ? '#f59e0b'
        : isOverdrive
          ? '#fbbf24'
          : '#a855f7';
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = isFocused ? 18 : 13;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

  // Top category pill
  const pillColor =
    rewardKind === 'heal'
      ? '#16a34a'
      : rewardKind === 'stat'
        ? '#d97706'
        : isOverdrive
          ? '#eab308'
          : '#7c3aed';
  ctx.fillStyle = pillColor;
  ctx.fillRect(46, 18, canvas.width - 92, 30);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 18px system-ui, "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, canvas.width / 2, 33);

  // Title banner
  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.fillRect(16, 52, canvas.width - 32, 38);
  ctx.fillStyle = rewardKind === 'heal' ? '#86efac' : '#fde047';
  const titleFontSize = title.length > 7 ? 20 : 24;
  ctx.font = `900 ${titleFontSize}px system-ui, "PingFang SC", sans-serif`;
  ctx.fillText(title, canvas.width / 2, 71);

  // Huge HP digits
  const hpText = `${Math.ceil(hp)}`;
  const hpFontSize = hpText.length >= 6 ? 56 : hpText.length === 5 ? 66 : hpText.length === 4 ? 76 : 86;
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${hpFontSize}px system-ui, sans-serif`;
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 10;
  ctx.fillText(hpText, canvas.width / 2, 145);
  ctx.shadowBlur = 0;

  // HP progress bar
  const barX = 26;
  const barY = 202;
  const barW = canvas.width - 52;
  const barH = 24;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(barX, barY, barW, barH);
  ctx.fillStyle =
    ratio < 0.35
      ? '#ef4444'
      : rewardKind === 'heal'
        ? '#4ade80'
        : rewardKind === 'stat'
          ? '#fbbf24'
          : '#38bdf8';
  ctx.fillRect(barX, barY, barW * ratio, barH);

  texture.needsUpdate = true;
}

export function drawBlockerFace(dlc: DynamicLabelCanvas, hp: number, maxHp: number): void {
  const { ctx, canvas, texture } = dlc;
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  ctx.fillStyle = '#7dd3fc';
  ctx.font = '900 22px system-ui, "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('打碎解锁增援', canvas.width / 2, 34);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 66px system-ui, sans-serif';
  ctx.fillText(`${Math.ceil(hp)}`, canvas.width / 2, 92);

  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(20, 132, canvas.width - 40, 16);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(20, 132, (canvas.width - 40) * ratio, 16);

  texture.needsUpdate = true;
}

export function drawEliteHpBar(
  dlc: DynamicLabelCanvas,
  hp: number,
  maxHp: number,
  isBoss: boolean,
): void {
  const { ctx, canvas, texture } = dlc;
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Rounded dark pill
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fillRect(6, 10, canvas.width - 12, canvas.height - 20);
  ctx.strokeStyle = isBoss ? '#fde047' : '#f97316';
  ctx.lineWidth = 5;
  ctx.strokeRect(6, 10, canvas.width - 12, canvas.height - 20);

  // Fill
  const pad = 12;
  const fillW = (canvas.width - pad * 2) * ratio;
  const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);
  grad.addColorStop(0, '#ef4444');
  grad.addColorStop(1, isBoss ? '#facc15' : '#f97316');
  ctx.fillStyle = grad;
  ctx.fillRect(pad, 16, fillW, canvas.height - 32);

  // Numeric readout
  const hpText = `${Math.ceil(hp)}`;
  const hpFont = hpText.length >= 6 ? 28 : 34;
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${hpFont}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 6;
  ctx.fillText(hpText, canvas.width / 2, canvas.height / 2 + 1);
  ctx.shadowBlur = 0;

  texture.needsUpdate = true;
}

const gateTextureCache = new Map<number, THREE.CanvasTexture>();

export function getMultiplierGateTexture(multiplier: 2 | 3): THREE.CanvasTexture {
  const cached = gateTextureCache.get(multiplier);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  const isGold = multiplier === 3;
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  if (isGold) {
    grad.addColorStop(0, 'rgba(250, 204, 21, 0.72)');
    grad.addColorStop(0.5, 'rgba(245, 158, 11, 0.44)');
    grad.addColorStop(1, 'rgba(234, 88, 12, 0.76)');
  } else {
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.72)');
    grad.addColorStop(0.5, 'rgba(14, 165, 233, 0.42)');
    grad.addColorStop(1, 'rgba(2, 132, 199, 0.76)');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Futuristic horizontal energy scanlines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  for (let y = 12; y < canvas.height; y += 16) {
    ctx.fillRect(10, y, canvas.width - 20, 4);
  }

  // Luminous frame
  ctx.strokeStyle = isGold ? '#fef08a' : '#bae6fd';
  ctx.lineWidth = 10;
  ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

  // Huge glowing ×2 / ×3 emblem
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 108px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = isGold ? '#f59e0b' : '#0284c7';
  ctx.shadowBlur = 18;
  ctx.fillText(`×${multiplier}`, canvas.width / 2, canvas.height / 2 + 4);
  ctx.shadowBlur = 0;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  gateTextureCache.set(multiplier, tex);
  return tex;
}
