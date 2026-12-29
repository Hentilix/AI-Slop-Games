# AI Slop Games

把推特 / 信息流里那些「广告看着贼上头、点进去全是虚假宣传」的 AI 泔水游戏，**真的做出来**。

## 项目理念

- **所见即所得**：不搞虚假宣传、不搞强制战败诱导（Ragebait）、不搞体力墙与弹窗轰炸。
- **快节奏与高爽感**：把广告里最上头的核心循环（满屏数值增长、火力倾泻、即时正反馈、极限博弈）做成真能玩、真好玩的小体量网页游戏。
- **独立可玩，按需复用**：每款游戏放进 `games/` 下作为独立 Web 项目，先跑通具体作品，等积累到 2~3 款有明显重复模块时再抽取共享代码。

## 在线试玩

- 博客镜像（Cloudflare Pages，手机推荐）：https://hentilix.pages.dev/games/
- GitHub Pages：https://hentilix.github.io/AI-Slop-Games/

## 游戏索引

| # | 目录 | 名称 | 来源灵感 | 状态 | 在线试玩 |
|---|---|---|---|---|---|
| 01 | `games/01-three-lane-defense/` | 三栏守关（Three-Lane Defense） | `@mobcontrolgame` 广告视频（三栏增援/守怪/倍增门/二选一破箱） | 可玩 M3（含倍增门双模式与全量抛光） | [直达](https://hentilix.pages.dev/games/01-three-lane-defense/) |
| 02 | `games/02-spin-critter-defense/` | 旋刃宠防线（Spin Critter Defense） | 旋转宠物塔防广告（手绘分叉双路高低差/打蛋孵化/4阶符文强化/浮空跨层进化/萨满与复活精英） | 可玩（Canvas 2D·3大20波全手绘关卡·专属Boss·星级存档） | [直达](https://hentilix.pages.dev/games/02-spin-critter-defense/) |
| 03 | `games/03-pixel-ant-swarm/` | 蚁潮像素画（Pixel Ant Swarm） | 《Food Hunt》Level 15 广告视频（逆时针巡逻啃块、直线归穴、连体双盒绑定占槽、空槽分散时自动左紧缩） | 可玩（Canvas 2D·5关·1x/2x 倍速·扩容/重排/彩虹工蚁·星级存档） | [直达](https://hentilix.pages.dev/games/03-pixel-ant-swarm/) |
| 04 | `games/04-bag-fight/` | 背包合成守城（Bag Fight） | X Backpack Brawl / Bag Fight 广告（6×5扩容背包/多格武器二合一/星标相邻联动/10波自动战斗） | 可玩（Canvas 2D·9种装备4阶进化·10波双Boss） | [直达](https://hentilix.pages.dev/games/04-bag-fight/) |
| 05 | `games/05-tower-math/` | 爬塔算术战力（Tower Math） | X Hero Wars 爬塔算术广告（战力吞噬滚雪球/+−×÷与圣剑护盾/撤销与求解器提示） | 可玩（Canvas 2D·8关战役+求解器保底无尽模式） | [直达](https://hentilix.pages.dev/games/05-tower-math/) |
| 06 | `games/06-dungeon-pin-pull/` | 地牢拉针解谜（Dungeon Pin Pull） | X Evony / Hero Wars 地牢拉针广告（2D流体岩浆水流凝黑曜石/滚石砸哥布林/金币收集） | 可玩（Canvas 2D·纯TS 2D物理·8关连锁机关） | [直达](https://hentilix.pages.dev/games/06-dungeon-pin-pull/) |

## 快速启动 Game #01

```bash
cd "games/01-three-lane-defense"
bun install
bun run dev
```

测试与构建：

```bash
bun test
bun run build
```

同步到博客（`hentilix.pages.dev/games/`）：

```bash
bun run sync:blog      # 构建所有游戏并同步 dist/ 与 games.json 到 ../hentilix
bun run deploy:blog    # 构建同步并运行博客的 npm test && npm run build 验收
```

## 技术栈约定

- **构建与运行**：Bun + Vite + TypeScript
- **3D 渲染**：Three.js（优先 InstancedMesh 批处理与程序化几何/材质，保证网页秒开与稳定 60 FPS）
- **核心架构**：固定时间步长纯 TS 模拟层 + 渲染表现层解耦，逻辑层可直接跑 `bun test`
