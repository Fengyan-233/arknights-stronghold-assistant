# M2 并行分流任务手册：Gemini Web (GemLatch 模式 1) & 官方 `gemini.cmd`

> **适用阶段**：M2 Phase 2（独立计算器与推荐面板填充 + 面板单测补齐）
> **前置基线**：Antigravity 已完成 M2 Phase 1（`apps/web` 工程骨架、AntV G6 v5 纯 Canvas 关系网/思维导图、Zustand 状态层、响应式 PC 右侧抽屉 / Mobile 3 段 BottomSheet、顶部 Ban 芯片条与 4 个严格类型化占位面板槽位）。
> **协作红线**：遵守 `docs/DEV_ENVIRONMENT.md` §3–4 —— **单会话人工审批（GemLatch 模式 1）+ 严格文件写边界零重叠 + 回到 Antigravity 统一验收后提交**。

---

## 一、严格文件写边界矩阵（严禁越界编辑）

### 1.1 冻结区（Antigravity 独占，所有外部通道严禁修改）

| 路径 / 目录 | 归属职责 | 外部通道权限 |
| :--- | :--- | :---: |
| `apps/web/package.json`、`vite.config.ts`、`tsconfig.json`、`index.html` | 工程配置与依赖锁 | **只读（严禁修改）** |
| `apps/web/src/main.tsx`、`apps/web/src/index.css` | 入口与全局 Rhodes 主题 / Android 安全区红线 | **只读（严禁修改）** |
| `apps/web/src/App.tsx` | 主布局、键盘快捷键与全局状态编排 | **只读（严禁修改）** |
| `apps/web/src/panels/contracts.ts` | **冻结契约**：4 个面板 Props 与 `StrongholdCanvasProps` | **只读（严禁修改）** |
| `apps/web/src/store/**` | Zustand 状态机、引擎联动与选择器 | **只读（严禁修改）** |
| `apps/web/src/graph/**` | AntV G6 v5 纯 Canvas 关系网与思维导图 | **只读（严禁修改）** |
| `apps/web/src/platform/**` | `PlatformAdapter` 与离线数据包加载器 | **只读（严禁修改）** |
| `apps/web/src/components/**`、`apps/web/src/panels/BondOverviewPanel.tsx` | Ban 顶部条、响应式抽屉/BottomSheet、节点详情卡与总览页 | **只读（严禁修改）** |
| `packages/**`、`pipeline/**`、`data/**` | 共享类型、纯 TS 核心引擎、Python 流水线与静态数据包 | **只读（严禁修改）** |

### 1.2 外部并行任务独占写边界（一任务一面板，零文件重叠）

| 任务编号 | 推荐通道 | 允许修改的唯一目标文件 | 可选新增专属辅助/单测文件 |
| :--- | :--- | :--- | :--- |
| **Task A** | Gemini Web + GemLatch 模式 1 | `apps/web/src/panels/StackingCalculatorPanel.tsx` | `apps/web/src/panels/stackingPresets.ts`（可选纯函数） |
| **Task B** | Gemini Web + GemLatch 模式 1 | `apps/web/src/panels/DpsCalculatorPanel.tsx` | `apps/web/src/panels/dpsHelpers.ts`（可选纯函数） |
| **Task C** | Gemini Web + GemLatch 模式 1 | `apps/web/src/panels/RetrievalPanel.tsx` | `apps/web/src/panels/retrievalHelpers.ts`（可选纯函数） |
| **Task D** | Gemini Web + GemLatch 模式 1 或 `gemini.cmd` | `apps/web/src/panels/RecommendPanel.tsx` | `apps/web/src/panels/recommendHelpers.ts`（可选纯函数） |
| **Task E** | 官方 `gemini.cmd`（`-m gemini-3.8-flash` / `gemini-3.5-flash-lite`） | 仅新增/编辑 `apps/web/src/panels/__tests__/**` | `stackingPanel.test.ts`、`dpsPanel.test.ts`、`retrievalPanel.test.ts`、`recommendPanel.test.ts` |

> **关键约束**：Task A–D **不得修改** `apps/web/src/panels/contracts.ts` 中的 Props 签名，必须保持导出同名函数组件（`export function StackingCalculatorPanel` / `DpsCalculatorPanel` / `RetrievalPanel` / `RecommendPanel`），确保零改动直接插入 `App.tsx` 并通过 `pnpm.cmd typecheck`。

