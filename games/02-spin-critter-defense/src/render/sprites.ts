import { getPetTierSpec } from '../config/constants.ts';
import type { EnemyKind, LevelId, PetVariant, ResourceKind } from '../sim/types.ts';

export const SVG_NS = 'http://www.w3.org/2000/svg';
export const INK = '#2b2118';

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  children: SVGElement[] = [],
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  for (const child of children) {
    el.appendChild(child);
  }
  return el;
}

export function buildSharedDefs(): SVGDefsElement {
  const defs = svgEl('defs');

  // Subtle cartoon drop shadow for characters and castle
  const shadow = svgEl('filter', { id: 'toon-shadow', x: '-25%', y: '-25%', width: '150%', height: '150%' }, [
    svgEl('feDropShadow', {
      dx: 0,
      dy: 3,
      stdDeviation: 2,
      'flood-color': '#2b2118',
      'flood-opacity': '0.28',
    }),
  ]);
  defs.appendChild(shadow);

  // Soft golden glow for merge-ready slots & mutation aura
  const goldGlow = svgEl('filter', { id: 'gold-glow', x: '-35%', y: '-35%', width: '170%', height: '170%' }, [
    svgEl('feDropShadow', {
      dx: 0,
      dy: 0,
      stdDeviation: 4,
      'flood-color': '#fbbf24',
      'flood-opacity': '0.85',
    }),
  ]);
  defs.appendChild(goldGlow);

  // Crystal gradient
  const crystalGrad = svgEl('linearGradient', { id: 'grad-crystal', x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, [
    svgEl('stop', { offset: '0%', 'stop-color': '#e0faff' }),
    svgEl('stop', { offset: '45%', 'stop-color': '#38bdf8' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#1d4ed8' }),
  ]);
  defs.appendChild(crystalGrad);

  // Jade blade gradient
  const jadeGrad = svgEl('linearGradient', { id: 'grad-jade', x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, [
    svgEl('stop', { offset: '0%', 'stop-color': '#a7f3d0' }),
    svgEl('stop', { offset: '55%', 'stop-color': '#10b981' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#047857' }),
  ]);
  defs.appendChild(jadeGrad);

  // Magma mutation gradient
  const magmaGrad = svgEl('linearGradient', { id: 'grad-magma', x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, [
    svgEl('stop', { offset: '0%', 'stop-color': '#fef08a' }),
    svgEl('stop', { offset: '45%', 'stop-color': '#f97316' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#dc2626' }),
  ]);
  defs.appendChild(magmaGrad);

  // Sword steel gradient
  const steelGrad = svgEl('linearGradient', { id: 'grad-steel', x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, [
    svgEl('stop', { offset: '0%', 'stop-color': '#f8fafc' }),
    svgEl('stop', { offset: '55%', 'stop-color': '#93c5fd' }),
    svgEl('stop', { offset: '100%', 'stop-color': '#3b82f6' }),
  ]);
  defs.appendChild(steelGrad);

  return defs;
}

/**
 * Builds the hand-drawn pet body (center) + rotating blade ring (<g>) separately
 * so the renderer only updates rotation transform per frame.
 */
export function buildPetGraphic(
  tier: number,
  variant: PetVariant,
): { body: SVGGElement; blades: SVGGElement } {
  const spec = getPetTierSpec(tier, variant);
  const body = svgEl('g', { filter: 'url(#toon-shadow)' });
  const blades = svgEl('g');

  // Subtle range ring indicator on blades group
  blades.appendChild(
    svgEl('circle', {
      cx: 0,
      cy: 0,
      r: spec.orbitRadius,
      fill: 'none',
      stroke: variant === 'mutation' ? 'rgba(249,115,22,0.22)' : tier >= 4 ? 'rgba(56,189,248,0.2)' : 'rgba(43,33,24,0.1)',
      'stroke-width': tier >= 4 ? 2 : 1.5,
      'stroke-dasharray': '5 6',
    }),
  );

  // Build blades evenly around the circle
  for (let i = 0; i < spec.bladeCount; i += 1) {
    const deg = (i * 360) / spec.bladeCount;
    const arm = svgEl('g', { transform: `rotate(${deg})` });
    const r = spec.orbitRadius;

    if (tier === 1) {
      // Tier 1: Scallion stalk (大葱)
      arm.appendChild(
        svgEl('path', {
          d: `M 24 0 Q ${r * 0.55} -16 ${r - 6} -6`,
          fill: 'none',
          stroke: 'rgba(74, 222, 128, 0.45)',
          'stroke-width': 6,
          'stroke-linecap': 'round',
        }),
      );
      arm.appendChild(
        svgEl('path', {
          d: `M 22 -5 L ${r * 0.45} -6 L ${r} -9 L ${r - 4} 0 L ${r} 9 L ${r * 0.45} 6 L 22 5 Z`,
          fill: '#4ade80',
          stroke: INK,
          'stroke-width': 2.5,
          'stroke-linejoin': 'round',
        }),
      );
      // White bulb base of scallion
      arm.appendChild(
        svgEl('rect', {
          x: 20,
          y: -5.5,
          width: 22,
          height: 11,
          rx: 5,
          fill: '#f8fafc',
          stroke: INK,
          'stroke-width': 2.4,
        }),
      );
      arm.appendChild(
        svgEl('line', { x1: 42, y1: -3, x2: r - 10, y2: -3, stroke: '#bbf7d0', 'stroke-width': 2, 'stroke-linecap': 'round' }),
      );
    } else if (tier === 2) {
      // Tier 2: Curved dual leaf blades (双叶刃)
      arm.appendChild(
        svgEl('path', {
          d: `M ${r - 18} -24 A ${r} ${r} 0 0 1 ${r + 2} 10`,
          fill: 'none',
          stroke: 'rgba(52, 211, 153, 0.45)',
          'stroke-width': 5,
          'stroke-linecap': 'round',
        }),
      );
      arm.appendChild(
        svgEl('path', {
          d: `M 22 -3 Q ${r * 0.65} -15 ${r + 2} 0 Q ${r * 0.65} 12 22 4 Z`,
          fill: 'url(#grad-jade)',
          stroke: INK,
          'stroke-width': 2.6,
          'stroke-linejoin': 'round',
        }),
      );
      arm.appendChild(
        svgEl('path', {
          d: `M 28 0 Q ${r * 0.6} -4 ${r - 12} 0`,
          fill: 'none',
          stroke: '#ecfdf5',
          'stroke-width': 2,
          'stroke-linecap': 'round',
        }),
      );
    } else if (tier === 3) {
      // Tier 3: Tri-star golden shurikens (三连星镖)
      const cx = r - 8;
      arm.appendChild(
        svgEl('line', {
          x1: 24,
          y1: 0,
          x2: cx - 10,
          y2: 0,
          stroke: 'rgba(251, 191, 36, 0.5)',
          'stroke-width': 3.5,
          'stroke-dasharray': '5 4',
        }),
      );
      arm.appendChild(
        svgEl('path', {
          d: `M ${cx} -18 L ${cx + 5} -5 L ${cx + 18} 0 L ${cx + 5} 5 L ${cx} 18 L ${cx - 5} 5 L ${cx - 18} 0 L ${cx - 5} -5 Z`,
          fill: '#fbbf24',
          stroke: INK,
          'stroke-width': 2.6,
          'stroke-linejoin': 'round',
        }),
      );
      arm.appendChild(
        svgEl('circle', { cx, cy: 0, r: 4.5, fill: '#fffbeb', stroke: INK, 'stroke-width': 2 }),
      );
    } else if (tier === 4) {
      // Tier 4: Quad greatswords + sword aura (四巨剑+剑气)
      arm.appendChild(
        svgEl('path', {
          d: `M ${r - 12} -34 A ${r + 4} ${r + 4} 0 0 1 ${r + 4} 8`,
          fill: 'none',
          stroke: 'rgba(96, 165, 250, 0.58)',
          'stroke-width': 7,
          'stroke-linecap': 'round',
        }),
      );
      // Crossguard
      arm.appendChild(
        svgEl('rect', {
          x: 24,
          y: -11,
          width: 7,
          height: 22,
          rx: 3,
          fill: '#f59e0b',
          stroke: INK,
          'stroke-width': 2.4,
        }),
      );
      // Greatsword blade
      arm.appendChild(
        svgEl('path', {
          d: `M 31 -7 L ${r - 14} -9 L ${r + 4} 0 L ${r - 14} 9 L 31 7 Z`,
          fill: 'url(#grad-steel)',
          stroke: INK,
          'stroke-width': 2.6,
          'stroke-linejoin': 'round',
        }),
      );
      arm.appendChild(
        svgEl('line', { x1: 35, y1: 0, x2: r - 12, y2: 0, stroke: '#ffffff', 'stroke-width': 2.2, 'stroke-linecap': 'round' }),
      );
    } else if (variant === 'mutation') {
      // Tier 5+ Mutation: Molten meteor fang-blades + fire trail (陨炎暴龙)
      arm.appendChild(
        svgEl('path', {
          d: `M ${r - 18} -38 A ${r + 6} ${r + 6} 0 0 1 ${r + 6} 10`,
          fill: 'none',
          stroke: 'rgba(249, 115, 22, 0.65)',
          'stroke-width': 9,
          'stroke-linecap': 'round',
        }),
      );
      arm.appendChild(
        svgEl('path', {
          d: `M 28 -8 L ${r * 0.6} -13 L ${r - 14} -7 L ${r + 8} 0 L ${r - 14} 11 L ${r * 0.55} 8 L 28 8 Z`,
          fill: 'url(#grad-magma)',
          stroke: INK,
          'stroke-width': 2.8,
          'stroke-linejoin': 'round',
        }),
      );
      arm.appendChild(
        svgEl('circle', { cx: r - 18, cy: 0, r: 5, fill: '#fef9c3', stroke: '#ea580c', 'stroke-width': 1.8 }),
      );
    } else {
      // Tier 5+ Safe: Radiant Jade Spirit Blades (翡翠巨灵)
      arm.appendChild(
        svgEl('path', {
          d: `M ${r - 16} -36 A ${r + 4} ${r + 4} 0 0 1 ${r + 5} 10`,
          fill: 'none',
          stroke: 'rgba(16, 185, 129, 0.58)',
          'stroke-width': 8,
          'stroke-linecap': 'round',
        }),
      );
      arm.appendChild(
        svgEl('path', {
          d: `M 28 -5 L ${r * 0.65} -12 L ${r + 6} 0 L ${r * 0.65} 12 L 28 5 Z`,
          fill: 'url(#grad-jade)',
          stroke: INK,
          'stroke-width': 2.8,
          'stroke-linejoin': 'round',
        }),
      );
      arm.appendChild(
        svgEl('polygon', {
          points: `${r * 0.58},0 ${r * 0.72},-4.5 ${r * 0.86},0 ${r * 0.72},4.5`,
          fill: '#fef08a',
          stroke: INK,
          'stroke-width': 1.6,
        }),
      );
    }

    blades.appendChild(arm);
  }

  // Build expressive character body
  if (tier === 1) {
    // 葱猫 (Scallion Cat)
    body.appendChild(svgEl('polygon', { points: '-17,-12 -21,-28 -6,-19', fill: '#fde68a', stroke: INK, 'stroke-width': 2.8, 'stroke-linejoin': 'round' }));
    body.appendChild(svgEl('polygon', { points: '17,-12 21,-28 6,-19', fill: '#fde68a', stroke: INK, 'stroke-width': 2.8, 'stroke-linejoin': 'round' }));
    body.appendChild(svgEl('polygon', { points: '-15,-14 -17,-23 -9,-18', fill: '#fda4af' }));
    body.appendChild(svgEl('polygon', { points: '15,-14 17,-23 9,-18', fill: '#fda4af' }));
    body.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 21, fill: '#fef3c7', stroke: INK, 'stroke-width': 3 }));
    // Forehead stripes
    body.appendChild(svgEl('path', { d: 'M -5 -19 L -3 -12 M 0 -20 L 0 -11 M 5 -19 L 3 -12', stroke: '#f59e0b', 'stroke-width': 2.4, 'stroke-linecap': 'round' }));
    // Cute determined eyes & rosy cheeks
    body.appendChild(svgEl('circle', { cx: -7.5, cy: -1, r: 3.3, fill: INK }));
    body.appendChild(svgEl('circle', { cx: 7.5, cy: -1, r: 3.3, fill: INK }));
    body.appendChild(svgEl('circle', { cx: -6.5, cy: -2.2, r: 1.1, fill: '#fff' }));
    body.appendChild(svgEl('circle', { cx: 8.5, cy: -2.2, r: 1.1, fill: '#fff' }));
    body.appendChild(svgEl('ellipse', { cx: -13, cy: 5, rx: 3.5, ry: 2, fill: '#fda4af', opacity: 0.8 }));
    body.appendChild(svgEl('ellipse', { cx: 13, cy: 5, rx: 3.5, ry: 2, fill: '#fda4af', opacity: 0.8 }));
    body.appendChild(svgEl('path', { d: 'M -3 5 Q 0 8 3 5', fill: 'none', stroke: INK, 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
  } else if (tier === 2) {
    // 双刃猫 (Twin-Blade Cat)
    body.appendChild(svgEl('polygon', { points: '-18,-12 -22,-30 -6,-20', fill: '#a7f3d0', stroke: INK, 'stroke-width': 2.8, 'stroke-linejoin': 'round' }));
    body.appendChild(svgEl('polygon', { points: '18,-12 22,-30 6,-20', fill: '#a7f3d0', stroke: INK, 'stroke-width': 2.8, 'stroke-linejoin': 'round' }));
    body.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 22, fill: '#ecfdf5', stroke: INK, 'stroke-width': 3 }));
    // Mint ninja headband
    body.appendChild(svgEl('path', { d: 'M -21 -6 Q 0 -13 21 -6 L 20 -13 Q 0 -19 -20 -13 Z', fill: '#10b981', stroke: INK, 'stroke-width': 2.4 }));
    body.appendChild(svgEl('circle', { cx: 0, cy: -12, r: 4, fill: '#fef08a', stroke: INK, 'stroke-width': 1.8 }));
    // Sharp eyes
    body.appendChild(svgEl('path', { d: 'M -12 -1 L -5 1 L -10 4 Z', fill: INK }));
    body.appendChild(svgEl('path', { d: 'M 12 -1 L 5 1 L 10 4 Z', fill: INK }));
    body.appendChild(svgEl('path', { d: 'M -4 7 Q 0 10 4 7', fill: 'none', stroke: INK, 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
  } else if (tier === 3) {
    // 三镖狸 (Tri-Star Tanuki)
    body.appendChild(svgEl('circle', { cx: -15, cy: -18, r: 8, fill: '#b45309', stroke: INK, 'stroke-width': 2.8 }));
    body.appendChild(svgEl('circle', { cx: 15, cy: -18, r: 8, fill: '#b45309', stroke: INK, 'stroke-width': 2.8 }));
    body.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 23, fill: '#d97706', stroke: INK, 'stroke-width': 3 }));
    // Tanuki eye mask
    body.appendChild(svgEl('ellipse', { cx: -8, cy: -1, rx: 8, ry: 6, fill: '#451a03' }));
    body.appendChild(svgEl('ellipse', { cx: 8, cy: -1, rx: 8, ry: 6, fill: '#451a03' }));
    body.appendChild(svgEl('circle', { cx: -8, cy: -1, r: 2.8, fill: '#fef08a' }));
    body.appendChild(svgEl('circle', { cx: 8, cy: -1, r: 2.8, fill: '#fef08a' }));
    // Cream muzzle + leaf charm
    body.appendChild(svgEl('ellipse', { cx: 0, cy: 9, rx: 10, ry: 6.5, fill: '#fef3c7', stroke: INK, 'stroke-width': 2 }));
    body.appendChild(svgEl('circle', { cx: 0, cy: 7, r: 2.8, fill: INK }));
    body.appendChild(svgEl('path', { d: 'M 0 -22 Q 7 -30 12 -22 Q 5 -17 0 -22 Z', fill: '#4ade80', stroke: INK, 'stroke-width': 2 }));
  } else if (tier === 4) {
    // 四刃剑兽 (Quad-Blade Beast)
    // Spiky golden lion mane
    body.appendChild(
      svgEl('polygon', {
        points: '0,-31 8,-23 20,-26 19,-14 30,-10 23,0 30,10 19,14 20,26 8,23 0,31 -8,23 -20,26 -19,14 -30,10 -23,0 -30,-10 -19,-14 -20,-26 -8,-23',
        fill: '#f59e0b',
        stroke: INK,
        'stroke-width': 2.8,
        'stroke-linejoin': 'round',
      }),
    );
    body.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 20, fill: '#4f46e5', stroke: INK, 'stroke-width': 2.8 }));
    // Glowing fierce eyes
    body.appendChild(svgEl('polygon', { points: '-12,-4 -4,-1 -10,3', fill: '#fef08a' }));
    body.appendChild(svgEl('polygon', { points: '12,-4 4,-1 10,3', fill: '#fef08a' }));
    // Crown gem
    body.appendChild(svgEl('polygon', { points: '0,-16 5,-10 0,-5 -5,-10', fill: '#38bdf8', stroke: INK, 'stroke-width': 1.8 }));
    body.appendChild(svgEl('path', { d: 'M -6 8 L -3 11 L 0 8 L 3 11 L 6 8', fill: 'none', stroke: '#fef3c7', 'stroke-width': 2.3, 'stroke-linecap': 'round' }));
  } else if (variant === 'mutation') {
    // 陨炎暴龙 (Meteor Rex)
    body.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 29, fill: 'rgba(249,115,22,0.22)' }));
    // Volcanic horns
    body.appendChild(svgEl('polygon', { points: '-14,-16 -26,-34 -6,-23', fill: '#fbbf24', stroke: INK, 'stroke-width': 2.8, 'stroke-linejoin': 'round' }));
    body.appendChild(svgEl('polygon', { points: '14,-16 26,-34 6,-23', fill: '#fbbf24', stroke: INK, 'stroke-width': 2.8, 'stroke-linejoin': 'round' }));
    body.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 25, fill: '#dc2626', stroke: INK, 'stroke-width': 3.2 }));
    // Glowing magma brow & jaw
    body.appendChild(svgEl('path', { d: 'M -16 8 Q 0 21 16 8 L 13 15 Q 0 24 -13 15 Z', fill: '#fde047', stroke: INK, 'stroke-width': 2.2 }));
    body.appendChild(svgEl('polygon', { points: '-14,-5 -4,-1 -12,4', fill: '#fef08a', stroke: INK, 'stroke-width': 1.4 }));
    body.appendChild(svgEl('polygon', { points: '14,-5 4,-1 12,4', fill: '#fef08a', stroke: INK, 'stroke-width': 1.4 }));
    // Fangs
    body.appendChild(svgEl('polygon', { points: '-8,9 -5,15 -2,9', fill: '#ffffff', stroke: INK, 'stroke-width': 1.5 }));
    body.appendChild(svgEl('polygon', { points: '8,9 5,15 2,9', fill: '#ffffff', stroke: INK, 'stroke-width': 1.5 }));
  } else {
    // 翡翠巨灵 (Jade Golem)
    body.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 29, fill: 'rgba(16,185,129,0.2)', stroke: '#6ee7b7', 'stroke-width': 2, 'stroke-dasharray': '6 4' }));
    body.appendChild(
      svgEl('polygon', {
        points: '0,-28 22,-14 22,14 0,28 -22,14 -22,-14',
        fill: '#10b981',
        stroke: INK,
        'stroke-width': 3.2,
        'stroke-linejoin': 'round',
      }),
    );
    body.appendChild(
      svgEl('polygon', {
        points: '0,-18 13,-8 13,8 0,18 -13,8 -13,-8',
        fill: '#a7f3d0',
        stroke: INK,
        'stroke-width': 2,
      }),
    );
    // Serene golden eyes & rune diamond
    body.appendChild(svgEl('ellipse', { cx: -7, cy: -2, rx: 3.6, ry: 2.6, fill: '#fef08a', stroke: INK, 'stroke-width': 1.6 }));
    body.appendChild(svgEl('ellipse', { cx: 7, cy: -2, rx: 3.6, ry: 2.6, fill: '#fef08a', stroke: INK, 'stroke-width': 1.6 }));
    body.appendChild(svgEl('polygon', { points: '0,4 5,10 0,15 -5,10', fill: '#fbbf24', stroke: INK, 'stroke-width': 1.6 }));
  }

  // Tier pill badge
  const badgeBg =
    variant === 'mutation' ? '#ef4444' : variant === 'safe' ? '#059669' : tier === 4 ? '#4f46e5' : '#2b2118';
  const badgeText = variant === 'mutation' ? `T${tier}★` : `T${tier}`;
  body.appendChild(
    svgEl('rect', {
      x: -15,
      y: 15,
      width: 30,
      height: 15,
      rx: 7,
      fill: badgeBg,
      stroke: '#fff7ed',
      'stroke-width': 1.8,
    }),
  );
  const label = svgEl('text', {
    x: 0,
    y: 25.5,
    'text-anchor': 'middle',
    fill: '#ffffff',
    'font-size': 10,
    'font-weight': 800,
    'font-family': 'system-ui, sans-serif',
  });
  label.textContent = badgeText;
  body.appendChild(label);

  return { body, blades };
}

