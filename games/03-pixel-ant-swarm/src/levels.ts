import type { AntJar, ColorId, LevelDef } from './types.ts';

export const LEVELS: LevelDef[] = [
  {
    id: 1,
    name: '粉猪家族',
    subtitle: '致敬原版广告 · 四色入门',
    seed: 101,
    linkPairs: 0,
    jarMin: 10,
    jarMax: 30,
    parSeconds: 55,
    legend: {
      K: 'black',
      P: 'purple',
      M: 'magenta',
      S: 'pink',
    },
    art: [
      '..........KKKKKK....',
      '.........KSSMMSSK...',
      '.........KSKSSKSK...',
      '....KKKK.KSSSSSSK...',
      '...KSSSSKKPPPPPPK...',
      '..KSSMMSSSSSSSSSSK..',
      '.KSSMMMMSSSSSSSSSSK.',
      '.KSMKMKMSSSSSSSSSSK.',
      '.KSSMMMMSSSSSSSSSSK.',
      '.KSSSSSSSSSSSSSSSK..',
      '..KSSSSSSSSKKKKKK...',
      '...KPPPPPPKSSMMSSK..',
      '....KPPPPKSSKSSKSK..',
      '....KP..PKSSSSSSSSK.',
      '....KK..KK.KPPPPPK..',
      '............KK.KK...',
    ],
  },
  {
    id: 2,
    name: '元气柴犬',
    subtitle: '引入连体双盒 · 暖色层次',
    seed: 202,
    linkPairs: 2,
    jarMin: 12,
    jarMax: 32,
    parSeconds: 65,
    legend: {
      K: 'black',
      A: 'amber',
      W: 'cream',
      R: 'coral',
    },
    art: [
      '..KKK..........KKK..',
      '.KAAAK........KAAAK.',
      '.KAAWAK..KK..KAWAAK.',
      '.KAAAAKKKKKKKKAAAAK.',
      '..KAAAAAAAAAAAAAAK..',
      '.KAAAAAAAAAAAAAAAAK.',
      '.KAAAWAWAAAAWAWAAAK.',
      '.KAAAKAKAAAAKAKAAAK.',
      '.KAAAWWWWWWWWWWAAAK.',
      '.KAAWWWWKKKKWWWWAAK.',
      '..KAWWWWWKKWWWWAAK..',
      '..KAWWWWWWWWWWWAAK..',
      '...KAWWWWRRWWWWAK...',
      '....KAWWWRRWWWAK....',
      '....KRRRRRRRRRRK....',
      '...KRRWWWRRWWWRRK...',
      '....KKKKK..KKKKK....',
    ],
  },
  {
    id: 3,
    name: '热带巨嘴鸟',
    subtitle: '五色交错 · 精准开壳',
    seed: 303,
    linkPairs: 3,
    jarMin: 9,
    jarMax: 23,
    parSeconds: 75,
    legend: {
      K: 'black',
      T: 'teal',
      A: 'amber',
      R: 'coral',
      W: 'cream',
    },
    art: [
      '......KKKKKK..........',
      '....KKTTTTTTKK........',
      '...KTTWWWWWWTTKKKKK...',
      '..KTTWWKKWWWWAAAAAAK..',
      '..KTTWWWWWWWWAAAAARRK.',
      '..KTTTWWWWWWAAAAAARRK.',
      '...KTTTTTTWWKKKKKKRRK.',
      '...KTTTTTTKKKKKKK.....',
      '..KTTTTTTTTRRRKK......',
      '..KTTTTTTTTTRRRK......',
      '.KTTTTTTTTTTRRRK......',
      '.KTTTKKKKTTTTRK.......',
      '.KTTKTTTTKTTTK........',
      '..KKTTTTTTKKK.........',
      '....KTTTTK............',
      '...KTTKKTTK...........',
      '..KTTK..KTTK..........',
      '...KK....KK...........',
    ],
  },
  {
    id: 4,
    name: '复古掌机',
    subtitle: '机械结构 · 连线博弈',
    seed: 404,
    linkPairs: 4,
    jarMin: 11,
    jarMax: 28,
    parSeconds: 85,
    legend: {
      K: 'black',
      P: 'purple',
      T: 'teal',
      R: 'coral',
      W: 'cream',
    },
    art: [
      '....KKKKKKKKKKKKKK....',
      '...KPPPPPPPPPPPPPPK...',
      '..KPPKKKKKKKKKKKKPPK..',
      '..KPKTTTTTTTTTTTTKPK..',
      '..KPKTWWTTTTTTTTTKPK..',
      '..KPKTWTTTTWWTTTTKPK..',
      '..KPKTTTTTWWWWTTTKPK..',
      '..KPKTTTTTTWWTTTTKPK..',
      '..KPKTTTTTTTTTTTTKPK..',
      '..KPPKKKKKKKKKKKKPPK..',
      '..KPPPPPPPPPPPPPPPPK..',
      '..KPPPPEPPPPPPPRRPPK..',
      '..KPPKKKPPPPPPRRRPPK..',
      '..KPKKKKPPPPPPPRRPPK..',
      '..KPPKKKPPPRRPPPPPPK..',
      '..KPPPPPPPRRRPPPPPPK..',
      '..KPPPPPPPPRRPPPPPPK..',
      '...KPPPPPPKKKPPPPPK...',
      '....KKKKKKKKKKKKKK....',
    ].map((row) => row.replaceAll('E', 'K')),
  },
  {
    id: 5,
    name: '星辉魔龙',
    subtitle: '五色终极像素画 · 满屏蚁潮',
    seed: 505,
    linkPairs: 4,
    jarMin: 12,
    jarMax: 28,
    parSeconds: 95,
    legend: {
      K: 'black',
      P: 'purple',
      T: 'teal',
      A: 'amber',
      R: 'coral',
    },
    art: [
      '....KK..........KK....',
      '...KAAK........KAAK...',
      '..KAAAK..KKKK..KAAAK..',
      '.KPPPAAKKPPPPKKAAKKPK.',
      '.KPPPPPPPPPPPPPPPPPPK.',
      'KPPTTPPPPPPPPPPPPTTPPK',
      'KPTTTPPPKPPPPKPPPTTTPK',
      'KPPTTPPPKAPPAKPPPTTPPK',
      '.KPPPPPPPPPPPPPPPPPPK.',
      '..KPPPPPRRRRRRPPPPPK..',
      '..KPPPPRRRRRRRRPPPPK..',
      '.KPPPPPRRAAAARRPPPPPK.',
      '.KPPPPRRRAAAARRRPPPPK.',
      '..KPPPRRRRRRRRRRPPPK..',
      '...KPPPRRRRRRRRPPPK...',
      '....KPPPPPPPPPPPPK....',
      '...KPPPKKPPPPKKPPPK...',
      '...KAAK..KKKK..KAAK...',
      '....KK..........KK....',
    ],
  },
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ColorWaveBucket {
  color: ColorId;
  count: number;
  wave: number;
}

/**
 * Simulates peeling the pixel art layer-by-layer from the outside in.
 * Returns ordered jar batches so outer-layer colors always appear early
 * in the 4-column supply queue and total ants per color === total pixels per color.
 */
export function buildLevelQueues(level: LevelDef): {
  columns: AntJar[][];
  totalPixels: number;
  colorCounts: Record<ColorId, number>;
} {
  const rows = level.art.length;
  const cols = level.art[0].length;
  const grid: (ColorId | null)[][] = [];
  const colorCounts = {
    black: 0,
    purple: 0,
    magenta: 0,
    pink: 0,
    amber: 0,
    teal: 0,
    coral: 0,
    cream: 0,
  } as Record<ColorId, number>;

  let totalPixels = 0;
  for (let r = 0; r < rows; r++) {
    const rowArr: (ColorId | null)[] = [];
    for (let c = 0; c < cols; c++) {
      const ch = level.art[r][c];
      const color = level.legend[ch] ?? null;
      rowArr.push(color);
      if (color) {
        colorCounts[color]++;
        totalPixels++;
      }
    }
    grid.push(rowArr);
  }

  // Peel layers from outside in to measure exposure depth of every pixel.
  const remaining = grid.map((r) => [...r]);
  const waveBuckets: ColorWaveBucket[] = [];
  let wave = 0;
  let left = totalPixels;

  while (left > 0 && wave < 40) {
    const emptyVisited = Array.from({ length: rows + 2 }, () =>
      Array<boolean>(cols + 2).fill(false),
    );
    const q: [number, number][] = [[0, 0]];
    emptyVisited[0][0] = true;
    const exposedCoords: [number, number, ColorId][] = [];
    const seenPixel = Array.from({ length: rows }, () =>
      Array<boolean>(cols).fill(false),
    );

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    while (q.length > 0) {
      const [pr, pc] = q.shift()!;
      for (const [dr, dc] of dirs) {
        const nr = pr + dr;
        const nc = pc + dc;
        if (nr < 0 || nr >= rows + 2 || nc < 0 || nc >= cols + 2) continue;
        const gr = nr - 1;
        const gc = nc - 1;
        const inGrid = gr >= 0 && gr < rows && gc >= 0 && gc < cols;
        if (inGrid && remaining[gr][gc] !== null) {
          if (!seenPixel[gr][gc]) {
            seenPixel[gr][gc] = true;
            exposedCoords.push([gr, gc, remaining[gr][gc]!]);
          }
        } else if (!emptyVisited[nr][nc]) {
          emptyVisited[nr][nc] = true;
          q.push([nr, nc]);
        }
      }
    }

    if (exposedCoords.length === 0) break;

    const waveMap = new Map<ColorId, number>();
    for (const [r, c, color] of exposedCoords) {
      remaining[r][c] = null;
      left--;
      waveMap.set(color, (waveMap.get(color) ?? 0) + 1);
    }

    for (const [color, count] of waveMap.entries()) {
      waveBuckets.push({ color, count, wave });
    }
    wave++;
  }

  // Group wave buckets into balanced jars per color while preserving wave order.
  const rng = mulberry32(level.seed);
  const jarsWithWave: { jar: AntJar; wave: number }[] = [];
  let jarSeq = 1;

  const presentColors = (Object.keys(colorCounts) as ColorId[]).filter(
    (c) => colorCounts[c] > 0,
  );

  for (const color of presentColors) {
    const colorWaves = waveBuckets
      .filter((b) => b.color === color)
      .sort((a, b) => a.wave - b.wave);

    let carry = 0;
    let earliestWave = colorWaves[0]?.wave ?? 0;

    const flushJar = (amount: number, w: number) => {
      if (amount <= 0) return;
      jarsWithWave.push({
        wave: w,
        jar: {
          id: `L${level.id}-J${jarSeq++}`,
          color,
          count: amount,
          maxCount: amount,
          linkId: null,
        },
      });
    };

    for (const b of colorWaves) {
      if (carry === 0) earliestWave = b.wave;
      carry += b.count;
      while (carry >= level.jarMax) {
        const chunk = Math.min(
          carry,
          level.jarMin +
            Math.floor(rng() * (level.jarMax - level.jarMin + 1)),
        );
        // Avoid leaving a tiny tail < 6
        const actual = carry - chunk > 0 && carry - chunk < 6 ? carry : chunk;
        flushJar(actual, earliestWave);
        carry -= actual;
        earliestWave = b.wave;
      }
    }

    if (carry > 0) {
      // Merge tiny tail into previous jar of same color if one exists
      const prevIdx = [...jarsWithWave]
        .reverse()
        .findIndex((item) => item.jar.color === color);
      if (carry < 6 && prevIdx !== -1) {
        const target = jarsWithWave[jarsWithWave.length - 1 - prevIdx].jar;
        target.count += carry;
        target.maxCount += carry;
      } else {
        flushJar(carry, earliestWave);
      }
    }
  }

  // Shuffle first so the stable wave sort only randomizes ties.
  for (let i = jarsWithWave.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [jarsWithWave[i], jarsWithWave[j]] = [jarsWithWave[j], jarsWithWave[i]];
  }
  jarsWithWave.sort((a, b) => a.wave - b.wave);

  // Distribute into 4 columns round-robin so top rows have diverse outer colors.
  const columns: AntJar[][] = [[], [], [], []];
  jarsWithWave.forEach((item, idx) => {
    columns[idx % 4].push(item.jar);
  });

  // Prefer disjoint outer pairs before the middle edge. A shared initial
  // row gives every pair the same dependency order in both columns.
  let linksCreated = 0;
  for (let row = 1; row < columns[0].length; row++) {
    for (const c of [0, 2, 1]) {
      if (linksCreated === level.linkPairs) break;
      const a = columns[c][row];
      const b = columns[c + 1][row];
      if (!a || !b || a.linkId || b.linkId || a.color === b.color) continue;
      a.linkId = b.linkId = `L${level.id}-LINK-${++linksCreated}`;
    }
  }
  if (linksCreated !== level.linkPairs) {
    throw new Error(`Level ${level.id}: generated ${linksCreated}/${level.linkPairs} linked pairs`);
  }

  return { columns, totalPixels, colorCounts };
}

export function getLevelById(id: number): LevelDef {
  return LEVELS.find((l) => l.id === id) ?? LEVELS[0];
}