---

## 二、分流前 Git & GemLatch 检查清单（Windows PowerShell 5.1）

> **Windows PowerShell 5.1 硬提醒**：
> - 严禁使用 `&&` 或 `||`，命令串联统一使用 `;`；
> - JS/CLI 命令一律带 `.cmd` 后缀（`pnpm.cmd`、`npm.cmd`、`gemini.cmd`）。

### 2.1 分流前必检步骤
1. **确保 Git 工作区干净**（先在 Antigravity 完成 Phase 1 提交，或切出独立特性分支）：
   ```powershell
   git status --short
   ```
2. **确认当前 M2 Phase 1 基线全绿**：
   ```powershell
   pnpm.cmd typecheck; pnpm.cmd build; pnpm.cmd test
   ```
3. **（可选但强烈推荐）在本地 GemLatch 白名单追加 Web 校验预设**：
   编辑本地未入库文件 `.tools\gemlatch\gemlatch-v0.8.2-windows-x86_64\allowlist.toml`（注意：Windows `scoped_exec` 禁止 `.cmd/.ps1`，须通过 `node` 直接调用）：
   ```toml
   [presets.tsc_web_check]
   read_only = true
   program = "node"
   fixed_args = ["./node_modules/typescript/bin/tsc", "-p", "apps/web/tsconfig.json", "--noEmit"]
   allow_extra_args = false

   [presets.vitest_web]
   read_only = false
   program = "node"
   fixed_args = ["./apps/web/node_modules/vitest/vitest.mjs", "run", "--root", "apps/web"]
   allow_extra_args = true
   allowed_arg_pattern = "^[a-zA-Z0-9_./\\-]+$"
   ```
4. **启动 GemLatch 模式 1 安全网关**（仅在执行 Task A–D 期间开启，用完务必关闭）：
   ```powershell
   # 启动隧道并复制私密 MCP URL 到剪贴板（自动清代理环境变量避开 ERR_NGROK_9009）
   powershell -ExecutionPolicy Bypass -File .\.tools\gemlatch\start-weishu-safe.ps1

   # 自检状态
   powershell -ExecutionPolicy Bypass -File .\.tools\gemlatch\status-weishu.ps1
   ```
5. 打开 `https://gemini.google.com/devmode`（账号语言 English (US)，协议 `Streamable HTTP`，认证 `None`），新对话首句 `@<App名>` 激活，每次写文件均由人工点击官方 **Allow / Deny** 卡片审批。
6. **用完务必关闭公网隧道**：
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\.tools\gemlatch\stop-weishu.ps1
   ```

---

## 三、真实导出符号速查表（严防外部模型臆造 API）

所有外部任务必须直接导入以下**真实存在**的符号（不要使用旧文档别名）：

### 3.1 `@weishu/core-engine` 真实导出
- **Ban 引擎**：`simulateBanPool`, `evaluateUnitSurvival`, `getUnitFirstBondId`, `resolveUnitBondPartition`, `isUnitStackerCore`
- **叠层引擎**：`DEFAULT_MECHANICS_CONFIG`, `calculateSingleTraitStacking`, `compareRankStacking`, `calculateStackingSetup`
- **DPS 引擎**：`calculateAttackFrames`, `calculateDps`, `calculateDpsCurve`
- **定向检索引擎**：`UniformPoolWeightProvider`, `RemainingCopiesWeightProvider`, `createRemainingCopiesWeightProvider`, `BUILTIN_OPERATOR_EXCLUSIVE_RULES`, `buildFirstBondCandidates`, `evaluateRetrievalCandidates`, `scanRetrievalOpportunities`, `findReverseRetrievalPaths`
- **推荐引擎**：`recommendArchetypes`, `packDeterministicContext`
- （同时 re-export `@weishu/shared-types` 全部类型）

### 3.2 `apps/web/src/panels/contracts.ts` 冻结接口
- `StackingCalculatorPanelProps`:
  `{ bundle, banResult, initialCharIds?, onSelectUnit, onHighlightSynergy?, onSendBondStacksToDps? }`
- `DpsCalculatorPanelProps`:
  `{ bundle, banResult, initialCharId?, externalBondStacks?, onSelectUnit }`
- `RetrievalPanelProps`:
  `{ bundle, banResult, forwardRadar, shopLevelL, selectedUnitId?, onChangeShopLevelL, onHighlightPath, onSelectUnit }`
- `RecommendPanelProps`:
  `{ bundle, banResult, recommendResult, includeTheorycrafted, aiConfig, onToggleIncludeTheorycrafted, onOpenMindmap, onImportStacking, onImportDps, onOpenAiSettings }`

### 3.3 `apps/web/src/store/selectors.ts` 可复用只读选择器
`selectCoreBonds`, `selectSubCombatBonds`, `selectSubBenchBonds`, `selectSubBonds`, `selectSpecialBonds`, `selectActiveMode`, `selectBondById`, `selectUnitById`, `selectEquipById`, `selectArchetypeById`, `selectTransferEquipsByBond`, `selectIsomerEquip`, `selectGuaranteedOpportunities`, `selectBanHeaderSummary`, `selectResolvedEntity`

### 3.4 共享视觉规范（Tailwind CSS v4 + Rhodes 暗黑战术风）
- 画布底 `#0b0f17`、面板 `#111827`、卡片 `#161f2e`、战术边框 `#243247`；
- 强调色：科技青 `#38bdf8`、罗德岛金 `#f59e0b`、预警/Ban 红 `#ef4444`、存活绿 `#10b981`；
- 图标统一使用 `lucide-react`，**不新增任何第三方 npm 依赖**；
- 移动端触控交互按钮保持 `min-h-[38px]`~`min-h-[44px]`，数据列支持窄屏折行（抽屉宽 380–440px，移动端宽 ~390px）；
- **严禁发起任何未经触发的外网请求**。