export function buildEnemyGraphic(kind: EnemyKind, levelId: LevelId): SVGGElement {
  const g = svgEl('g', { filter: 'url(#toon-shadow)' });

  if (kind === 'grunt') {
    const fill = levelId === 1 ? '#86efac' : levelId === 2 ? '#fdba74' : '#7dd3fc';
    g.appendChild(
      svgEl('path', {
        d: 'M -15 8 Q -17 -14 0 -15 Q 17 -14 15 8 Q 0 14 -15 8 Z',
        fill,
        stroke: INK,
        'stroke-width': 2.8,
        'stroke-linejoin': 'round',
      }),
    );
    g.appendChild(svgEl('ellipse', { cx: -5, cy: -8, rx: 4, ry: 2, fill: '#ffffff', opacity: 0.7 }));
    g.appendChild(svgEl('circle', { cx: -5.5, cy: -1, r: 2.6, fill: INK }));
    g.appendChild(svgEl('circle', { cx: 5.5, cy: -1, r: 2.6, fill: INK }));
    g.appendChild(svgEl('path', { d: 'M -9 -6 L -3 -4 M 9 -6 L 3 -4', stroke: INK, 'stroke-width': 2, 'stroke-linecap': 'round' }));
    g.appendChild(svgEl('path', { d: 'M -4 5 Q 0 2 4 5', fill: 'none', stroke: INK, 'stroke-width': 2, 'stroke-linecap': 'round' }));
  } else if (kind === 'runner') {
    const fill = levelId === 1 ? '#f8fafc' : levelId === 2 ? '#fde68a' : '#bae6fd';
    // Swept-back bunny ears
    g.appendChild(svgEl('ellipse', { cx: -10, cy: -15, rx: 4.5, ry: 10, transform: 'rotate(-28 -10 -15)', fill, stroke: INK, 'stroke-width': 2.5 }));
    g.appendChild(svgEl('ellipse', { cx: -2, cy: -16, rx: 4.5, ry: 10, transform: 'rotate(-16 -2 -16)', fill, stroke: INK, 'stroke-width': 2.5 }));
    g.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 13.5, fill, stroke: INK, 'stroke-width': 2.8 }));
    // Racing red scarf
    g.appendChild(svgEl('path', { d: 'M -12 5 Q 0 11 12 5 L 18 11 L 8 13 Q 0 14 -12 9 Z', fill: '#ef4444', stroke: INK, 'stroke-width': 2 }));
    g.appendChild(svgEl('circle', { cx: 4, cy: -2, r: 2.4, fill: INK }));
    g.appendChild(svgEl('circle', { cx: -4, cy: -2, r: 2.4, fill: INK }));
  } else if (kind === 'shield') {
    const bodyFill = levelId === 2 ? '#b45309' : '#64748b';
    g.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 17, fill: bodyFill, stroke: INK, 'stroke-width': 3 }));
    // Big armored iron shield in front
    g.appendChild(
      svgEl('path', {
        d: 'M -13 -10 L 13 -10 L 15 4 Q 0 18 -15 4 Z',
        fill: '#cbd5e1',
        stroke: INK,
        'stroke-width': 2.8,
        'stroke-linejoin': 'round',
      }),
    );
    g.appendChild(svgEl('path', { d: 'M 0 -9 L 0 11 M -11 -1 L 11 -1', stroke: '#475569', 'stroke-width': 2.4 }));
    g.appendChild(svgEl('circle', { cx: 0, cy: -1, r: 3.5, fill: '#f59e0b', stroke: INK, 'stroke-width': 1.8 }));
  } else if (kind === 'elite') {
    // Horned brute
    g.appendChild(svgEl('polygon', { points: '-14,-12 -24,-26 -6,-18', fill: '#fef08a', stroke: INK, 'stroke-width': 2.6, 'stroke-linejoin': 'round' }));
    g.appendChild(svgEl('polygon', { points: '14,-12 24,-26 6,-18', fill: '#fef08a', stroke: INK, 'stroke-width': 2.6, 'stroke-linejoin': 'round' }));
    g.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 20, fill: '#9333ea', stroke: INK, 'stroke-width': 3.2 }));
    g.appendChild(svgEl('polygon', { points: '-11,-4 -3,-1 -10,3', fill: '#fde047' }));
    g.appendChild(svgEl('polygon', { points: '11,-4 3,-1 10,3', fill: '#fde047' }));
    g.appendChild(svgEl('path', { d: 'M -8 8 L -4 5 L 0 8 L 4 5 L 8 8', fill: 'none', stroke: '#ffffff', 'stroke-width': 2.4, 'stroke-linecap': 'round' }));
  } else {
    // Level-specific Bosses
    if (levelId === 1) {
      // 雪怪领主 (Yeti Lord)
      g.appendChild(svgEl('polygon', { points: '-18,-18 -30,-38 -6,-26', fill: '#38bdf8', stroke: INK, 'stroke-width': 3, 'stroke-linejoin': 'round' }));
      g.appendChild(svgEl('polygon', { points: '18,-18 30,-38 6,-26', fill: '#38bdf8', stroke: INK, 'stroke-width': 3, 'stroke-linejoin': 'round' }));
      g.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 28, fill: '#f1f5f9', stroke: INK, 'stroke-width': 3.4 }));
      g.appendChild(svgEl('path', { d: 'M -22 4 Q 0 28 22 4 L 16 20 L 0 28 L -16 20 Z', fill: '#bae6fd', stroke: INK, 'stroke-width': 2.4 }));
      g.appendChild(svgEl('circle', { cx: -9, cy: -5, r: 4, fill: '#ef4444', stroke: INK, 'stroke-width': 1.5 }));
      g.appendChild(svgEl('circle', { cx: 9, cy: -5, r: 4, fill: '#ef4444', stroke: INK, 'stroke-width': 1.5 }));
      // Boss golden crown
      g.appendChild(svgEl('polygon', { points: '-12,-24 -8,-36 0,-28 8,-36 12,-24', fill: '#fbbf24', stroke: INK, 'stroke-width': 2.4, 'stroke-linejoin': 'round' }));
    } else if (levelId === 2) {
      // 攻城重甲傀儡 (Siege Armor Golem)
      g.appendChild(svgEl('rect', { x: -29, y: -26, width: 58, height: 52, rx: 14, fill: '#78350f', stroke: INK, 'stroke-width': 3.4 }));
      g.appendChild(svgEl('rect', { x: -21, y: -18, width: 42, height: 36, rx: 9, fill: '#d97706', stroke: INK, 'stroke-width': 2.6 }));
      // Glowing molten furnace core
      g.appendChild(svgEl('circle', { cx: 0, cy: 5, r: 9, fill: '#fef08a', stroke: '#ea580c', 'stroke-width': 3 }));
      g.appendChild(svgEl('rect', { x: -13, y: -11, width: 9, height: 5, rx: 2, fill: '#fef08a', stroke: INK, 'stroke-width': 1.6 }));
      g.appendChild(svgEl('rect', { x: 4, y: -11, width: 9, height: 5, rx: 2, fill: '#fef08a', stroke: INK, 'stroke-width': 1.6 }));
      g.appendChild(svgEl('polygon', { points: '-12,-26 -6,-37 0,-29 6,-37 12,-26', fill: '#fbbf24', stroke: INK, 'stroke-width': 2.4 }));
    } else {
      // 冰霜巨龙 (Frost Dragon)
      // Glacier wings
      g.appendChild(svgEl('polygon', { points: '-20,-4 -42,-22 -36,12 -18,12', fill: '#38bdf8', stroke: INK, 'stroke-width': 2.8, 'stroke-linejoin': 'round' }));
      g.appendChild(svgEl('polygon', { points: '20,-4 42,-22 36,12 18,12', fill: '#38bdf8', stroke: INK, 'stroke-width': 2.8, 'stroke-linejoin': 'round' }));
      g.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 27, fill: '#0284c7', stroke: INK, 'stroke-width': 3.4 }));
      g.appendChild(svgEl('polygon', { points: '-14,-20 -24,-38 -4,-25', fill: '#e0f2fe', stroke: INK, 'stroke-width': 2.6 }));
      g.appendChild(svgEl('polygon', { points: '14,-20 24,-38 4,-25', fill: '#e0f2fe', stroke: INK, 'stroke-width': 2.6 }));
      g.appendChild(svgEl('polygon', { points: '-12,-4 -3,0 -11,5', fill: '#fef08a', stroke: INK, 'stroke-width': 1.5 }));
      g.appendChild(svgEl('polygon', { points: '12,-4 3,0 11,5', fill: '#fef08a', stroke: INK, 'stroke-width': 1.5 }));
      g.appendChild(svgEl('polygon', { points: '0,-15 6,-8 0,-1 -6,-8', fill: '#67e8f9', stroke: INK, 'stroke-width': 1.8 }));
    }
  }

  return g;
}

export function buildResourceGraphic(
  kind: ResourceKind,
  radius: number,
): { root: SVGGElement; crack1?: SVGPathElement; crack2?: SVGPathElement } {
  const root = svgEl('g', { filter: 'url(#toon-shadow)' });

  if (kind === 'egg') {
    root.appendChild(
      svgEl('path', {
        d: 'M 0 -19 C 12 -19 16 -4 15 7 C 14 16 7 19 0 19 C -7 19 -14 16 -15 7 C -16 -4 -12 -19 0 -19 Z',
        fill: '#fffbeb',
        stroke: INK,
        'stroke-width': 2.8,
      }),
    );
    // Cute pastel spots
    root.appendChild(svgEl('circle', { cx: -6, cy: -4, r: 3.8, fill: '#86efac' }));
    root.appendChild(svgEl('circle', { cx: 6, cy: 5, r: 4.2, fill: '#fde047' }));
    root.appendChild(svgEl('circle', { cx: 5, cy: -9, r: 2.5, fill: '#fda4af' }));
    root.appendChild(svgEl('ellipse', { cx: -5, cy: -12, rx: 3, ry: 1.5, transform: 'rotate(-25 -5 -12)', fill: '#ffffff', opacity: 0.9 }));

    // Progressive crack overlays toggled by HP ratio
    const crack1 = svgEl('path', {
      d: 'M -8 -2 L -2 2 L 3 -3 L 9 1',
      fill: 'none',
      stroke: INK,
      'stroke-width': 2.4,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      opacity: 0,
    });
    const crack2 = svgEl('path', {
      d: 'M -2 2 L -4 10 L 3 13 M 3 -3 L 6 -12',
      fill: 'none',
      stroke: INK,
      'stroke-width': 2.4,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      opacity: 0,
    });
    root.appendChild(crack1);
    root.appendChild(crack2);
    return { root, crack1, crack2 };
  }

  // Sparkling Blue Crystal (闪光蓝水晶)
  const scale = radius >= 18 ? 1.18 : 0.95;
  const cluster = svgEl('g', { transform: `scale(${scale})` });
  cluster.appendChild(
    svgEl('polygon', {
      points: '-12,12 -15,-3 -6,-14 0,12',
      fill: '#38bdf8',
      stroke: INK,
      'stroke-width': 2.5,
      'stroke-linejoin': 'round',
    }),
  );
  cluster.appendChild(
    svgEl('polygon', {
      points: '0,13 6,-13 15,-2 11,13',
      fill: '#0284c7',
      stroke: INK,
      'stroke-width': 2.5,
      'stroke-linejoin': 'round',
    }),
  );
  cluster.appendChild(
    svgEl('polygon', {
      points: '-8,14 -6,-8 0,-19 7,-8 8,14',
      fill: 'url(#grad-crystal)',
      stroke: INK,
      'stroke-width': 2.7,
      'stroke-linejoin': 'round',
    }),
  );
  // Sparkle glint
  cluster.appendChild(
    svgEl('path', {
      d: 'M 0 -13 L 1.5 -8.5 L 6 -7 L 1.5 -5.5 L 0 -1 L -1.5 -5.5 L -6 -7 L -1.5 -8.5 Z',
      fill: '#ffffff',
    }),
  );
  root.appendChild(cluster);
  return { root };
}