---

## 四、可直接粘贴执行的 5 个并行任务 Prompt

---

### Task A（Gemini Web + GemLatch 模式 1）：公式化叠层计算器面板

- **独占写文件**：`apps/web/src/panels/StackingCalculatorPanel.tsx`（可选新建纯逻辑辅助文件 `apps/web/src/panels/stackingPresets.ts`）
- **禁止触碰**：`contracts.ts`、`App.tsx`、`store/`、`graph/`、`packages/`

```text
@weishu 你正在为《明日方舟：卫戍协议·规程》前端 (`apps/web`) 实现独立的【公式化参数叠层计算器】面板。

## 1. 严格文件边界
- 你只能编辑：`apps/web/src/panels/StackingCalculatorPanel.tsx`（如需拆分预设构建纯函数，仅可额外新建 `apps/web/src/panels/stackingPresets.ts`）。
- 严禁修改 `apps/web/src/panels/contracts.ts`、`App.tsx`、`src/store/**`、`src/graph/**`、`packages/**` 或 `package.json`。
- 必须保持导出同名组件：`export function StackingCalculatorPanel(props: StackingCalculatorPanelProps)`。

## 2. 先读取参考文件（只读）
请先阅读：
- `apps/web/src/panels/contracts.ts`
- `apps/web/src/panels/StackingCalculatorPanel.tsx`（当前占位实现）
- `packages/shared-types/src/engine.ts`（Stacking 相关类型）
- `packages/core-engine/src/stackingEngine.ts`（`calculateStackingSetup`, `compareRankStacking`, `calculateSingleTraitStacking`, `DEFAULT_MECHANICS_CONFIG`）

## 3. 核心功能需求
1. **一键四合院与经典预设加载**：
   - 提供预设按钮（自动从 `bundle.units` 按中文名/charId 匹配，若某干员本局被 Ban 则显式标红提醒并允许切换是否纳入模拟）：
     - 预设 1：**标准四合院**（佩佩 + 凛御银灰 + 华法琳 + 阿米娅，附带 `front_1`/`back_1` 正确拓扑：凛御银灰在佩佩身后、华法琳/阿米娅朝向佩佩）；
     - 预设 2：**白/金华法琳降次对照**（白华法琳 + 金薇薇安娜 + 双金阿米娅，直接触发 105 层 vs 84 层鲜红预警）；
     - 预设 3：**高配满编**（加入 Mon3tr `around_8` + 薇薇安娜 `global_same_bond` + 变形同构体转职示例）；
   - 同时响应外部传入的 `initialCharIds` prop：当 `initialCharIds` 非空且变化时，提供一键「载入外部导入干员」或自动加入当前拓扑列表。
2. **干员列表 & 站位拓扑编辑器**：
   - 支持从 `bundle.units` 添加/移除干员实例（支持同一干员添加多份，如双金阿米娅，通过唯一 `instanceId` 区分）；
   - 每个已放置干员支持切换：白(`normal`) / 金(`elite`)、是否佩戴 `变形同构体` (`hasIsomer`) 以及附加可转职盟约（仅列出带 `transferEquipId` 的 18 个可转职盟约，强提示不改第一盟约）；
   - 拓扑连线编辑：支持添加/删除 `StackingTopologyRelation`（`fromInstanceId` -> `toInstanceId`，朝向 `front_1` / `back_1` / `around_8` / `global_same_bond` / `self`）；
   - 点击干员名调用 `onSelectUnit(unit.chessId)`，并提供按钮调用 `onHighlightSynergy?.(placedChessIds)`。
3. **待实测边界机制开关（`MechanicsConfig`）**：
   - 折叠/展开区暴露全部 4 个叠层相关开关（带简短中文注释标注「待局内实测确认」）：
     - `multiCapMultMode`: `'additive_in_bucket'`（乘区内部加算）vs `'multiplicative_chain'`（独立连乘）
     - `capRemainderMode`: `'truncate_to_cap'`（触顶截断）vs `'allow_overflow'`（满额溢出）vs `'strict_floor'`（保守整除）
     - `warfarinMixedCapShared`: boolean（金/白华法琳同朝向是否共享上限）
     - `pepeBackAmiyaTarget`: `'pepe'` vs `'back_unit'`（佩佩身后特质吃朝向谁的阿米娅）
4. **核心公式结果展示 & 鲜红「严禁合金降次预警」**：
   - 实时调用 `calculateStackingSetup({ bundle, units, relations, mechanicsConfig })`；
   - 若 `result.warnings` 包含 `ELITE_DOWNGRADE_LOSS`（或 `compareRankStacking` 检出白卡总产出 > 金卡总产出，如 105 → 84 净亏 21 层），在结果顶部渲染高对比度**鲜红醒目横幅**：`严禁合金降次预警（白卡 X 层 → 金卡 Y 层，净亏 Z 层）`；
   - 展示各盟约单场总产出 `bondTotals` 卡片 + 单条特质逐项拆解（`Cap_eff`、触发次数 `K`、`BaseTotal`、穿上限 `K×E`、生效乘算/加算来源）；
   - 提供**「一键将当前叠层结果推送至 DPS 面板」**按钮，调用 `onSendBondStacksToDps?.(result.bondTotals)`。

## 4. 视觉与边界要求
- 使用现有 Tailwind v4 + Rhodes 暗黑战术配色（`#0b0f17` / `#161f2e` / `#243247` / `#38bdf8` / `#f59e0b` / `#ef4444`）和 `lucide-react` 图标；
- 适配 380–420px 右侧抽屉与移动端 390px 宽度，避免横向溢出；
- 严禁发起任何网络请求，严禁新增 npm 依赖。

## 5. 验收自检
完成后请运行 `tsc_web_check`（如白名单已配置）确认 0 TS 报错，并汇报修改的文件清单与关键交互验证说明。
```

---

### Task B（Gemini Web + GemLatch 模式 1）：DPS 乘区与 30fps 攻速帧计算器面板

- **独占写文件**：`apps/web/src/panels/DpsCalculatorPanel.tsx`（可选新建纯辅助文件 `apps/web/src/panels/dpsHelpers.ts`）
- **禁止触碰**：`contracts.ts`、`App.tsx`、`store/`、`graph/`、`packages/`

```text
@weishu 你正在为《明日方舟：卫戍协议·规程》前端 (`apps/web`) 实现独立的【DPS 乘区与 30fps 攻速帧计算器】面板。

## 1. 严格文件边界
- 你只能编辑：`apps/web/src/panels/DpsCalculatorPanel.tsx`（如需提取纯辅助函数，仅可额外新建 `apps/web/src/panels/dpsHelpers.ts`）。
- 严禁修改 `apps/web/src/panels/contracts.ts`、`App.tsx`、`src/store/**`、`src/graph/**`、`packages/**` 或 `package.json`。
- 必须保持导出同名组件：`export function DpsCalculatorPanel(props: DpsCalculatorPanelProps)`。

## 2. 先读取参考文件（只读）
请先阅读：
- `apps/web/src/panels/contracts.ts`
- `apps/web/src/panels/DpsCalculatorPanel.tsx`（当前占位实现）
- `packages/shared-types/src/engine.ts`（`DpsCalculationInput`, `DpsCalculationResult`, `BondStackDpsFormula`）
- `packages/core-engine/src/dpsEngine.ts`（`calculateDps`, `calculateAttackFrames`, `calculateDpsCurve`）

## 3. 核心功能需求
1. **干员选择与白值自动装载**：
   - 支持搜索/下拉选择 `bundle.units` 中的干员（优先高亮本局存活干员，被 Ban 干员带灰标），自动装载 `baseStats.atk`、`baseStats.baseAttackTime`、`baseStats.damageType`；
   - 当外部 `initialCharId` 变化时自动切换至该干员；提供按钮点击调用 `onSelectUnit(unit.chessId)` 定位图谱节点；
   - 允许手动覆写白值攻击、攻击间隔、伤害类型（`PHYS` / `ARTS` / `TRUE` / `ELEMENTAL`）、技能倍率 `skillMultiplier`、每次攻击段数 `hitsPerAttack`。
2. **卫戍动态盟约层数乘区注入 & 装备选择器**：
   - 自动消费 `externalBondStacks` prop（来自叠层面板推送），并允许用户在面板内手动添加/滑块调整任意盟约层数 `bondStacks`（读取 `bundle.bonds` 的 `buffBlackboard`），支持切换落槽 `atk_direct_mult` / `atk_final_mult`；
   - 支持从 `bundle.equips`（筛选带 `buffEffects.length > 0` 的装备）添加/移除已佩戴装备，切换普通/精锐状态，并支持手动输入直接加算/直接乘算/最终加算/最终乘算、攻速加成 `aspdBonus` 与独立增伤/脆弱 `indepDmgMultipliers`。
3. **四段面板攻击力 + 破甲/法穿四步顺序拆解**：
   - 实时调用 `calculateDps(...)`；
   - 清晰可视化展示 **4 段面板过程**：`基础 ATK` → `+直接加算` → `×(1+直接乘算)` → `+最终加算` → `×最终乘算 = ATK_panel`，附带 `contributions` 来源明细；
   - 清晰展示 **破甲/法穿严格四步顺序**（固定减 → 百分比减 → 固定无视 → 百分比无视）及最终 `effectiveDef` / `effectiveRes`；若触发 5% 抛光保底 (`isScratchFloor`)，弹出醒目提示。
4. **30fps 攻速帧档位指示器（`aspdToNextFrame`）**：
   - 突出展示当前有效攻速 `effectiveAspd`（20~600）、当前每击帧数 `attackFrames`（帧）、实际攻击间隔 `actualAttackInterval`（秒）以及 **`aspdToNextFrame` 提示**（如「再补 +X 点攻速即可压低 1 帧」或「已达攻速帧上限」）。
5. **敌方防御 / 法抗对比曲线（轻量条形/对比表）**：
   - 调用 `calculateDpsCurve(input, axis, values)`（物理默认扫 `DEF: [0, 300, 600, 1000, 1500, 2000, 3000]`；法术默认扫 `RES: [0, 20, 40, 60, 75, 90]`）；
   - 用纯 CSS/SVG 轻量横向条形对比图 + 紧凑数值行呈现不同防/抗下的 DPS 与单击伤害，标注抛光阈值（无需引入 ECharts/Recharts 等额外依赖）。

## 4. 视觉与边界要求
- 遵循 Rhodes 暗黑战术主题（Tailwind v4 + `lucide-react`），适配 380–420px 抽屉与移动端 390px 宽度；
- 严禁发起任何网络请求，严禁新增 npm 依赖。

## 5. 验收自检
完成后请运行 `tsc_web_check` 确认 0 TS 报错，并汇报实现摘要与边界用例（含 30fps 帧阈值与 5% 抛光保底验证）。
```

---

### Task C（Gemini Web + GemLatch 模式 1）：双向定向检索与多步链式推演面板

- **独占写文件**：`apps/web/src/panels/RetrievalPanel.tsx`（可选新建纯辅助文件 `apps/web/src/panels/retrievalHelpers.ts`）
- **禁止触碰**：`contracts.ts`、`App.tsx`、`store/`、`graph/`、`packages/`

```text
@weishu 你正在为《明日方舟：卫戍协议·规程》前端 (`apps/web`) 实现独立的【双向定向检索与多步链式推演】面板。

## 1. 严格文件边界
- 你只能编辑：`apps/web/src/panels/RetrievalPanel.tsx`（如需提取格式化/分组辅助函数，仅可额外新建 `apps/web/src/panels/retrievalHelpers.ts`）。
- 严禁修改 `apps/web/src/panels/contracts.ts`、`App.tsx`、`src/store/**`、`src/graph/**`、`packages/**` 或 `package.json`。
- 必须保持导出同名组件：`export function RetrievalPanel(props: RetrievalPanelProps)`。

## 2. 先读取参考文件（只读）
请先阅读：
- `apps/web/src/panels/contracts.ts`
- `apps/web/src/panels/RetrievalPanel.tsx`（当前占位实现）
- `packages/shared-types/src/engine.ts`（`ForwardRadarResult`, `RetrievalOpportunity`, `RetrievalChainPath`, `ReverseSearchResult`）
- `packages/core-engine/src/searchEngine.ts`（`findReverseRetrievalPaths`, `evaluateRetrievalCandidates`, `BUILTIN_OPERATOR_EXCLUSIVE_RULES`）

## 3. 核心功能需求
1. **顶部本数控制 & 机制铁律提示**：
   - 1~6 本快速切换器（调用 `onChangeShopLevelL`），顶部醒目提示「**变形同构体不改变干员第一盟约 (`bondIds[0]`)**」；
   - 双子视图切换 Tab：**「正向机会雷达」** / **「反向多步链式反查」**（当 `selectedUnitId` 外部传入且非空时，自动支持一键切到反向反查该干员）。
2. **正向机会雷达（消费 `forwardRadar`）**：
   - 分栏展示：**100% 必出窗口**（`forwardRadar.guaranteed`）与 **≥50% 黄金高概率窗口**（`forwardRadar.highProbability`）；
   - 支持按工具类型筛选（全部 / 简易通讯机 `comm_device` / 寻呼模块 `pager_module` / 信标 `beacon` / 人事部记录 `hr_record` / 拟态物质 `mimic` / 专属检索 `operator_exclusive`）及关键词搜索锚点/目标名；
   - 特殊高亮 **`isEmptySetFallback === true`** 场景（例如 6 阶「魔王」用简易通讯机空集 100% 必出同名卡）；
   - 点击任意机会卡片：构造单步 `RetrievalChainPath` 并调用 `onHighlightPath(path)` 在 G6 画布高亮脉冲链路，同时支持展开查看完整**候选池明细 `candidates`**（点击候选干员调用 `onSelectUnit`）。
3. **反向多步链式推演（调用 `findReverseRetrievalPaths`）**：
   - 目标干员搜索选择器（支持从 `bundle.units` 按名筛选，优先响应 `selectedUnitId`）；
   - 允许设置最大步数 `maxSteps`（1 / 2 / 3 步）与可用工具勾选；
   - 实时调用 `findReverseRetrievalPaths({ bundle, banResult, targetId, maxLevelL: shopLevelL, maxSteps, tools })`；
   - 清晰分组展示 **单步直达 (`singleStepPaths`)** 与 **多步链式 (`multiStepPaths`)**，显示综合命中率 `combinedProbability`、每步锚点 → 第一盟约 → 使用工具 → 本数 $L$ → 目标干员，以及可展开的**每步候选池明细抽屉 (`step.candidates`)**；
   - 点击任意路径卡片调用 `onHighlightPath(path)`，直接在左侧 G6 画布高亮整条多步链路（并提供「清除画布高亮」按钮调用 `onHighlightPath(null)`）；
   - 若目标干员已被 Ban（`!result.targetAlive`），清晰提示被 Ban 原因与无法检索状态。

## 4. 视觉与边界要求
- 遵循 Rhodes 暗黑战术主题（Tailwind v4 + `lucide-react`），适配 380–420px 抽屉与移动端 390px 宽度；
- 严禁发起任何网络请求，严禁新增 npm 依赖。

## 5. 验收自检
完成后请运行 `tsc_web_check` 确认 0 TS 报错，并汇报正向/反向模式与画布高亮联动的测试说明。
```

---

### Task D（Gemini Web + GemLatch 模式 1 或 `gemini.cmd`）：玩法流派推荐与可选按需深聊面板

- **独占写文件**：`apps/web/src/panels/RecommendPanel.tsx`（可选新建纯辅助文件 `apps/web/src/panels/recommendHelpers.ts`）
- **禁止触碰**：`contracts.ts`、`App.tsx`、`store/`、`graph/`、`packages/`

```text
@weishu 你正在为《明日方舟：卫戍协议·规程》前端 (`apps/web`) 实现独立的【玩法思路推荐与按需深聊】面板。

## 1. 严格文件边界
- 你只能编辑：`apps/web/src/panels/RecommendPanel.tsx`（如需提取辅助函数，仅可额外新建 `apps/web/src/panels/recommendHelpers.ts`）。
- 严禁修改 `apps/web/src/panels/contracts.ts`、`App.tsx`、`src/store/**`、`src/graph/**`、`packages/**` 或 `package.json`。
- 必须保持导出同名组件：`export function RecommendPanel(props: RecommendPanelProps)`。

## 2. 先读取参考文件（只读）
请先阅读：
- `apps/web/src/panels/contracts.ts`
- `apps/web/src/panels/RecommendPanel.tsx`（当前占位实现）
- `packages/shared-types/src/engine.ts`（`RecommendResult`, `RecommendedArchetypeResult`, `ArchetypeScoreBreakdown`）
- `packages/core-engine/src/recommendEngine.ts`（`packDeterministicContext`）

## 3. 核心功能需求
1. **治理徽章与过滤工具条**：
   - 绑定 `includeTheorycrafted` 开关（调用 `onToggleIncludeTheorycrafted`），清晰区分三种徽章：
     - `verified`（绿标：实战已验）
     - `needs_review`（黄标：热修待复核）
     - `theorycrafted`（紫标：理论构筑·降权）
   - 展示 `playable` / `blocked` / `filteredOut` 实时计数。
2. **可玩流派推荐卡片（`recommendResult.playable`）**：
   - 每张卡片展示：标题、治理徽章、最终得分 `score.finalScore`（满分 100）、命中利好 Ban (`matchedFavorableBans`)、必出检索数 (`guaranteedRetrievalHits`)、局外预设门槛提醒 (`card.pregameRequirements`)；
   - **可展开的 5 维透明打分进度条**：
     - 核心完整度 `coreScore` (35%)
     - Ban 缩池/必出红利 `banBonusScore` (20%)
     - 叠层上限潜力 `stackCapScore` (20%)
     - 平滑转阵弹性 `pivotScore` (15%)
     - 版本新鲜度 `freshnessScore` (10%)
     - 并展示治理系数 `governanceMultiplier` 与 `warnings`；
   - 快捷操作按钮：`切入思维导图` (`onOpenMindmap(card.archetypeId)`)、`导入叠层` (`onImportStacking(...)`)、`导入DPS` (`onImportDps(...)`)、点击可存活的 `availablePivotTargets` 跳转对应思维导图。
3. **被 Ban 阻塞流派折叠区（`recommendResult.blocked`）**：
   - 折叠展示缺失的 `missingBonds` / `missingUnits`，并把本局存活的 `availablePivotTargets` 标为一键平滑转阵按钮。
4. **M2 空攻略库优雅降级（当 `bundle.archetypes.length === 0` 时）**：
   - 因 M3 社区攻略流水线尚未灌入正式流派卡，当 `bundle.archetypes.length === 0` 时，展示「当前为 M2 离线内核预览」卡片，并按本局存活的核心盟约动态列出「存活核心盟约速通入口」，支持一键切入该核心盟约的思维导图 (`onOpenMindmap(bond.bondId)`) 与导入存活叠层核。
5. **可选按需 DeepSeek / OpenAI 兼容深聊区（严格离线红线）**：
   - **安全红线**：当 `aiConfig.apiKey.trim() === ''` 时，**严禁发起任何 fetch 请求**，深聊发送按钮严格隐藏或禁用，仅显示「未配置 Key 时全程零外网请求」提示与「配置 API Key」按钮（调用 `onOpenAiSettings`）；
   - 仅当用户已配置 `aiConfig.apiKey` 且**主动点击发送提问**时，先调用 `packDeterministicContext({ bundle, recommendations: recommendResult })` 生成 ≤ 2.5K tokens 的确定性上下文摘要（允许用户展开预览打包的 JSON），再请求 `${aiConfig.baseUrl.replace(/\/$/, '')}/chat/completions`（使用 `aiConfig.model` 与 `Bearer ${aiConfig.apiKey}`），并妥善处理加载态、错误态与取消请求 (`AbortController`)。

## 4. 视觉与边界要求
- 遵循 Rhodes 暗黑战术主题（Tailwind v4 + `lucide-react`），适配 380–420px 抽屉与移动端 390px 宽度；
- 严禁新增 npm 依赖。

## 5. 验收自检
完成后请运行 `tsc_web_check` 确认 0 TS 报错，并确认默认空 Key 状态下零网络请求。
```

---

### Task E（官方 `gemini.cmd`）：面板逻辑 Vitest 单测 & CSS/无障碍巡检

- **推荐调用命令**（在 `F:\weishuxieyi` PowerShell 执行）：
  ```powershell
  gemini.cmd --skip-trust -m gemini-3.8-flash -p "请阅读 docs/M2_PARALLEL_TASKS.md 的 Task E 并执行。"
  ```
  （轻量修改可改用 `-m gemini-3.5-flash-lite`。）
- **独占写文件**：仅限 `apps/web/src/panels/__tests__/**`（严禁改动 `src/store/`、`src/graph/`、`src/App.tsx`、`contracts.ts`）。

```text
你是《卫戍协议》前端测试工程师（Task E）。请先阅读：
- `apps/web/src/panels/contracts.ts`
- `apps/web/src/panels/*.tsx`（以及 Task A–D 产出的可选 helper 文件）
- `apps/web/src/store/__tests__/store.test.ts`（学习现有 Vitest 写法与真实 `data/dist/bundle.json` 加载方式）

## 严格文件边界
- 你只能创建或修改 `apps/web/src/panels/__tests__/` 目录下的测试文件（例如 `panelsHelpers.test.ts`）。
- 严禁修改 `apps/web/src/store/**`、`apps/web/src/graph/**`、`apps/web/src/App.tsx`、`apps/web/src/panels/contracts.ts` 或 `package.json`。

## 任务目标
1. 为 4 个面板的数据准备、边界用例与引擎调用编写纯 TypeScript Vitest 单元测试（不依赖额外 DOM 测试库，直接测试纯函数/helper 及 `@weishu/core-engine` 联动逻辑）：
   - **叠层校验用例**：验证白华法琳 + 金薇薇安娜 + 双金阿米娅触发 `ELITE_DOWNGRADE_LOSS`（105 → 84，净亏 21 层），以及 `MechanicsConfig` 4 个开关切换结果差异；
   - **DPS 校验用例**：验证 4 段面板、`aspdToNextFrame` 30fps 档位、5% 抛光保底 (`isScratchFloor`) 与 `calculateDpsCurve` 曲线单调性；
   - **定向检索校验用例**：验证 Ban 缩池后的 100% 必出窗口、魔王空集回退同名卡 (`isEmptySetFallback`)、`findReverseRetrievalPaths` 1~3 步链式路径；
   - **推荐与离线红线校验用例**：验证 `includeTheorycrafted` 过滤切换、`packDeterministicContext` 输出体积紧凑且纯本地零网络调用。
2. 静态检查所有面板文件是否存在：
   - 未受控的外网 `fetch(` 调用（`RecommendPanel.tsx` 仅允许在 `aiConfig.apiKey.trim().length > 0` 的手动提交处理器内调用）；
   - 破坏响应式布局的固定大宽度（如硬编码 `w-[800px]`）；
   - 违反 `contracts.ts` 的 prop 签名漂移。
3. 运行验证命令（Windows PowerShell 5.1 使用 `;` 与 `pnpm.cmd`）：
   `pnpm.cmd --filter @weishu/web test; pnpm.cmd --filter @weishu/web typecheck`
```

---

## 五、分流回收与 Antigravity 统一验收门禁

每当一个或多个外部任务（Task A–E）完成后，**切回 Antigravity** 执行以下统一验收流程后再提交 Git：

```powershell
# 1. 审阅改动范围，确认未越界修改冻结文件
git status --short; git diff --stat

# 2. 全仓静态类型检查 + 生产构建 + 全量单测 + Python 流水线回归
pnpm.cmd typecheck; pnpm.cmd build; pnpm.cmd test; pipeline\.venv\Scripts\pytest.exe -q pipeline\tests
```

确认全部通过并在浏览器实测（PC 桌面端 + Mobile 390×844 竖屏，零控制台报错、空 Key 零外网请求）后，由 Antigravity 统一执行 `git commit` 与原生 `git push`。