export function buildCarrotCastle(x: number, y: number): SVGGElement {
  const g = svgEl('g', { transform: `translate(${x}, ${y})`, filter: 'url(#toon-shadow)' });

  // Cozy stone plinth
  g.appendChild(svgEl('ellipse', { cx: 0, cy: 20, rx: 36, ry: 14, fill: '#94a3b8', stroke: INK, 'stroke-width': 3 }));

  // Leafy carrot crown
  g.appendChild(svgEl('path', { d: 'M -4 -30 Q -18 -54 -6 -48 Q 0 -38 0 -30', fill: '#22c55e', stroke: INK, 'stroke-width': 2.8, 'stroke-linejoin': 'round' }));
  g.appendChild(svgEl('path', { d: 'M 4 -30 Q 18 -54 6 -48 Q 0 -38 0 -30', fill: '#4ade80', stroke: INK, 'stroke-width': 2.8, 'stroke-linejoin': 'round' }));
  g.appendChild(svgEl('path', { d: 'M 0 -32 Q 0 -58 0 -32', fill: 'none', stroke: '#16a34a', 'stroke-width': 6, 'stroke-linecap': 'round' }));

  // Plump orange carrot fortress body
  g.appendChild(
    svgEl('path', {
      d: 'M -24 -22 Q 0 -34 24 -22 L 28 18 Q 0 26 -28 18 Z',
      fill: '#f97316',
      stroke: INK,
      'stroke-width': 3.2,
      'stroke-linejoin': 'round',
    }),
  );
  // Battlements rim
  g.appendChild(
    svgEl('path', {
      d: 'M -26 -22 L -26 -30 L -15 -30 L -15 -23 L -6 -23 L -6 -31 L 6 -31 L 6 -23 L 15 -23 L 15 -30 L 26 -30 L 26 -22 Z',
      fill: '#fb923c',
      stroke: INK,
      'stroke-width': 2.6,
      'stroke-linejoin': 'round',
    }),
  );
  // Carrot texture ribs
  g.appendChild(svgEl('path', { d: 'M -18 -8 L -8 -8 M 10 -12 L 19 -12 M 12 2 L 21 2', stroke: '#c2410c', 'stroke-width': 2.5, 'stroke-linecap': 'round' }));
  // Wooden arched gate
  g.appendChild(
    svgEl('path', {
      d: 'M -10 20 L -10 4 A 10 10 0 0 1 10 4 L 10 20 Z',
      fill: '#78350f',
      stroke: INK,
      'stroke-width': 2.8,
    }),
  );
  g.appendChild(svgEl('circle', { cx: 5, cy: 11, r: 2, fill: '#fbbf24' }));

  return g;
}

export function buildSawtoothSpikes(x: number, y: number): { root: SVGGElement; blade: SVGGElement } {
  const root = svgEl('g', { transform: `translate(${x}, ${y})` });
  // Hazard housing ring
  root.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 24, fill: '#991b1b', stroke: INK, 'stroke-width': 2.8 }));
  root.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 20, fill: '#fbbf24', stroke: INK, 'stroke-width': 2, 'stroke-dasharray': '7 5' }));

  const blade = svgEl('g');
  const teeth = 10;
  const pts: string[] = [];
  for (let i = 0; i < teeth * 2; i += 1) {
    const angle = (i * Math.PI) / teeth;
    const rad = i % 2 === 0 ? 22 : 13;
    pts.push(`${(Math.cos(angle) * rad).toFixed(1)},${(Math.sin(angle) * rad).toFixed(1)}`);
  }
  blade.appendChild(
    svgEl('polygon', {
      points: pts.join(' '),
      fill: '#e2e8f0',
      stroke: INK,
      'stroke-width': 2.4,
      'stroke-linejoin': 'round',
    }),
  );
  blade.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 7, fill: '#ef4444', stroke: INK, 'stroke-width': 2.2 }));
  blade.appendChild(svgEl('circle', { cx: 0, cy: 0, r: 2.5, fill: '#fef08a' }));
  root.appendChild(blade);

  return { root, blade };
}
