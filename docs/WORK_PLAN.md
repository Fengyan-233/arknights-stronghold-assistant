# 《卫戍协议》双端离线辅助与攻略提炼系统 — 工程主工作方案（WORK_PLAN）

> **文档基准**：基于《明日方舟》最新常驻赛季 **`卫戍协议·规程`（`act3autochess`，当前热修 `V3_1_1` / `1.0.2`，游戏数据 `VersionControl:80.4.0`）** 官方解包实测、PRTS 机制核验、社区采集调研与 GitHub 开源生态调研编写。
> **文档目标**：作为项目从 M0 到 M4 的唯一权威工程蓝图，涵盖架构边界、技术选型、许可证红线、数据 Schema、确定性计算引擎、图谱交互设计、离线攻略提炼流水线与赛季热修维护 SOP，可直接按图施工。

---

## 1. 项目愿景、核心边界与总体架构

### 1.1 产品定位与核心边界
本项目面向**个人自用与私下分享给朋友使用**，打造一款高可信度、零延迟、支持双端离线运行的《卫戍协议》局内辅助与版本研究工具。全系统严格遵守以下六条架构红线：

1. **采集提炼端与游戏辅助端彻底分离**：
   - **离线数据与攻略提炼端（Python CLI）**：仅由维护者在赛季初或热修后于本机运行，完成官方解包同步、PRTS 勘误合并、B站/NGA/小黑盒攻略采集与低成本 LLM 结构化提炼，产出静态 JSON 数据包。
   - **游戏辅助计算端（Windows `.exe` + Android `.apk`）**：纯本地确定性计算、局内极少/零联网；**不部署任何自建在线后端服务器与云数据库**。
2. **安装包与数据解耦（免重装热更）**：
   - 双端安装包内嵌首版静态数据包作为离线兜底；赛季轮换或平衡热修时，客户端内点击「一键更新数据包」即可拉取最新静态 JSON（亦支持完全断网环境下的**手动导入本地 JSON 数据包**），无需重新打包分发 `.exe` / `.apk` 本体。
3. **无侵入手动 Ban 交互（不识图、不挂钩）**：
   - 开局由玩家**手动点选被 Ban 盟约（不需要 OCR 识图、不读游戏内存、不注入进程）**，在毫秒级内完成卡池剪枝与全图谱高亮。
4. **关系网络 / 思维导图驱动 UI（严禁网格/纯表格风）**：
   - 以 **AntV G6 v5 纯 Canvas 关系网络 + 流派思维导图** 为核心交互载体，辅以 PC 右侧抽屉 / Android 底部 BottomSheet 承载计算器与详情，拒绝枯燥的密集二维表格堆砌。
5. **纯本地确定性计算为主，AI 按需可选**：
   - Ban 位推演、叠层公式、DPS 乘区、双向+链式定向检索与流派推荐打分全部由纯 TypeScript 确定性算法在本地 0ms 完成；仅在设置页预留**可选的「用户自填低成本 OpenAI 兼容 API Key（如 DeepSeek）按需深聊」入口**，平时不触发则客户端零外网请求。
6. **开源与平台合规边界**：
   - 严守开源许可证（特别是 GPL-3.0 隔离红线）；社区攻略采集仅做低频个人增量解析，只持久化抽象后的结构化玩法规则并标注原作者与出处链接/时间戳，不公开再分发原始音视频或图文。

### 1.2 总体系统架构图

```mermaid
flowchart TD
    subgraph OfflinePipeline["离线数据同步与攻略提炼端 (Python CLI / 维护者本机运行)"]
        Gamedata["官方解包 JSON 源 (torappu.prts.wiki 主 + ArknightsAssets 备)"]
        PRTS["PRTS MediaWiki API + 本地 overrides 勘误补丁"]
        Community["社区攻略多源采集 (B站白名单与搜索 / NGA __output=11 / 小黑盒链接与扩展)"]
        Watermark["版本大改时间水位线 (patch_effective_date + Changelog)"]
        FunASR["字幕 API 优先 + yt-dlp 64kbps 音频 + 本地 FunASR 热词版 + VLM 一图流"]
        LLMExtract["低成本 OpenAI 兼容模型 (DeepSeek 漏斗初筛 + Structured Outputs 精抽)"]
        AntiHalluc["确定性防幻觉校验闭环 (黑话词典 + 实体归一化 + 规则库真值核验 + Patch Diff 标废)"]
        Builder["静态数据包构建器 (生成 manifest.json + bundle.json + SHA-256)"]

        Gamedata --> Builder
        PRTS --> Builder
        Gamedata --> AntiHalluc
        PRTS --> AntiHalluc
        Watermark --> Community
        Watermark --> LLMExtract
        Watermark --> AntiHalluc
        Community --> FunASR
        FunASR --> LLMExtract
        LLMExtract --> AntiHalluc
        AntiHalluc --> Builder
    end

    subgraph Distribution["零自建后端静态分发层"]
        StaticHost["静态托管 / GitHub Release / 私下直传本地 JSON 文件"]
    end

    subgraph ClientApp["双端独立离线辅助客户端 (React + TypeScript + Vite 核心)"]
        Adapter["PlatformAdapter 薄抽象层 (Tauri 2.0 Windows .exe / Capacitor Android .apk)"]
        LocalStore["本地离线存储 (内嵌兜底包 + 一键热更/手动导入落盘 JSON + 图标缓存)"]
        Engine["纯 TS 确定性核心引擎 (Ban推演 / 公式化叠层 / DPS乘区 / 双向链式检索 / 规则打分)"]
        GraphUI["AntV G6 v5 纯 Canvas 图谱工作台 (关系网络 + 思维导图 + Ban实时剪枝)"]
        DetailUI["响应式详情与计算器面板 (PC 右侧抽屉 / Android 底部 BottomSheet)"]
        OptionalAI["可选按需深聊入口 (用户自填 DeepSeek API Key / 默认完全离线)"]

        Adapter --> LocalStore
        LocalStore --> Engine
        Engine --> GraphUI
        Engine --> DetailUI
        GraphUI <--> DetailUI
        Engine -.->|"仅主动点击时注入确定性上下文"| OptionalAI
    end

    Builder --> StaticHost
    StaticHost -.->|"一键热更或手动导入"| Adapter
```

---

## 2. 技术栈选型、GitHub 开源参考清单与仓库规划

### 2.1 双端跨平台与图谱核心技术栈

| 模块 | 选定技术栈 | 选型核心理由与工程红线 |
| :--- | :--- | :--- |
| **前端核心层** | **React 18/19 + TypeScript + Vite + Zustand + Tailwind CSS** | 99% 业务与引擎代码双端复用，类型安全、构建极快、生态成熟。 |
| **图谱与思维导图引擎** | **AntV G6 v5（仅启用纯 Canvas 渲染器）** | 一套引擎原生支持 `mindmap` / `compact-box`（流派与检索思维导图）与 `force` / `dagre` / `radial`（盟约-干员-转职关系网络），自带声明式 `state`（`alive`/`banned`/`focused`/`dimmed`）完美承接 Ban 实时剪枝。<br>**性能红线**：200+ 节点一律纯 Canvas 绘制，严禁在图谱内滥用 HTML/React 节点；按需注册渲染器与布局控制包体。<br>*（降级备选：若未来极端精简放弃自由思维导图画布，可无缝切换至 Cytoscape.js + `cytoscape-dagre`，仅 ~136KB gzip。）* |
| **Windows 桌面壳** | **Tauri 2.0（Windows `.exe`）** | 复用系统 WebView2，安装包仅 **~5–10 MB**；原生 `fs` / `dialog` 插件支持离线包落盘与本地文件导入。 |
| **Android 移动壳** | **Capacitor（Android `.apk`）** | 走标准 Gradle 构建，安装包仅 **~8–15 MB**；彻底避开纯 Tauri Mobile 的 Rust NDK 交叉编译与 Android 15+ 16KB 页对齐 `.so` 维护坑，并可零成本兼出 PWA/Web 预览版。<br>**避坑红线**：CSS 全局锁定 `text-size-adjust: 100%` 防国产 Android OEM 字体缩放破坏布局；干员/装备图标首次同步后落盘缓存，确保断网离线完整显示。 |
| **双端抽象层** | **自研 `PlatformAdapter`（约 100 行 TS）** | 仅封装 5 个原语：`readBundle()`、`writeBundle()`、`pickLocalFile()`、`fetchText()`、`copyText()`；上层业务与引擎对平台完全无感。 |
| **离线采集与提炼端** | **Python 3.11+ (`httpx`, `curl_cffi`, `pydantic v2`, `typer`, `yt-dlp`, `funasr`, `playwright`, `openai`)** | 与客户端完全隔离；FunASR SeACo-Paraformer/Paraformer 原生热词极大压低方舟专有名词 ASR 误识率；`openai` SDK 无缝对接 DeepSeek 与多模态 VLM。 |

### 2.2 正式开发前 GitHub 开源参考清单与许可证合规红线

> **合规铁律**：项目在正式进入 M1 编码前，建议按下方清单克隆或查阅对应仓库以加速机制对齐，但必须**严格按协议分层处理**，杜绝许可证污染与侵权风险。

| 分类 | 项目 / 仓库地址 | 开源协议 | 可研读/借鉴的价值点 | 合规红线与使用方式 |
| :--- | :--- | :--- | :--- | :--- |
| **DPS 公式权威参考** | **ViktorLab (`akdata`)**<br>`https://github.com/xulai1001/akdata`<br>*(fork 自 `Substy/akdata`，2024-09 归档只读)* | **MIT** | 社区最权威公式参考：`dpsv2`、`buffFrame`、四段面板、破甲/法穿与 30fps 攻速帧模型。*(注：社区无 `mapleaf/arknights-dps` 公开知名仓，主流谱系实为 `Substy → xulai1001` 及衍生 `Kissky/ArknightsDPSCALC`。)* | **允许 clone 学习公式模型**。不直接搬运其陈旧常规模式单卡特判代码，基于其数学模型自研纯 TS 卫戍通用乘区引擎，保留 MIT 致谢。 |
| **卫戍同人复刻（强警惕）** | **Stronghold-Protocol**<br>`https://github.com/sganggs/Stronghold-Protocol` | **GPL-3.0-or-later**<br>*(含 Spine 例外，素材非商)* | `tools/build-data.mjs`（解包自动抽取逻辑）、`server/sim/damage.js`、`buffs.js`、`content/bonds.js` 的卫戍伤害与叠层建模思路。 | **【红线：严禁复制源码】** GPL-3.0 具有强传染性！仅可 clone 本地**只读研读字段映射与架构思路**，严禁复制粘贴任何代码片段进入本项目，所有实现须 Clean-Room 独立重写。 |
| **现役 PC 侧边栏助手** | **StrongholdAssistant** / **ASP_Assistant** / **hongxue-stronghold-companion**<br>`https://github.com/LBEILC/StrongholdAssistant`<br>`https://github.com/Moonfair/ASP_Assistant`<br>`https://github.com/bingyunhe/hongxue-stronghold-companion` | **Apache-2.0**<br>*(个别外挂模块除外)* | 2026-12 持续活跃；可借鉴其阵容分享码格式、Ban/盟约/装备数据结构、以及结合 `ArknightsGameData` + PRTS 的数据更新组织方式。 | **允许 clone 研读与兼容协议参考**；若复用任何 Apache-2.0 代码片段须保留 LICENSE 与 NOTICE 声明。 |
| **状态机与凑羁绊算法** | **arknights-stronghold-protocol-toolkit**<br>`https://github.com/CuteFu/arknights-stronghold-protocol-toolkit`<br>**Alliance-Optimizer**<br>`https://github.com/n1qqq/Arknights---Stronghold-Protocol-Alliance-Optimizer` | **MIT** | 前者提供策略/商店/部署状态机数据结构；后者提供理论最大盟约点亮组合的集合覆盖搜索算法。 | **允许 clone 学习并借鉴算法思路**，按 MIT 协议标注来源。 |
| **无显式协议参考项目** | `Eltik/myrtle` *(License TBD)*、`Ray144165154/arkdps`、`WhoAteMyCQQkie/ArknightsDpsCompare`、`ZePhYr-CuP/stronghold-stack-planner` *(站位与叠层交互)*、`CCCGshovel/Arknights_weishu_bantool`、`66jiujiu99/weishu-tool`、`GBDJXB/Stronghold-Protocol-Next` | **无正式 LICENSE（默认保留全部权利）** | 仅观察站位排布交互思路（如 `stronghold-stack-planner`）、DPS 曲线呈现方式与 Ban 面板交互细节。 | **【红线：仅看思路，绝不抄代码】** 无显式协议受默认版权保护，严禁复制代码或脚本。 |
| **官方解包与素材镜像** | `ArknightsAssets/ArknightsGamedata`<br>`Kengxxiao/ArknightsGameData`<br>`Yuanyan3060/ArknightsGameResource` | 游戏解包数据（鹰角网络版权，仅限非商个人研究） | 作为 `torappu.prts.wiki` 的自动备份解包源与干员/装备头像素材源。*(注：`Kengxxiao/ArknightsGameData_YoStar` 已于 2025-11 停更且外服滞后，不采用。)* | 严禁商用；客户端仅作个人辅助与私下分享，素材按需本地缓存，不建公开图床或二次分发原始解包站。 |

### 2.3 推荐 Monorepo 仓库目录结构

```text
f:\weishuxieyi\
├── docs/
│   ├── WORK_PLAN.md                    # 本文档：主工作方案
│   └── MECHANICS_VERIFICATION_LOG.md   # 游戏内待实测边界机制核验记录表
├── data/
│   ├── snapshots/                      # 按赛季/补丁归档的历史官方解包切片（防旧节点被删）
│   │   └── act3autochess_V3_1_1/
│   ├── overrides/                      # 人工机制补丁与配置层（版本可控）
│   │   ├── ban_rules.yaml              # 主/副盟约分组、动态 Ban 配额与免疫列表
│   │   ├── mechanics_overrides.yaml    # PRTS 勘误（真伤/乘算备注、通讯机空集规则、待测开关）
│   │   └── slang_dict.json             # 社区黑话与 ASR 谐音归一化词典
│   ├── archetypes/                     # 提炼并校验通过的玩法主卡（按赛季分目录）
│   │   ├── drafts/                     # 【M5 扩展】Agent 启发式理论推演草稿区（theorycrafted，与正式卡隔离）
│   │   └── transition_modules/         # 【M5 扩展】可复用的前中期（1~4阶）道中过渡/叠层模块库
│   └── dist/                           # 构建产物：直接发布供双端客户端拉取或手动导入
│       ├── data_version.txt
│       ├── manifest.json
│       └── stronghold_bundle_latest.json
├── skills/                             # 【M5 扩展】外部强推理 Agent 可挂载的项目级 Skill
│   └── stronghold-strategist/
│       └── SKILL.md                    # 启发式联想攻略研发规范与 5 步推演工作流
├── packages/
│   ├── engine/                         # 【纯 TypeScript 核心计算引擎，零 DOM/平台依赖】
│   │   ├── src/
│   │   │   ├── schema/                 # 静态数据包与状态类型定义（Zod / TS Interfaces）
│   │   │   ├── ban/                    # Ban 位集合禁用推导 & 剩余卡池统计
│   │   │   ├── stacking/               # 公式化参数叠层计算器（含四合院预设与拓扑模型）
│   │   │   ├── dps/                    # 四段面板 + 破甲/法穿 + 30fps 攻速帧 + 卫戍动态乘区
│   │   │   ├── retrieval/              # 双向检索 + 多步链式搜索 + 经济期望扩展接口
│   │   │   └── recommender/            # 确定性流派规则匹配、打分与 DeepSeek 上下文打包器
│   │   └── tests/                      # Vitest 单元测试（含白/金华法琳 105 vs 84、魔王空集必出等用例）
│   ├── agent-bridge/                   # 【M5 扩展】轻薄 CLI + 可选本地 MCP Server，向外部 Agent 暴露引擎与知识库
│   └── app/                            # 【双端共享 React + Vite + AntV G6 v5 主前端】
│       └── src/
│           ├── platform/               # PlatformAdapter 接口 + Web/Tauri/Capacitor 适配器
│           ├── store/                  # Zustand 状态（Ban 表、本数 L、数据包、自定义参数）
│           ├── graph/                  # G6 v5 纯 Canvas 节点绘制、关系网与思维导图布局配置
│           ├── panels/                 # PC 右侧抽屉 / Android 底部 BottomSheet（计算器与详情）
│           └── ai/                     # 可选按需 DeepSeek 深聊组件（默认关闭不联网）
├── apps/
│   ├── desktop/                        # Tauri 2.0 Windows (.exe) 壳工程
│   └── mobile/                         # Capacitor Android (.apk) 壳工程
└── pipeline/                           # 【独立离线 Python 数据同步与攻略提炼 CLI】
    ├── config/
    │   ├── sources.yaml                # B站白名单 UP 主、NGA 版块 fid、限流参数
    │   └── patch_watermark.yaml        # 版本大改时间水位线与 Changelog 配置（一等公民）
    ├── gamedata/                       # 解包同步、versionInfoDict 动态探测、Patch Diff、PRTS API 拉取
    ├── collectors/                     # bilibili.py / nga.py / heybox_share.py + userscript/
    ├── extractors/                     # asr_funasr.py（含 hotword.txt 生成）/ vlm_image.py / llm_deepseek.py
    ├── validators/                     # 黑话归一化、规则库防幻觉交叉校验、数值真值覆盖
    └── cli.py                          # 统一入口：sync / diff / crawl / extract / validate / build-bundle
```

---

## 3. 数据层设计：官方解包 + PRTS 补丁 + 静态数据包 Schema

### 3.1 三层数据融合策略
1. **核心机读主源（官方解包 JSON）**：
   - **首选源**：`https://torappu.prts.wiki/gamedata/latest/excel/`（国内直连极快、无限流；轮询仅拉 85B 的 `data_version.txt`，监测 `VersionControl` / `Change` 变动后再拉取约 10.4MB 的 `activity_table.json` 与 `character_table.json`）。
   - **备份源**：`https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/cn/gamedata/excel/`（CI 更新最快，小时级同步）；基准校验源：`Kengxxiao/ArknightsGameData`。
   - **严禁硬编码活动与版本键**：卫戍数据无独立 `auto_chess_table.json`，全部内嵌于 `activity_table.json` 中，且历史期曾发生 `activity.AUTOCHESS_SEASON.act1autochess` → `activity.AUTOCHESS.act3autochess.<versionId>` 的破坏性迁移并删除旧节点。因此同步脚本必须：
     1. 从 `autoChessData.versionInfoDict` 按 `sortId` / `startTime` 动态解析最新 `activityId` 与 `versionId`（如当前 `act3autochess` 下同时并存 `V3_1` 与 `V3_1_1`，须精确锁定最新键 `V3_1_1`）；
     2. 每次同步将当前版本切片归档至 `data/snapshots/` 防止未来官方删除旧表导致 Diff 失效。
   - **核心 37 子表提取映射（`activity.AUTOCHESS.act3autochess.<versionId>`）**：
     - 盟约（26）：`bondInfoDict` + `effectDescParamDataDict` + `effectInfoDataDict` + `effectBuffInfoDataDict`（直接抽取 `blackboard` 底层系数，如 `atk_base: 0.23`、`atk_per_stack: 0.009`、`ep_break_recover_speed_max: 30.0`）。
     - 干员与特质（156 商店卡 = 154 可见 + 2 策略隐藏；312 普通+精锐；12 自选槽）：`charShopChessDatas`（`chessLevel`/`backupCharId`/`isHidden`/默认技能与模组）+ `charChessDataDict`（`bondIds`/`garrisonIds`/升阶数/装备槽）+ `garrisonDataDict`（345 条，含 `eventTypeDesc`/`effectType`/`blackboard`）+ `shopCharChessInfoData` + `diyChessDict`。
     - 装备（70 商店件 / 116 含进阶）：`trapShopChessDatas` + `trapChessDataDict`（`canGiveBond`/`giveBondId`/`canFuse`/`fuseWith`/`fuseResult`）+ `effectInfoDataDict`。
     - 策略与模式：`autoChessData.bandDataDict`（61 策略）+ `bandDataListDict` + `skillInfoDataDict`（73）+ `modeDataDict`（26 模式静态 `activeBondIdList`/`inactiveBondIdList`）+ `bossInfoDict`（16）+ `effectChoiceInfoDict`（95）+ `battleDataDict`（15）。
     - 联表：`character_table.json`（`charId` → 中文名/星级/职业/子职业/白值属性），按需联 `skill_table.json` / `uniequip_table.json`。
2. **PRTS MediaWiki 人工勘误补充层**：
   - 调用 `https://prts.wiki/api.php?action=query&prop=revisions&rvslots=main&format=json`（**必须携带规范 Bot UA 或完整浏览器 UA + `Accept: application/json`**，避免触发 Tengine WAF 403 拦截；严格限流）。
   - 仅抓取高价值人工补充页：`卫戍协议·规程/更新记录`、`卫戍协议/帮助v2` 与 `PRTS盟约记录/*`，用于核对官方文案勘误（如“流失生命值”实为真实伤害、策略直接乘算/加算备注、隐藏检索规则）。
3. **本地声明式 `overrides/` 补丁层**：
   - 解决官方客户端 JSON 缺失但局内关键的三类信息：① 动态 Ban 规则配置（主/副盟约显式分组、各模式默认 Ban 数量与免疫列表）；② 富文本公式渲染（解析 `{0:0%}` 与 `<@ba.vup>` 标签）及 PRTS 机制勘误覆写；③ 站位相对向量（如身前/身后/周围 8 格）与未实测边界机制的开关默认值。

### 3.2 核心静态数据包 JSON Schema（`stronghold_bundle_latest.json`）

客户端仅消费经构建与校验后的单一静态数据包（或拆分为 `manifest.json` + `bundle.json`），核心 TypeScript Schema 定义如下：

```typescript
export interface DataBundleManifest {
  schemaVersion: string;           // 如 "1.0.0"，客户端启动校验兼容性
  bundleVersion: string;           // 如 "2026.12.28.1"
  gameDataVersion: string;         // 如 "VersionControl:80.4.0"
  seasonId: string;                // 如 "act3autochess"
  patchVersion: string;            // 如 "V3_1_1"
  patchEffectiveDate: string;      // ISO-8601，如 "2026-12-02T16:00:00+08:00"
  changelogSummary: string[];      // 本次热修/大改要点摘要
  sha256: string;                  // bundle.json 完整校验和
  bundleUrl?: string;              // 可选静态下载地址
}

export type BondCategory = 'core' | 'sub_combat' | 'sub_bench' | 'special';

export interface BondDef {
  bondId: string;                  // 官方键，如 "kjeragShip" / "skillfulShip"
  name: string;                    // 中文名，如 "谢拉格" / "灵巧"
  category: BondCategory;          // 10核心 / 9战斗小盟约 / 3整备小盟约 / 4特殊盟约
  identifier: number;              // 核心盟约 1~10
  activeCounts: number[];          // 如 [3, 6] 或 [2] 或 [1]
  activeType: 'BATTLE' | 'ALL';    // 远见/奇迹/投资人为 ALL（整备区可激活）
  noStack: boolean;                // 调和/协防/独行/绝技为 true
  noSelect: boolean;               // 绝技为 true
  immuneToBan: boolean;            // 协防干员/独行/绝技/常规下调和为 true
  weight: number;                  // 官方 weight（如 10 vs 0）
  transferEquipId?: string;        // 配合变形同构体可转职的装备 ID（18/26 盟约具备）
  buffBlackboard: Record<string, number>; // 如 { atk_base: 0.23, atk_per_stack: 0.009 }
  descRendered: string;            // 已解析占位符与 PRTS 勘误的纯文本/富文本说明
}

export type GarrisonStackKind =
  | 'bond_by_id'                   // 本家定向叠层（转职不改目标）
  | 'bond_self'                    // 自身已激活盟约叠层（吃转职）
  | 'bond_allinrange'              // 范围内干员已激活盟约叠层（吃转职）
  | 'cap_mult'                     // 叠层上限百分比乘算（如凛御银灰、Mon3tr）
  | 'cap_add'                      // 叠层上限固定加算（如薇薇安娜）
  | 'extra_stack_pierce'           // 每次叠层额外加算且穿上限（如阿米娅）
  | 'grant_garrison'               // 赋予目标独立特质（如华法琳赋予 143_a/b）
  | 'other';

export type DirectionSlot =
  | 'self'
  | 'front_1'
  | 'back_1'
  | 'around_8'
  | 'global_same_bond'
  | 'ally_all';

export interface GarrisonDef {
  garrisonId: string;              // 如 "garrison_49" / "garrison_237" / "garrison_143_a"
  garrisonGroupKey?: string;       // 用于判定同名特质共享上限
  isElite: boolean;                // false=白(初始)，true=金(精锐)
  kind: GarrisonStackKind;
  eventTypeDesc: string;           // 如 "持续叠加"
  directionMasks: DirectionSlot[]; // 支持复合朝向，如 V3_1_1 凛御银灰 ['self', 'front_1']、青枳 ['self', 'back_1']
  targetBondIds?: string[];        // bond_by_id 时指定
  filterBondIds?: string[];        // 如凛御银灰 ["kjeragShip", "skillfulShip"]
  baseDelta?: number;              // 单次基础叠层增量 Δ_base
  baseCap?: number;                // 单场基础叠层上限 Cap_base
  maxFactor?: number;              // 乘算上限增量（0.75 / 1.5 / 0.3 / 0.6）
  maxAdd?: number;                 // 固定加算上限增量（7 / 14）
  extraCnt?: number;               // 穿上限额外层数（1 / 2）
  grantedGarrisonId?: string;      // 华法琳/阿米娅等赋予型特质的目标 ID
  descRendered: string;
}

export interface UnitDef {
  chessId: string;
  charId: string;                  // 严格对应解包，如凛御银灰为 "char_1045_svash2"
  name: string;
  tier: 1 | 2 | 3 | 4 | 5 | 6;
  buyCost: number;                 // 1阶2金 / 2~4阶3金 / 5~6阶4金
  sellPrice: number;               // 统一 1 金
  bondIds: string[];               // 【顺序严格保真】bondIds[0] 为第一盟约（定向检索锚点）
  coreBondIds: string[];           // 冗余预计算：Core(x)
  subBondIds: string[];            // 冗余预计算：Sub(x)
  isHidden: boolean;               // 2名策略专属隐藏干员等
  isSpecialPolicyUnit: boolean;    // 如暴躁铁皮/盟约·辅助干员（简易通讯机候选排除）
  isDiySlot: boolean;              // 是否属于12自选编队槽
  backupCharId?: string;           // 未持有替补干员
  defaultSkillId: string;
  defaultEquipId?: string;
  baseStats: {
    maxHp: number;
    atk: number;
    def: number;
    magicResistance: number;
    baseAttackTime: number;        // 基础攻击间隔（秒），用于 30fps 帧计算
    damageType: 'PHYS' | 'ARTS' | 'TRUE' | 'ELEMENTAL';
  };
  garrisons: {
    normal: GarrisonDef[];         // 白干员可能含多条独立特质（如佩佩 49 + 237）
    elite: GarrisonDef[];          // 金精锐特质
  };
}

export interface EquipDef {
  trapId: string;
  name: string;
  tier: number;
  price: number;
  isNonShop: boolean;
  noMerge: boolean;
  canGiveBond: boolean;            // 变形同构体为 true
  giveBondId?: string;             // 18 种可转职盟约装备对应 ID
  canFuse: boolean;
  fuseWith?: string[];
  fuseResult?: string;
  retrievalKind?: 'comm_device' | 'pager_module' | 'hr_record' | 'beacon' | 'mimic' | 'emergency_ticket';
  buffEffects: Array<{
    stat:
      | 'atk_direct_add'
      | 'atk_direct_mult'
      | 'atk_final_add'
      | 'atk_final_mult'
      | 'aspd'
      | 'def_shred_flat'           // 固定减防 d_flat
      | 'def_shred_pct'            // 百分比减防 d_pct
      | 'def_ignore_flat'          // 固定无视防御 p_flat
      | 'def_ignore_pct'           // 百分比无视防御 p_pct
      | 'res_shred_flat'           // 固定减法抗 r_flat
      | 'res_shred_pct'            // 百分比减法抗 r_pct
      | 'res_ignore_flat'          // 固定无视法抗 q_flat
      | 'res_ignore_pct'           // 百分比无视法抗 q_pct
      | 'indep_dmg';               // 独立增伤/脆弱/易伤 M_indep
    value: number;
    eliteValue?: number;
  }>;
  descRendered: string;
}

export interface StrategyDef {
  bandId: string;                  // 严格独立于商店干员实体，防佩佩/华法琳/阿米娅概念混淆
  name: string;                    // 如 "博学多通" / "重点监护" / "众志合一"
  initiatorCharId?: string;
  hp: number;
  effectsDesc: string;
  mechanicsNotes?: string;         // PRTS 乘算/加算勘误备注
}

export interface ArchetypeCard {
  archetypeId: string;
  title: string;                   // 如 "四合院灵巧萨尔贡转职叠层流"
  /** 玩法来源治理字段：区分社区采集、人工撰写与 M5 强推理 Agent 合成 */
  origin: 'community_extracted' | 'manual' | 'agent_synthesized';
  /** 验证状态治理字段：理论构筑与实战攻略严格隔离，客户端带徽章区分且支持开关过滤/打分降权 */
  verificationStatus: 'verified' | 'needs_review' | 'theorycrafted';
  /** 局外预设/Box 门槛（如 "需本人持有冻河并在局外手动切为2技能【意欲呼啸之心】"） */
  pregameRequirements?: string[];
  /** 知识图谱联想关联的近亲流派 ID 列表 */
  relatedArchetypeIds?: string[];
  /** 复用的前中期（1~4 阶）道中过渡/叠层模块 ID 列表 */
  reusedTransitionModuleIds?: string[];
  /** 不同 Ban 位分支下的道中补全、叠层与检索方案（供 M5 推演与局内分支切换） */
  banBranches?: Array<{
    branchName: string;            // 如 "精准被Ban + 无关大盟约缩池分支"
    extraBans: string[];           // 相对核心必活前提之外的额外 Ban 盟约
    earlyMidPlan: string;          // 1~4 阶过渡与稳血节奏
    stackers: string[];            // 本分支核心叠层干员 ID
    searchAnchors: string[];       // 本分支高性价比第一盟约检索锚点
    pivotTargets: string[];        // 本分支不胡时的平滑转阵 archetypeId
  }>;
  meta: {
    seasonId: string;
    patchVersion: string;          // 如 "act3autochess:V3_1_1"
    patchEffectiveDate: string;
    applicableModes: string[];
    status: 'active' | 'needs_review' | 'deprecated'; // 版本生命周期状态
    confidence: number;            // 0~1
    freshnessWeight: number;       // 时间衰减权重
  };
  banConstraints: {
    mustAliveBonds: string[];      // 硬性不被 Ban 盟约
    mustAliveUnits: string[];      // 硬性存活干员（按多核心推论校验）
    favorableBans: string[];       // 反向利好 Ban 位（压缩 4~6 阶或检索池）
    pivotTargets: string[];        // 关键卡被 Ban/不胡时的平滑转阵 archetypeId
  };
  startupAndEconomy: {
    recommendedStrategies: string[]; // bandId 列表（T0/备选）
    recommendedDiyUnits: string[];   // 必带自选干员（标注是否吃核心 Ban）
    earlyTransition: string;
    levelingRhythm: string;        // 如 "卡4本寻呼 / 速5本找四合院"
  };
  stackingEngine: {
    primaryBonds: string[];
    secondaryBonds: string[];
    coreUnits: Array<{
      charId: string;
      preferRank: 'normal' | 'elite' | 'either'; // 如白华法琳标 "normal" 防降次
      role: 'stacker' | 'cap_mult' | 'cap_add' | 'extra_pierce' | 'grant_stacker';
      note?: string;
    }>;
    positionTopology: Array<{
      fromCharId: string;
      toCharId: string;
      relation: 'front_of' | 'back_of' | 'around_8';
    }>;
  };
  transferAndRetrieval: {
    transfers: Array<{ carrierCharId: string; equipId: string; targetBondId: string }>;
    retrievalChains: Array<{
      anchorCharId: string;
      tool: 'comm_device' | 'pager_module' | 'hr_record' | 'beacon' | 'mimic';
      targetLevelL: number;
      targetCharIds: string[];
      note?: string;
    }>;
    keyFusions: string[];
  };
  terminalCarries: {
    mainCarries: string[];
    subCarries: string[];
    substitutes: Record<string, string[]>;
    requires9PopDoc: boolean;      // 是否依赖人事部文档（9人口门槛）
  };
  pitfallsAndCounters: {
    pitfalls: string[];
    bossCounters: Array<{ bossId?: string; tip: string }>;
  };
  sources: Array<{
    platform: 'bilibili' | 'nga' | 'heybox' | 'prts' | 'agent_synthesis';
    author: string;
    title: string;
    url: string;
    publishedAt: string;
    timestamps?: string[];
    conflictNote?: string;         // 多攻略分歧显式说明
  }>;
}

/** 可跨流派复用的 1~4 阶打工稳血与提前叠层过渡模块（供 Agent 启发式联想拼装） */
export interface TransitionModule {
  moduleId: string;                // 如 "tm_kjerag_swift_early_1_4"
  name: string;                    // 如 "谢拉格+迅捷 1~4 阶冻结稳血与双叠过渡组"
  stageRange: '1-3' | '3-4' | '1-4';
  coveredBonds: string[];          // 覆盖点亮或提前叠层的盟约 ID
  requiredAliveBonds: string[];    // 启用该模块的硬性不被 Ban 盟约
  coreUnits: Array<{
    charId: string;
    tier: 1 | 2 | 3 | 4;
    role: 'early_carry' | 'bond_bridge' | 'pre_stacker' | 'econ' | 'search_engine';
    note: string;
  }>;
  econAndPositionTips: string[];   // 如 "3阶青枳贴身站位双叠雪猎/初雪"、"2阶雪猎早留3张合精锐"
  reusableByArchetypes: string[];  // 适配流派标签或 archetypeId
}

export interface ModeDef {
  modeId: string;                  // 如 "mode_multi_funny"（标准模拟）等
  name: string;
  activeBondIdList: string[];
  inactiveBondIdList: string[];    // 模式静态屏蔽盟约（合入 4.1 Ban 推演基线）
  defaultBanQuota?: {
    coreBanCount: number;
    subBanCount: number;
  };
}

/** 承接第 8.2 节待实测边界机制的显式可配置开关，可随数据包 overrides 热更锁定 */
export interface MechanicsConfig {
  multiCapMultMode: 'additive_in_bucket' | 'multiplicative_chain';
  capRemainderMode: 'truncate_to_cap' | 'allow_overflow' | 'strict_floor';
  warfarinMixedCapShared: boolean; // 金(143_b)与白(143_a)华法琳同朝向同一干员是否共享上限
  pepeBackAmiyaTarget: 'pepe' | 'back_unit'; // 佩佩 garrison_237 吃朝向谁的阿米娅
  retrievalSamplingWeight: 'uniform' | 'remaining_copies';
}

/** 客户端消费的顶层静态数据包根容器（stronghold_bundle_latest.json） */
export interface StrongholdBundle {
  manifest: DataBundleManifest;
  modes: ModeDef[];
  bonds: BondDef[];
  units: UnitDef[];
  equips: EquipDef[];
  strategies: StrategyDef[];
  archetypes: ArchetypeCard[];
  transitionModules?: TransitionModule[]; // M5 可选扩展模块库
  mechanicsConfig: MechanicsConfig;
}
```

### 3.3 离线数据包热更新与断网兜底流程
1. **首次启动**：加载打包进 `.exe` / `.apk` 静态资源中的内嵌兜底包。
2. **一键热更（唯一联网入口）**：用户点击「检查更新」→ 拉取 85B `data_version.txt` 或 `manifest.json` 对比 `bundleVersion` → 若有新版则下载 `stronghold_bundle_latest.json` → 校验 `SHA-256` 与 `schemaVersion` → 原子写入本地磁盘（Tauri `appDataDir` / Capacitor `Directory.Data` + `IndexedDB` 索引）→ 即时重载引擎与图谱，零重启。
3. **纯断网手动导入**：支持从朋友微信/QQ 接收的 `.json` 文件经系统文件选择器导入，走同一套 Schema 校验与落盘链路。

---

## 4. 核心计算引擎详细设计（`packages/engine` 纯 TypeScript）

### 4.1 Ban 位与卡池剩余推演模块

1. **26 盟约标准分类（`act3autochess V3_1_1` 已查证）**：
   - **10 个核心盟约（大盟约，`identifier 1~10`，3/6 人激活，每阵营固定 10 名干员）**：炎、萨尔贡、维多利亚、谢拉格、阿戈尔、叙拉古、卡西米尔、乌萨斯、伊比利亚、莱塔尼亚。*(注：拉特兰已在规程主模式轮换出池，新增乌萨斯/伊比利亚/莱塔尼亚。)*
   - **12 个可叠层附加盟约（小盟约，`noStack=false`）**：
     - 战斗类（9 个，2 人激活）：精准、迅捷、灵巧、坚守、助力、突袭、不屈、聚合、奥术；
     - 整备区可激活类（3 个，`activeType=ALL`）：远见（2 人）、奇迹（2 人）、投资人（3 人，`weight=0`）。
   - **4 个不可叠层特殊盟约（`noStack=true, weight=0`）**：调和（1 人，核心盟约激活数 +1 且吃已激活核心效果）、协防干员（2 人，`fallbackBondId`）、独行（仅 1 人在场生效）、绝技（2/5 名精锐干员，`noSelect=true`）。
2. **模式静态屏蔽 + 动态手选 Ban 合并**：
   - 先合并所选模式的 `modeDataDict.inactiveBondIdList`（如标准模拟 `mode_multi_funny` 固定屏蔽：阿戈尔、卡西米尔、灵巧、奇迹、投资人、突袭、独行、绝技；险境/绝境/终极开放全 26 盟约），再并入玩家开局手动点选的动态禁用集 $Ban_C$（核心）与 $Ban_S$（非核心）。
3. **干员禁用精确集合逻辑**：
   - 设干员 $x$ 的核心盟约集为 $Core(x)$，非核心盟约集为 $Sub(x)$：
     - 若 $Core(x) \neq \emptyset$：**当且仅当 $Core(x) \subseteq Ban_C$**（所属全部核心盟约均被禁）时，干员 $x$ 被禁用。
       - *多核心存活高亮推论*：锏 `[谢拉格, 卡西米尔, 莱塔尼亚]`、薇薇安娜 `[莱塔尼亚, 卡西米尔, 奥术]`、烛煌 `[炎, 维多利亚, 迅捷]`、哈洛德 `[维多利亚, 谢拉格]`、复奏 `[莱塔尼亚, 叙拉古, 奇迹]` 等干员，**只要任一核心盟约存活即留在牌库中**。
     - 若 $Core(x) = \emptyset$：**当且仅当 $Sub(x) \subseteq Ban_S$**（所属全部非核心盟约均被禁）时被禁用。
     - **免疫 Ban 规则**：`协防干员、独行、绝技`（及常规模式下的 `调和`）永不被禁，因此 Mon3tr、缪尔赛思、魔王、塞雷娅、夜莺等无核心常驻干员恒存活。
     - **自选编队（V/VI 阶各 0~2 名）**：按所属势力分配本赛季核心盟约，无匹配归入 `协防干员`；若分配的核心盟约被禁，则在面板中标注“本局自选不可用”。
4. **实时牌库统计输出**：
   - 基于 `V3_1_1` 154 名可见商店干员（1~6 阶分别为 `20 / 24 / 26 / 27 / 31 / 26` 名，另含 2 策略隐藏卡与 12 自选槽），输出各阶存活干员数、阶次压缩百分比以及每个「第一盟约」下的存活干员清单。

### 4.2 公式化参数叠层计算器（本家 + 转职 + 通用 + “四合院”模型）

1. **三类叠层机制统一抽象**：
   - **本家定向叠层（`bond_by_id`）**：硬编码目标 `bond_id`（如初雪/圣聆初雪只叠谢拉格、荒芜拉普兰德只叠叙拉古、夕只叠炎/奥术），**佩戴转职装备不改变其叠层目标**。
   - **自身/范围激活叠层（`bond_self` / `bond_allinrange`）→ 转职叠层本质**：
     - 道具 **`变形同构体`（6 阶，$3，`canGiveBond=true`，亦可通过策略【变形同构】每 5 回合或 6 阶缪尔赛思获取）** 与带有 `giveBondId` 的装备同戴，可为干员**新增**目标盟约（不覆盖原盟约、**不改变第一盟约**）。
     - **完整可转职盟约（18/26）**：全部 10 大盟约（炎国短刀、维式重锤系列×6、阿戈尔重刃、萨尔贡浓茶、伊比利亚骨刺刀、莱塔尼亚小鼓、谢拉格不融冰、叙拉古正装、卡西米尔竞技旗、乌萨斯呼吸器）+ 8 小盟约（坚守盾牌、不屈弹射器、聚合急救箱、灵巧涡轮手套、精准狙击镜、迅捷作战粮、奥术法阵、突袭手雷）。
     - **不可转职盟约（8/26）**：远见、奇迹、投资人、助力、调和、协防干员、独行、绝技。
     - 携带者触发自身激活盟约叠层（如佩佩、华法琳赋予、锏、帕拉斯、空弦、渡桥、青枳、霍尔海雅、余、多功能补剂）时，**所有已激活的新增转职盟约同步全额吃满叠层**。
   - **通用叠层与增幅器**：全激活叠层（助力休整 +2/+4、魔王核心 +10/+20、淬羽赫默、镜匠、星源/夏栎等）与上限/穿上限增幅器。
2. **关键干员精确参数表（`V3_1_1` 实测，严格区分商店干员与策略实体）**：
   > **实体校验要点**：当前规程池为 5 阶异格 **`凛御银灰` (`char_1045_svash2`)**（非原版银灰），且 `V3_1_1` 已将凛御银灰强化为**自身及身前一格**（`V3_1` 仅身前一格）；佩佩/华法琳/阿米娅同名策略须在独立 `StrategyDef` 实体中处理。

   | 干员（阶/盟约） | 关键特质（白 → 金精锐） | 底层 `blackboard` 与建模要点 |
   | :--- | :--- | :--- |
   | **佩佩** (5阶 `萨尔贡,灵巧`) | 周围 8 格敌我沉睡/眩晕时，自身及身后一格已激活盟约 `+1(上限9) → +2(上限18)` | 拆为 **两条独立特质** `garrison_49`（`bond_self`）与 `garrison_237`（`bond_allinrange` 身后一格），**各自独立计算 9/18 上限**；佩佩前、银灰后站位可双吃灵巧并同时叠萨尔贡+谢拉格+投资人+转职盟约。 |
   | **凛御银灰** (5阶 `谢拉格,灵巧,投资人`) | 自身及身前一格【谢拉格】【灵巧】干员每场叠层上限 `+75% → +150%` | `max_factor = 0.75 / 1.5`，`filter_bond_ids = [kjeragShip, skillfulShip]`，**百分比乘算上限**。 |
   | **华法琳** (4阶 `灵巧,聚合`) | 赋予身前一格干员特质：开技能使自身已激活盟约 `+1(上限7) → +2(上限14)` | 赋予独立特质 `garrison_143_a / 143_b`（`bond_self`），与佩佩自身特质上限完全独立，同样可吃凛御银灰上限乘算。 |
   | **阿米娅** (5阶 `奇迹`) | 身前一格干员通过卫戍能力或装备叠层时，每次额外 `+1 → +2`（无视上限） | 赋予 `garrison_235_a / 235_b`，`extra_cnt = 1 / 2`，**纯加算且穿透叠层上限**。 |
   | **Mon3tr** (5阶 `协防干员`) | 周围 8 格上限 `+30% → +60%` | `max_factor = 0.3 / 0.6`（乘算，且免疫 Ban）。 |
   | **薇薇安娜** (5阶 `莱塔尼亚,卡西米尔,奥术`) | 全图同盟约其他干员上限 `+7 → +14` | `max_add = 7 / 14`（固定加算）。 |

3. **核心叠层数学公式与“白/金华法琳 × 阿米娅”防降次验证**：
   - 规则基准（PRTS `帮助v2` 已查证）：多上限效果叠加时**优先乘算**，小数**向下取整**；多个**同名特质**叠于同一干员时同时生效但**共享上限**。
   - **单条战斗特质有效上限**：
     $$\text{Cap}_{\text{eff}} = \left\lfloor \text{Cap}_{\text{base}} \times M_{\text{mult}} \right\rfloor + \sum \text{max\_add}$$
     其中默认 $M_{\text{mult}} = 1 + \sum \text{max\_factor}$（并在引擎 `MechanicsConfig.multiCapMultMode` 中提供 `'additive_in_bucket' | 'multiplicative_chain'` 开关，兼容待实测的银灰+Mon3tr 叠加边界）。
   - **触顶触发次数 $K$、基础产出 $\text{BaseTotal}$ 与含穿上限总产出 $\text{Total}$**：
     $$\text{Total} = \text{BaseTotal} + K \times E$$
     其中 $E = \sum \text{extra\_cnt}$（如 $m$ 名阿米娅），$K$ 与 $\text{BaseTotal}$ 由 `MechanicsConfig.capRemainderMode` 控制（以 `Cap_eff = 17, Δ_base = 2` 为例）：
     - `'truncate_to_cap'`（默认，触顶残留截断为剩余差额）：$K = \left\lceil \text{Cap}_{\text{eff}} / \Delta_{\text{base}} \right\rceil$，$\text{BaseTotal} = \text{Cap}_{\text{eff}}$（示例：$K=9$，第 9 次仅 +1，基础 17）；
     - `'allow_overflow'`（触顶最后一次满额溢出）：$K = \left\lceil \text{Cap}_{\text{eff}} / \Delta_{\text{base}} \right\rceil$，$\text{BaseTotal} = K \times \Delta_{\text{base}}$（示例：$K=9$，第 9 次满额 +2，基础 18）；
     - `'strict_floor'`（保守向下整除，不足单次增量不触发）：$K = \left\lfloor \text{Cap}_{\text{eff}} / \Delta_{\text{base}} \right\rfloor$，$\text{BaseTotal} = K \times \Delta_{\text{base}}$（示例：$K=8$，基础 16）。
   - **内置核心校验案例（白华法琳 vs 金华法琳防误合预警）**：
     当场上存在金薇薇安娜（`max_add = +14`）与双金阿米娅（$E = 2 + 2 = 4$）时（两种情况均可整除，三种 `capRemainderMode` 结果一致）：
     - **白华法琳**（$\Delta_{\text{base}}=1,\ \text{Cap}_{\text{eff}}=7+14=21 \Rightarrow K=21,\ \text{BaseTotal}=21$）：单场总产出 $= 21 + 21 \times 4 = 21 \times (1+4) = \mathbf{105}$ 层；
     - **金华法琳**（$\Delta_{\text{base}}=2,\ \text{Cap}_{\text{eff}}=14+14=28 \Rightarrow K=14,\ \text{BaseTotal}=28$）：单场总产出 $= 28 + 14 \times 4 = 14 \times (2+4) = \mathbf{84}$ 层。
     - 计算器在检测到 `白卡总产出 > 金卡总产出` 时，自动在 UI 高亮弹出**「严禁合金降次预警（105 层 → 84 层，净亏 21 层）」**。

### 4.3 DPS 乘区计算器（纯 TS 通用乘区模型）

参考 `xulai1001/akdata`（MIT）四段面板、破甲与 30fps 攻速帧模型，原生接入《卫戍协议》动态叠层乘区（直接消费 4.2 输出的盟约层数 $S_b$ 与解包 `blackboard` 系数）：

1. **四段面板攻击力公式**：
   $$\text{ATK}_{\text{panel}} = \left[ \left(\text{ATK}_{\text{base}} + \sum \Delta_{\text{direct\_add}}\right) \times \left(1 + \sum r_{\text{direct\_mult}}\right) + \sum \Delta_{\text{final\_add}} \right] \times \prod r_{\text{final\_mult}}$$
   - **卫戍动态乘区注入**：每个已激活盟约 $b$ 在层数 $S_b$ 下的动态加成（如 $r_b(S_b) = \text{atk\_base} + S_b \times \text{atk\_per\_stack}$）、装备词条、策略词条（依据 PRTS 勘误标记精确落入直接乘算或最终乘算槽）均支持可视化拆解，让玩家一目了然「当前再多叠 10 层 vs 换一件独立增伤/破甲装备」的边际收益。
2. **破甲与法穿结算顺序（先固定减 → 再百分比减 → 再固定无视 → 最后百分比无视）**：
   $$\text{DEF}_{\text{eff}} = \max\left(0,\ \left(\text{DEF}_{\text{enemy}} - d_{\text{flat}}\right) \times \prod(1 - d_{\text{pct}}) - p_{\text{flat}}\right) \times \prod(1 - p_{\text{pct}})$$
   $$\text{RES}_{\text{eff}} = \text{clamp}_{[0,100]}\left(\left(\text{RES}_{\text{enemy}} - r_{\text{flat}}\right) \times \prod(1 - r_{\text{pct}}) - q_{\text{flat}}\right) \times \prod(1 - q_{\text{pct}})$$
3. **单次伤害与独立乘区（含 5% 抛光保底）**：
   - 物理：$D_{\text{phys}} = \max\left(0.05 \times \text{ATK}_{\text{panel}} \times M_{\text{skill}},\ (\text{ATK}_{\text{panel}} \times M_{\text{skill}} - \text{DEF}_{\text{eff}}) \times \prod M_{\text{indep}}\right)$
   - 法术：$D_{\text{arts}} = \max\left(0.05 \times \text{ATK}_{\text{panel}} \times M_{\text{skill}},\ \text{ATK}_{\text{panel}} \times M_{\text{skill}} \times (1 - \text{RES}_{\text{eff}}/100) \times \prod M_{\text{indep}}\right)$
   - 真实伤害：$D_{\text{true}} = \text{ATK}_{\text{panel}} \times M_{\text{skill}} \times \prod M_{\text{true\_indep}}$
4. **30 FPS 攻速帧间隔模型**：
   $$F_{\text{atk}} = \text{round}\left( \frac{T_{\text{base}} \times 30}{\text{clamp}(100 + \text{ASPD}_{\text{bonus}},\ 20,\ 600) / 100} \right), \qquad T_{\text{actual}} = \frac{F_{\text{atk}}}{30}$$
   $$\text{DPS} = \frac{D_{\text{hit}} \times N_{\text{hits}}}{T_{\text{actual}}}$$
   *(注：$\text{ASPD}_{\text{bonus}}$ 为总攻速加成，与 `xulai1001/akdata` 的 `round(基础间隔 × 30 / ((100 + 攻速加成)/100)) / 30` 模型完全一致。)*
   - UI 额外输出**「攻速帧档位提示」**（当前每击帧数 $F_{\text{atk}}$、再补多少点攻速即可压低 1 帧）及对不同敌方防御/法抗的曲线对比。

### 4.4 定向检索计算器（双向检索 + 多步链式推演 + 经济期望扩展接口）

1. **全量检索载体建模（`V3_1_1` 已查证）**：
   - **第一盟约系**（强提示：**`变形同构体` 不改变 `bondIds[0]`**）：
     - `简易通讯机`（2 阶，$2）：销毁锚点 $u$，随机得 1 名（进阶 2 名）候选集干员；**官方隐藏空集规则：若候选集 $C = \emptyset$，100% 改为返回锚点 $u$ 的同名干员**（经典应用：对 6 阶`魔王`（第一盟约`调和`）用通讯机，因池内排除策略特卡后空集，**100% 必出魔王同名卡**，进阶通讯机直接秒合精锐）。
     - `寻呼模块`（4 阶，$4，不合并）与杰西卡【集结指示】：展示至多 3 名不重复候选干员，免费 3 选 1。
     - `人事部记录`（5 阶，$3，不合并）：立即特殊刷新，优先出拥有目标第一盟约且 `tier ≤ L` 的干员。
   - **等阶系**：
     - `信标`（5 阶，$3）：展示 2 名同等阶干员 2 选 1（同盟模式还赠原干员给队友）；高阶在 5 核心被 Ban 后命中率大幅飙升。
     - `拟态物质`（5 阶，$4）：已持有 $\ge 2$ 名初始卡时 **100% 复制第 3 张合精锐**，否则随机同阶。
     - `吉星`（白特招 1 阶 / 金特招 5 阶）、雅拉【人才锁定】（必带 $L+1$ 阶）。
   - **特定池系**：`歌蕾蒂娅`（4 人固定池 `{幽灵鲨, 安哲拉, 深巡, 斯卡蒂}`）、`灵知`（特刷必出谢拉格）、`渡桥`（优先出在场干员）、`佩佩/杜遥夜/贾维` 阵营策略。
2. **候选池缩池与概率计算公式**：
   - 给定本局存活集 $U_{\text{alive}}(Ban)$、调度中心等级 $L$、锚点干员 $u$（第一盟约 $b_1 = \text{bondIds}[0]$）：
     $$C(u, L, Ban) = \{ x \in U_{\text{alive}}(Ban) \mid b_1 \in \text{bonds}(x),\ \text{tier}(x) \le L,\ x \notin U_{\text{special}},\ x \neq u \}$$
   - `简易通讯机` 命中目标 $t$ 概率：若 $|C|=0$，仅 $t=u$ 时 $P=1$；否则 $P_{\text{comm}}(t) = \frac{w(t)}{\sum_{x \in C} w(x)}$。
   - `寻呼模块`（3 选 1）命中概率：在无加权等权模式下 $P_{\text{page}}(t) = \min\left(1, \frac{3}{|C|}\right)$；**只要借助 Ban 表 + 卡本 $L$ 压缩至 $|C| \le 3$，即达成 100% 必出！**（例如 Ban 炎+谢拉格且卡 4 本时，`投资人`候选池仅剩 2 人，寻呼 100% 锁死）。
3. **双向检索 + 多步链式推演算法**：
   - **正向机会雷达（开局自动扫描）**：遍历所有 $(u \in U_{\text{alive}}, L \in \{1..6\}, \text{tool})$，自动按「100% 必出」与「高概率黄金窗口（$\ge 50\%$）」分类并同步映射到 G6 图谱高亮边。
   - **反向目标反查与多步链式推演**：玩家点选任意目标干员 $t$，在状态图 $V = U_{\text{alive}}$ 上执行深度受限（$k \le 3$ 步，剪枝防环）的有向最短路/Beam Search（以 $-\ln P_{\text{step}}$ + 工具稀有度惩罚为权重），自动规划单步及多步链式路径（例如：`低阶易得锚点 A` $\xrightarrow{\text{压本 } L_1 \text{ 寻呼}}$ `中转锚点 B` $\xrightarrow{\text{升本 } L_2 \text{ 通讯机/信标}}$ `目标核心 t`），并完整展示每一步的候选池明细 $C$。
4. **未来「商店经济与期望金币模型」预留扩展接口**：

```typescript
/** 候选池抽样权重提供者：MVP 默认等权；未来无痛替换为牌库剩余张数加权 */
export interface PoolWeightProvider {
  readonly mode: 'uniform' | 'remaining_copies';
  getUnitWeight(chessId: string, context?: MatchPoolSnapshot): number;
}

export interface MatchPoolSnapshot {
  playMode: 'solo' | 'coop';               // 联机干员份数 ×2，装备不变
  shopLevelL: 1 | 2 | 3 | 4 | 5 | 6;
  tierCopiesLimit: Record<1 | 2 | 3 | 4 | 5 | 6, number>; // 社区推测 24/28/36/32/16/10
  tierRollOdds: Record<1 | 2 | 3 | 4 | 5 | 6, number[]>;  // 各本阶次刷新概率矩阵
  knownOwnedCopies: Record<string, number>;               // 已知场上/手牌消耗计数（精锐占3）
}

/** 商店经济期望估算器扩展点（当前返回 undefined，未来接入后 UI 自动解锁金币列） */
export interface ShopEconomyEstimator {
  estimateDirectRollCost(targetChessId: string, snapshot: MatchPoolSnapshot): {
    expectedRolls: number;
    expectedGoldCost: number;              // 刷新 1 金 + 购买价（2/3/4 金）
    hitProbPerShop: number;                // 结合 1~6 本展示栏位 3/4/4/5/5/5
  };
  estimateChainExpectedGold(chainStepIds: string[], snapshot: MatchPoolSnapshot): {
    totalExpectedGold: number;
    successRate: number;
  };
}
```

### 4.5 玩法思路推荐引擎（确定性规则打分 + 可选按需深聊）

1. **纯本地确定性规则匹配与透明打分（默认 0ms / 0 费用）**：
   - **硬过滤**：检查每张 `ArchetypeCard` 的 `mustAliveBonds` 与 `mustAliveUnits`（经 4.1 多核心规则验证）；若任一必需核心被 Ban，标记为 `blocked` 并精准提示「缺失某某核心，可平转至 `pivotTargets`」。
   - **加权评分公式（满分 100 分，可展开看各维度得分）**：
     $$\text{Score} = 0.35 S_{\text{core}} + 0.20 S_{\text{ban\_bonus}} + 0.20 S_{\text{stack\_cap}} + 0.15 S_{\text{pivot}} + 0.10 S_{\text{freshness}}$$
     - $S_{\text{core}}$：主/副核心、推荐自选位与下位替代完整度；
     - $S_{\text{ban\_bonus}}$：命中 `favorableBans` 及本局触发 100% 必出定向检索红利；
     - $S_{\text{stack\_cap}}$：调用 4.2 引擎估算本局存活组件理论叠层潜力；
     - $S_{\text{pivot}}$：不胡时可平滑转阵的目标流派在本局存活数量；
     - $S_{\text{freshness}}$：攻略版本新鲜度（`needs_review` 卡片自动降权并挂黄色警示标）。
2. **可选「用户自填 API Key 按需深聊」模块**：
   - 设置页提供可选配置项：`API Base URL`（默认 `https://api.deepseek.com/v1`，兼容所有 OpenAI 格式服务）、`Model`（默认 `deepseek-chat`）、`API Key`（仅存于本机存储，不填则完全隐藏联网能力）。
   - 仅当用户手动点击某局推荐中的**「深入提问（消耗自填 API）」**时，由 `packages/engine/src/recommender/contextPacker.ts` 将本局**已经确定性算出的 JSON 摘要**（剩余盟约、Top 3 流派、100% 检索机会、叠层与 DPS 关键值，严格控制在 ≤ 2.5K tokens）注入 Prompt，让模型围绕“本局第 6 回合发牌偏歪如何转阵”等长尾问题给出建议，彻底避免模型胡编基础规则。

---

## 5. 关系网络 / 思维导图 UI 与双端交互方案

### 5.1 双模态纯 Canvas 图谱设计（AntV G6 v5）
严禁退化为密集网格或纯表格界面，主屏永久以可缩放、可聚焦的视觉图谱为中心：

1. **模态一：盟约-干员-转职-检索关系网络（`force` / `radial` / `dagre` 布局）**
   - **节点视觉编码（纯 Canvas 渲染，移动端稳 60fps）**：
     - 盟约枢纽节点：大圆环（核心盟约粗金边 / 附加盟约蓝青边 / 免疫特殊盟约紫边），直接显示本局剩余人数。
     - 干员节点：圆形头像 + 按 1~6 阶着色的等阶外框 + 精简中文名；多核心干员带双/三色扇形环，叠层核心与定向检索锚点带微型角标。
     - 装备节点：菱形图标，聚焦干员或盟约时按需展开（防画布过载）。
   - **边语义编码**：
     - 实线：干员归属盟约（**第一盟约加粗高亮**，直观提示检索锚点）；
     - 虚线：`变形同构体 + 对应装备` 可转职连接；
     - 发光脉冲箭头：本局 Ban 缩池后形成的 **100% 必出 / 高概率定向检索链路**；
     - 橙色协同弧线：叠层增幅拓扑（如 `凛御银灰 → 佩佩 ← 阿米娅/华法琳`）。
   - **Ban 位手动点选与实时剪枝动画**：
     - 勾选某个被 Ban 盟约的瞬间，引擎在 < 5ms 内重算 $U_{\text{alive}}(Ban)$，通过 G6 `state` 将彻底被禁的盟约与干员平滑切换为 `banned`（支持「半透明置灰」与「一键彻底隐藏剪枝」两种模式）；点击任意节点立即高亮其 1~2 跳子图并淡化其余节点（`dimmed`）。
2. **模态二：流派玩法思维导图（`mindmap` / `compact-box` 布局）**
   - 点击任意推荐流派或核心盟约一键切入思维导图，从根节点向右/两侧辐射展开 5 大分支：
     1. `开局与节奏`（策略、自选编队、升本/压本窗口）；
     2. `叠层引擎`（主力干员、白/金偏好预警、站位相对方向、一键导入叠层计算器）；
     3. `转职与检索链`（锚点第一盟约、等级 $L$、100% 必出链路）；
     4. `终端主C与替代`（一键导入 DPS 乘区计算器）；
     5. `避坑与转阵分支`（点击转阵节点直接跳转到目标流派思维导图）。

### 5.2 PC 宽屏 + Android 竖屏双端自适应布局

| 交互区域 | Windows PC 端（Tauri 2.0 宽屏） | Android 移动端（Capacitor 竖屏触屏） |
| :--- | :--- | :--- |
| **开局手动 Ban 点选** | 顶部/左侧可折叠快捷芯片条（10 大盟约 + 12 小盟约分栏 + 难度预设一键导入），支持右键锁定「本局想玩盟约」。 | 顶部紧凑摘要栏显示已 Ban 数量；点击弹出半屏触控面板，大按钮（$\ge 44\text{px}$）快速连点完成 Ban 勾选后自动收起。 |
| **主图谱画布** | 占主视口 68%~100%，支持滚轮缩放、框选聚焦、快捷键切换「关系网 / 思维导图 / 隐藏已 Ban」。 | 全屏双指捏合缩放、单指拖拽、点击节点自动平滑居中并高亮 1~2 跳子图。 |
| **详情与计算器容器** | **右侧 380~440px 抽屉**（可常驻分栏或一键收起），含 4 个 Tab：`流派推荐` / `叠层计算` / `DPS 乘区` / `定向检索`。 | **底部三段式可拖拽 BottomSheet**：低态（仅露出 Top 1 推荐与 100% 检索提醒条）→ 中态（节点详情/检索候选池明细）→ 高态（完整叠层拓扑与 DPS 曲线面板）。 |
| **系统适配保障** | 支持小窗贴边与快捷键置顶（适合双屏或窗口化游戏旁观）。 | 强制 `text-size-adjust: 100%`、安全区 `env(safe-area-inset-*)` 适配、干员头像首次同步后落盘本地缓存。 |

---

## 6. 独立离线数据与攻略采集提炼流水线（Python CLI）

### 6.1 混合自动化多源采集策略（对齐 #5）

| 数据源 | 采集定位与方式 | 提取管线与风控对策 |
| :--- | :--- | :--- |
| **B站（Bilibili）** | **自动主源**：精选垂类 UP 主白名单增量巡检（`/x/space/wbi/arc/search` 或自建 RSS）+ 赛季/热修关键词时间窗搜索（`/x/web-interface/wbi/search/type`，按 `pubdate`/`stow`）。 | 1. **L0 零费初筛**：按 `patch_effective_date` 硬截断 + 收藏/播放比 + 投币率 + 时长下限，收敛至每版本 Top 30~80 稿件。<br>2. **L1 轻量路由**：调 `/x/web-interface/view/conclusion/get` 官方 AI 总结初筛话题与判重。<br>3. **L2 文本/音频/视觉精抽**：优先拉 `/x/player/wbi/v2` 官方 CC/AI 字幕；无字幕时用 `yt-dlp --cookies-from-browser <browser> -f 30216` 仅下 64kbps m4a（10 分钟约 4~5MB）交由本地 **FunASR（SeACo-Paraformer/Paraformer 热词版）** 转写；同步抓取 `/x/web-interface/view` 简介、`/x/v2/reply/wbi/main` **UP 主置顶评论**（热修勘误高发地）与 `/x/polymer/web-dynamic/v1/opus/detail` 专栏/一图流长图送 VLM 解析。<br>4. **风控防封**：实现 WBI 签名（`nav` → `w_rid/wts`）+ 完整 Cookie（`buvid3/buvid4/SESSDATA/bili_jct`）+ Opus 场景 `bili_ticket` + `curl_cffi` TLS 指纹 + 随机延时与单日低配额，规避 `-352/-412`。 |
| **NGA 玩家社区** | **高稳自动第二源**：明日方舟「罗德岛战斗情报中心」子版块。 | 调用 `thread.php?fid=...&__output=11` / `read.php?tid=...&__output=11` 直出 JSON（携带 `ngaPassportUid/Cid` + 移动端 UA；遇限流截断自动降级 HTML 解析），高效收割高密度回合流程文字攻略。 |
| **小黑盒 / 森空岛 / TapTap** | **低摩擦半自动源**（明确放弃硬磕小黑盒 Native `so` 动态签名 `hkey` 全站爬虫）。 | **方案 A（MVP 首选）**：CLI 接收用户复制的小黑盒分享链接（`api.xiaoheihe.cn/v3/bbs/app/api/web/share?link_id=...` 或 `www.xiaoheihe.cn/a/<id>`），Playwright 轻量提取 H5 分享页内嵌 JSON (`initial_state`) 与原图。<br>**方案 B（日常最稳）**：配套极简油猴脚本/浏览器扩展，浏览网页版时一键导出当前 DOM + 图片投递至本地 CLI 收件箱，直接复用本人浏览器登录态，零风控。 |

### 6.2 「版本大改时间水位线」一等公民设计与配置模板

针对类似 **2026-12-02 重大平衡调整** 或 **序列Ⅱ轮换** 造成旧攻略全面失效的痛点，系统将 **`patch_effective_date`（版本大改时间水位线）** 与本次改动摘要提升为配置与代码的一等公民，在**采集层、Prompt 层、知识库层**形成三层联防：

```yaml
# pipeline/config/patch_watermark.yaml
season_id: "act3autochess"
patch_version: "V3_1_1"
patch_effective_date: "2026-12-02T16:00:00+08:00"   # 水位线硬截断时间
grace_window_hours: 12                               # 允许极少数抢先实测帖/置顶勘误宽限窗
allow_pinned_errata_rescan: true                     # 允许重扫水位线前白名单稿件的置顶勘误评论

# 自动合并自 pipeline diff 与人工摘要，将直接注入 LLM System Prompt 防搬运旧环境内容
major_changelog_summary:
  - "当前常驻赛季为《卫戍协议·规程》(act3autochess V3_1_1)，拉特兰已轮换出池，新增乌萨斯/伊比利亚/莱塔尼亚。"
  - "2026-12-02 热修：5阶【凛御银灰】叠层上限加成范围由仅身前一格加强为【自身及身前一格】。"
  - "6阶【异客】在本版本为萨尔贡装备产出/输出向，非本家直接叠层主力。"
  - "4阶【华法琳】白/金与【阿米娅】组合存在触发次数差异，禁止默认推荐将华法琳直接合金。"

# 由 pipeline diff 自动生成的变动实体清单，驱动知识库精准标废（needs_review）
changed_entities:
  bonds: []
  units: ["char_1045_svash2"]
  equips: []
```

- **联防 1（采集层硬截断）**：早于 `patch_effective_date - grace_window_hours` 的新发现视频/帖子直接跳过，从源头杜绝旧版本作业混入。
- **联防 2（Prompt 层防旧内容搬运/洗稿）**：提示词显式注入 `patch_effective_date` 与 `major_changelog_summary`，强制模型检查稿件正文是否实质在讲旧版本（例如仍在推荐已出池的拉特兰或旧版凛御银灰站位）；一旦检出即返回 `outdated_content_detected: true` 并拦截入库。
- **联防 3（知识库层 Patch Diff 精准标废）**：大赛季换代将旧赛季全部卡片标为 `deprecated`；赛季内热修仅将引用了 `changed_entities` 的存量玩法卡标为 `needs_review`，触发重扫置顶评论与增量新稿融合。

### 6.3 面向 DeepSeek 等低成本模型的 Prompt 架构与防幻觉校验闭环

1. **漏斗分级降本流程**：
   - `L0 规则初筛`（¥0）：白名单 + 水位线时间截断 + 收藏播放比过滤。
   - `L1 轻量判重与价值打分`（`deepseek-chat`）：仅喂入「标题 + 简介 + B站 AI 总结 / NGA 首楼」，输出 `{is_relevant, is_outdated_repost, novelty_score, archetype_hint}`，过滤水视频与重复作业。
   - `L2 按需精抽`（本地 FunASR ¥0 + `deepseek-chat` JSON Mode + 仅对含“一图流/站位表”图片调用 VLM）：输入打包上下文 `[Meta/水位线/Changelog + 简介 + 置顶评论 + 字幕/ASR + 一图流VLM描述 + 受控合法实体名白名单]`，严格约束输出符合 `ArchetypeCard` Schema 的 JSON，并要求附带 `evidence_quotes`（原文证据句与时间戳）。

2. **L2 精抽 Prompt 核心结构骨架**：
   ```text
   [System]
   你是《明日方舟：卫戍协议·规程》数据工程抽取器。当前生效版本：{patch_version}，水位线日期：{patch_effective_date}。
   本版本重大机制变动如下（任何与此冲突的攻略描述均视为过时内容）：
   {major_changelog_summary}

   严格规则：
   1. 仅允许输出符合下方 JSON Schema 的合法 JSON，严禁输出多余解释。
   2. 所有干员/盟约/装备名称必须严格匹配受控词表（若原文使用黑话，先原样填入 raw_name 并尝试匹配标准名）。
   3. 严禁凭模型记忆脑补未在文本中出现的数值、装备配方或干员归属；未提及的字段留空数组或 null。
   4. 若稿件发布于水位线之后但正文实为旧版本搬运（如提及已轮换盟约或旧机制），必须将 outdated_content_detected 置为 true 并说明理由。
   5. 每条核心结论（叠层核心、转职、避坑点）必须附带原文短证据句或视频时间戳。
   ```

3. **L3 确定性防幻觉校验闭环（Python `validators/`）**：
   - **ASR 热词自动反哺**：每次解包更新自动从 `bundle` 导出全部干员/盟约/装备/策略名称写入 `funasr/hotword.txt`，从源头消除同音错字。
   - **黑话词典 + 实体归一化**：加载 `data/overrides/slang_dict.json`（如 `"弦宝" -> "空弦"`、`"近卫鲨" -> "幽灵鲨"`、`"四合院" -> 佩佩/凛御银灰/华法琳/阿米娅体系`、常见 ASR 谐音）映射为官方 `charId / bondId / trapId`；任何未命中规则库的实体触发一次局部纠错重试，仍失败则拦截进人工审核队列，**严禁裸写库**。
   - **确定性机制与数值覆写**：校验干员所属盟约与等阶、校验转职装备是否具备 `canGiveBond`/`giveBondId`、校验检索锚点是否误把转职盟约当成第一盟约；若攻略口述数值与官方解包 `blackboard` 冲突，**强制以官方解包数值为准**并下调该攻略置信度。
   - **同流派融合**：多篇指向同一流派的校验通过卡片聚合成单张 `ArchetypeCard`，按补丁时间加权融合，不同作者的关键分歧在 `sources[].conflictNote` 中显式并列展示。

4. **全流程成本估算（以 DeepSeek 等低成本模型计）**：
   - `L0` 规则过滤 + 本地 FunASR 转写：**¥0**；
   - `L1` 初筛（~200 篇候选 AI 总结/首楼，~0.5M input tokens）：**< ¥1**；
   - `L2` 精抽（单赛季 Top 50~100 篇高价值攻略全文 + 少量一图流 VLM）：**约 ¥3 ~ ¥15 / 赛季**；
   - 赛季内单次热修增量更新：**约 ¥0.5 ~ ¥2 / 次**。

---

## 7. 赛季与热修维护 SOP

### 7.1 场景 A：赛季内平衡热修（如 2026-12-02 `V3_1` → `V3_1_1` / 12-23 `1.0.2`）

1. **变更监测与快照归档**：运行 `python pipeline/cli.py sync`，脚本拉取 85B `data_version.txt` 发现变更后自动下载最新 `activity_table.json` 与 `character_table.json`，并将新旧切片归档至 `data/snapshots/`。
2. **自动 Patch Diff 与水位线推进**：运行 `python pipeline/cli.py diff --from V3_1 --to V3_1_1`，自动输出变更的盟约、干员、特质 `blackboard` 与装备清单（如检出凛御银灰范围变更），更新 `pipeline/config/patch_watermark.yaml` 的 `patch_effective_date`、`major_changelog_summary` 与 `changed_entities`。
3. **存量精准标废与增量采提**：
   - 自动将依赖 `changed_entities` 的存量玩法卡置为 `needs_review`；
   - 重新导出 FunASR `hotword.txt`；
   - 运行 `python pipeline/cli.py crawl --mode hotfix` 重扫白名单 UP 主置顶勘误评论，并采集水位线之后的新攻略，经 DeepSeek 提炼与防幻觉校验后融合入库。
4. **PRTS 勘误合入与回归打包**：拉取 `卫戍协议·规程/更新记录` 人工确认机制说明写入 `data/overrides/mechanics_overrides.yaml` → 执行 `python pipeline/cli.py build-bundle` 生成新版静态数据包与 `manifest.json` → 运行 `pnpm --filter @weishu/engine test` 全量回归测试 → 发布至静态托管或群内直传 JSON，双端客户端一键热更生效。

### 7.2 场景 B：大赛季换代 / 序列轮换（如序列Ⅰ → 序列Ⅱ，2027-01 修订期后）

1. **解包 Schema 探测与适配**：检查 `autoChessData.versionInfoDict` 及 `activity.AUTOCHESS*` 顶层键是否发生结构变更（防范历史 `AUTOCHESS_SEASON` → `AUTOCHESS` 破坏性重构），先归档上一序列全量数据快照。
2. **盟约轮换与 Ban 规则更新**：核对新序列轮换出入池的盟约与自选规则，更新 `data/overrides/ban_rules.yaml`；将上一赛季存量玩法卡批量归档为 `deprecated`（保留在历史目录可供查阅，默认不进入新赛季推荐）。
3. **冷启动采集与热词重建**：重置 `patch_watermark.yaml` 至新序列开服日，重建全量 FunASR `hotword.txt` 与黑话词典，开荒期前 7 天高频增量采集，随后转入按周维护。
4. **客户端发版决策**：若新序列仅涉及数值/盟约/干员/装备轮换，**纯走数据包热更，不重发安装包**；仅当官方引入全新计算机制（如全新叠层或检索范式）需修改引擎代码时，才递增 `schemaVersion` 并重新构建分发 `.exe` / `.apk`。

---

## 8. 分阶段实施路线图、待核实机制清单与风险对策

### 8.1 分阶段实施里程碑（M0 → M4 核心交付 + M5 低优先级扩展）

| 阶段 | 核心交付物 | 验收标准（DoD） |
| :--- | :--- | :--- |
| **M0：环境搭建与开源研读** *(约 3~5 天)* | 初始化 Monorepo（pnpm + Vite + TS + Tauri 2 + Capacitor + Python CLI）；合规研读 MIT/Apache 参考仓与只读查阅 `Stronghold-Protocol` 字段逻辑；跑通 `torappu.prts.wiki` 解包拉取脚本。 | 能稳定拉取 `act3autochess V3_1_1` 37 子表与 `character_table.json`；双端空壳工程可在 Windows 与 Android 模拟器正常启动。 |
| **M1：数据管道与核心计算引擎** *(约 1~2 周)* | 落地 `pipeline/gamedata` 构建首版静态数据包；在 `packages/engine` 完成 Ban 推演、公式化叠层计算器、DPS 乘区引擎、双向+链式定向检索（含经济期望接口预留）与规则打分器。 | Vitest 全套单测 100% 通过：覆盖多核心存活推论、白/金华法琳×阿米娅（105 vs 84）、魔王通讯机空集 100% 必出、寻呼 $|C|\le 3$ 必出、四段面板与 30fps 帧计算。 |
| **M2：关系网络/思维导图前端与计算器** *(约 2 周)* | 基于 React + AntV G6 v5 纯 Canvas 实现关系网与流派思维导图双模态、开局手动点选 Ban 实时剪枝动画、PC 右侧抽屉 / Android 底部 BottomSheet 计算器工作台、可选 DeepSeek 深聊入口。 | 200+ 节点在 Android 真机触屏拖动/缩放稳 60fps；点选 Ban 位全图剪枝响应 < 50ms；不填 API Key 时全程零外网请求验证通过。 |
| **M3：离线攻略采集与提炼流水线** *(约 1.5~2 周)* | 落地 B站（WBI + AI 总结 + 字幕 + `yt-dlp 30216` + FunASR 热词 + 置顶/Opus VLM）、NGA `__output=11`、小黑盒分享链接解析与油猴扩展；落地 `patch_watermark.yaml` 三层防过期与规则库防幻觉校验闭环。 | 成功采集并提炼本赛季 30~50+ 篇高质量攻略聚合为标准 `ArchetypeCard` 合入静态数据包；旧水位线测试样本拦截率 100%，单赛季 API 成本 < ¥15。 |
| **M4：双端打包、热更闭环与内测** *(约 1 周)* | 实现双端 `PlatformAdapter` 一键热更与断网手动导入 JSON、干员头像本地落盘缓存；构建正式 Windows `.exe`（~5–10 MB）与 Android `.apk`（~8–15 MB）并完成真机断网测试。 | 飞行模式完全离线可用；更新测试数据包后双端无需重装即可一键拉取或本地导入热生效；私下分发给朋友完成实战体验闭环。 |
| **M5（低优先级 / P2 扩展）：Agent Skill + MCP/CLI 桥接与启发式攻略研发闭环** *(待 M1 引擎与 M3 知识库就绪后按需实施，不阻塞 M0–M4 核心交付)* | 落地 `skills/stronghold-strategist/SKILL.md`、`packages/agent-bridge`（轻薄 CLI + 可选本地 MCP Server）、`data/archetypes/transition_modules/` 与 `drafts/` 隔离治理，以及客户端「理论构筑」徽章与过滤开关。 | 外部强推理 Agent（如 Gemini Neon / GPT 6.3 Astra）挂载 Skill 后，输入「迅捷-雪猎-冻河-谢拉格」等终局种子，能全自动完成真值锚定、隐形 Ban/技能陷阱挖掘、1~4 阶道中补全与规则校验，并输出合法 `theorycrafted` 草稿卡。 |

### 8.2 关键待核实游戏机制清单（服务端逻辑与边界交互）

以下细节在客户端解包 JSON 中未完整暴露或存在边界交互，已严格与已查证事实隔离；工程上全部在 `packages/engine` 的 `MechanicsConfig` 中做成**显式可配置开关**，并在 UI 旁标注「待局内实测确认」，待实测闭环后通过 `overrides/mechanics_overrides.yaml` 热更锁定：

1. **开局随机 Ban 精确抽选配额与权重**：客户端 `modeDataDict` 仅给出模式级静态启用/禁用表，未下发联合/高难每局随机 Ban 核心与附加盟约的精确数量配额，以及 `投资人`/`调和`（`weight=0`）在各模式是否进入随机 Ban 池。
2. **牌库单卡初始份数与检索抽样权重**：每阶单卡份数（社区统计推测 1~6 阶 `24/28/36/32/16/10`，联机干员 2 倍、装备不变）与各本阶次刷新概率表均在服务端；`简易通讯机`/`寻呼模块` 从候选集 $C$ 抽样时，是**按当前牌库剩余张数加权**还是**干员种类等概率**（以及牌库抽空时是否仍可被通讯机抽中），需局内实测验证（直接影响未来经济期望扩展模块）。
3. **金/白华法琳共存上限归属**：金华法琳（`garrison_143_b`）与白华法琳（`garrison_143_a`）同时朝向同一干员时，因底层 `garrison_key` 不同究竟是独立上限还是仍视为“同名特质共享上限”。
4. **多乘算上限叠加方式**：凛御银灰（`+150%`）与 Mon3tr（`+60%`）同作用于同一干员时，究竟是**乘区内部加算**（`1 + 1.5 + 0.6 = 3.1`）还是**独立连乘**（`2.5 × 1.6 = 4.0`）。
5. **佩佩 `garrison_237` 身后叠层触发归属与触顶残留截断**：佩佩给身后干员叠层时，触发者归属佩佩（吃朝向佩佩的阿米娅）还是归属身后干员（吃朝向凛御银灰的阿米娅）；以及触顶残留值（如有效上限 17、单次 +2 时，第 9 次触发是截断为 +1 还是满额 +2）。
6. **序列Ⅱ（2027-01 修订期后）新补丁演进**：后续版本（如 `V3_1_2` / 序列Ⅱ）可能调整数值、盟约池甚至解包路径，须严格依赖动态读取 `versionInfoDict`。

### 8.3 核心工程风险与缓解对策矩阵

| 风险项 | 风险等级 | 具体表现 | 缓解与工程兜底措施 |
| :--- | :---: | :--- | :--- |
| **小黑盒强风控与 `hkey` 失效** | 高 | 动态签名下沉 Native `so`，全站爬虫极易瘫痪 | 彻底放弃全站逆向，采用**分享链接单帖解析 + 油猴扩展一键导入**，并以 NGA `__output=11` 作为第二高稳自动源。 |
| **B站 `-352/-412` 与 Cookie 过期** | 中高 | 缺 WBI/`buvid3`、高频请求或 `SESSDATA` 失效导致采集失败 | 严格低频限流 + 随机延时 + 白名单优先；使用 `curl_cffi` 模拟指纹；CLI 内置 Cookie 失效自动提醒与本地浏览器快速同步。 |
| **一图流/站位表视觉盲区** | 中高 | UP 主口播省略核心阵容或站位仅贴图，纯 ASR 漏关键信息 | 同步抓取简介、置顶评论与 Opus 动态长图，高价值图文统一接入 VLM 抽取头像/站位/装备并做规则校验。 |
| **跨版本/热修攻略污染** | 高 | 旧版本已砍套路或搬运旧环境稿件误导当前对局 | 贯彻 **`patch_effective_date` 水位线三层联防**（采集硬截断 + Prompt 反搬运检测 + Patch Diff 精准标废 `needs_review`）。 |
| **ASR 错字与 LLM 幻觉** | 中 | 方舟专有名词同音错字、LLM 编造不存在的转职/数值 | 规则库自动生成 FunASR `hotword.txt` + 黑话词典实体归一化 + 确定性规则库交叉核验，数值一律以官方解包真值为准。 |
| **大赛季解包 Schema 变更与旧表清除** | 中高 | 官方迁移活动路径并删除历史版本节点 | 动态探测 `autoChessData.versionInfoDict` 禁止硬编码，每次同步自动归档本地快照，留存 `overrides/` 适配缓冲层。 |
| **Android WebView 渲染与字体适配** | 中 | 富 DOM 节点掉帧、国产 OEM 字体放大导致界面错位 | 严守 AntV G6 v5 **纯 Canvas 节点红线**，详情统一放 BottomSheet；CSS 强制锁定 `text-size-adjust: 100%` 并本地缓存图标。 |
| **GPL-3.0 传染与社区版权风险** | 中高 | 误复制 GPL 代码或公开再分发他人原始音视频/图文 | 建立开源合规清单，GPL 仓库只读不抄（Clean-Room 重写）；工具限个人自用与私下分享，仅持久化抽象结构化规则并标注出处。 |

---

## 9. 扩展篇（低优先级 / M5）：面向强推理 Agent 的启发式联想攻略研发

> **优先级定位**：本章为 **P2 / M5 阶段扩展能力**，严格依赖 M1 纯 TypeScript 确定性计算引擎与 M3 社区攻略知识库就绪后再落地，**绝不阻塞 M0–M4 核心离线辅助端交付**，且完全运行在离线研发侧，不增加双端离线客户端的任何包体、联网或运行时复杂度。

### 9.1 双层模型分工：批量采集流水线 vs 强推理 Agent Skill 研发

系统在离线研发侧明确划分为职责互补的两层 AI 能力，避免高价模型浪费或廉价模型硬扛复杂构筑推演：

| 对比维度 | **第 6 章：批量采集提炼流水线（低成本模型）** | **第 9 章：启发式联想攻略研发（强推理 Agent + Skill）** |
| :--- | :--- | :--- |
| **代表模型** | DeepSeek 等低成本 OpenAI 兼容模型（`deepseek-chat` + 少量 VLM） | 强推理通用 Agent（如 Gemini Neon、GPT 6.3 Astra 等，挂载本项目 `SKILL.md`） |
| **核心任务** | 常态规模化收集 B站 / NGA / 小黑盒已有攻略，按 `patch_watermark.yaml` 漏斗降本抽取为标准 `ArchetypeCard` | 接收玩家提出的**半成品点子 / 终局 Combo 种子**（如“迅捷-雪猎-冻河-谢拉格”），结合本地知识库与确定性引擎自动联想补全 1~4 阶道中过渡、提前叠层、检索锚点与 Ban 位分支 |
| **触发频率与成本** | 赛季初 / 热修后批量运行，单赛季总费 **¥3 ~ ¥15** | 玩家有新构筑灵感时按需在本地 Agent 会话中触发，零常驻开销 |
| **产物治理状态** | 经 L3 校验后直接标为 `origin: 'community_extracted'`、`verificationStatus: 'verified'`（或热修后 `needs_review`） | 经引擎校验后强制落盘至 `data/archetypes/drafts/`，标为 `origin: 'agent_synthesized'`、`verificationStatus: 'theorycrafted'`，实战验证后再转正 |

### 9.2 Skill + 本地确定性引擎桥接架构（`packages/agent-bridge`）

为彻底杜绝外部强推理 Agent 凭过时记忆编造干员等阶、盟约归属或数值，本项目提供 `skills/stronghold-strategist/SKILL.md` 作为工作流约束，并通过 `packages/agent-bridge`（轻薄 CLI + 可选本地 MCP Server）直接将 `packages/engine` 与 `stronghold_bundle_latest.json` 暴露为 6 个最小核心工具：

| 工具名 | 底层绑定模块 | 核心职责与返回内容 |
| :--- | :--- | :--- |
| `lookup_entity` | `stronghold_bundle_latest.json` | 按名称/别名（经 `slang_dict.json` 归一化）查询干员、盟约、装备、策略精确档案：返回有序 `bondIds`（首元素为第一盟约）、等阶、默认技能与模组、白/金卫戍特质 `blackboard` 与盟约公式。 |
| `eval_ban_survival` | `packages/engine/src/ban` | 输入核心干员/盟约集合或假设 Ban 表，严格按 4.1 集合禁用公式反推**硬性必活盟约集**（挖出隐形核心 Ban）、各阶剩余池统计与反向利好 Ban。 |
| `calc_stacking` | `packages/engine/src/stacking` | 按 4.2 叠层引擎计算指定干员与站位拓扑的单场产出、目标阈值（如迅捷 40 层 / 229 层）达成估算及白/金降次预警。 |
| `find_search_paths` | `packages/engine/src/retrieval` | 调用 4.4 双向与多步链式定向检索算法，输出给定 Ban 表与调度中心等级 $L$ 下的第一盟约锚点、候选池明细 $|C|$ 与命中率。 |
| `recall_archetypes_and_transitions` | `data/archetypes/` + `transition_modules/` | 沿盟约交集、干员、独立乘区类型与升本节奏多维召回存量 `ArchetypeCard` 与可复用 1~4 阶 `TransitionModule`。 |
| `validate_and_save_draft` | `pipeline/validators` + `engine/schema` | 对 Agent 生成的草稿执行 L3 确定性防幻觉校验（核验 ID、盟约、等阶、检索第一盟约与数值真值），强制写入 `origin: 'agent_synthesized'` 与 `verificationStatus: 'theorycrafted'`，落盘至 `data/archetypes/drafts/`。 |

```mermaid
flowchart TD
    subgraph ExternalAgent["外部强推理 Agent (Gemini Neon / GPT 6.3 Astra)"]
        Seed["用户输入终局 Combo 种子 (如: 迅捷-雪猎-冻河-谢拉格)"]
        SkillDoc["挂载 skills/stronghold-strategist/SKILL.md (5 步启发式推演约束)"]
        Reasoner["多轮启发式联想与 Ban 位分叉规划"]
        Seed --> SkillDoc
        SkillDoc --> Reasoner
    end

    subgraph LocalBridge["本地确定性桥接层 (packages/agent-bridge: CLI / 可选 MCP Server)"]
        T1["lookup_entity + eval_ban_survival"]
        T2["recall_archetypes_and_transitions"]
        T3["calc_stacking + find_search_paths"]
        T4["validate_and_save_draft (防幻觉硬校验)"]
    end

    subgraph LocalAssets["本地真值与知识资产"]
        BundleDB["stronghold_bundle_latest.json + packages/engine"]
        TransLib["data/archetypes/ 与 transition_modules/"]
        DraftBox["data/archetypes/drafts/ (theorycrafted 草稿区)"]
        VerifiedPool["正式流派库 (verified -> 打包下发双端客户端)"]
    end

    Reasoner <-->|"1.真值锚定与隐形Ban挖掘"| T1
    Reasoner <-->|"2.多维知识图谱联想召回"| T2
    Reasoner <-->|"3.叠层/检索数学闭环校验"| T3
    Reasoner -->|"4.提交完整结构化草稿"| T4
    T1 --> BundleDB
    T2 --> TransLib
    T3 --> BundleDB
    T4 --> BundleDB
    T4 --> DraftBox
    DraftBox -.->|"局内实战核验后 CLI 一键转正"| VerifiedPool
```

### 9.3 五步启发式联想推演闭环

`SKILL.md` 强制外部 Agent 严格按以下 5 步执行，禁止跳步或直接输出未经工具核验的文字攻略：

1. **步骤 1 — 种子实体归一化与真值锚定**：将用户自然语言种子拆解为干员/盟约/机制意图，逐一调用 `lookup_entity` 与 `eval_ban_survival`；自动挖出**隐形硬性核心盟约 Ban**（如目标干员携带未在口述中提及的唯一核心盟约）与**局外 Box/默认技能预设陷阱**（写入 `pregameRequirements`）。
2. **步骤 2 — 知识图谱多维联想召回**：调用 `recall_archetypes_and_transitions`，分别按「核心/附加盟约交集」「共享关键干员」「同类独立乘区耦合（如寒冷/冻结、攻速/回 SP）」「升本/卡本节奏」四个维度召回近亲 `ArchetypeCard` 与可复用 1~4 阶 `TransitionModule`，记录至 `relatedArchetypeIds` 与 `reusedTransitionModuleIds`。
3. **步骤 3 — Ban 位分叉推演与道中反推补全**：围绕终局启动门槛（如某盟约达到特定层数或关键 5/6 阶卡到位），从 5~6 阶终局向 1~4 阶反向推演：
   - 补全 1~3 阶稳血打工、早期关键留牌（如低阶主 C 需合精锐保练度）与提前叠层手；
   - 补全 4 阶中期提速核与各本数 $L$ 的第一盟约定向检索锚点；
   - 构造 2~3 条典型额外 Ban 分支（`banBranches`），并为搜不到核心或缺失局外预设时指定可平滑切换的 `pivotTargets`。
4. **步骤 4 — 确定性引擎交叉校验**：调用 `calc_stacking`、`find_search_paths` 及 4.3 DPS 公式逐项校验数值闭环（如 SP 回复与技能消耗比、独立增伤乘区叠加、候选池 $|C|$ 缩池概率），拦截“误把转职盟约当第一盟约”“默认技能无法触发机制”“忽略单核心干员被连带禁用”等常见幻觉。
5. **步骤 5 — `theorycrafted` 草稿落盘与实战转正治理**：调用 `validate_and_save_draft` 落盘至 `data/archetypes/drafts/`。打包进入数据包时，客户端对 `verificationStatus === 'theorycrafted'` 的卡片显式挂载**「理论构筑」徽章**、默认在规则推荐打分中降权并提供**一键隐藏/仅看实战已验**开关；待玩家局内实战核验并通过后，运行 `pipeline promote-draft <archetypeId>` 补录实战回放/勘误并转正为 `verified`。

### 9.4 端到端实测推演示例：「迅捷-雪猎-冻河-谢拉格」（雪猎冻河机关枪）

以下完整示例基于 `act3autochess V3_1_1` 官方解包实测数据，演示外部强推理 Agent 挂载本 Skill 后如何将一个终局灵感自动补全为可直接检验的 `ArchetypeCard` 草稿：

- **用户输入种子**：「我想玩“迅捷-雪猎-冻河-谢拉格”，核心设想是冻河 2 技能取消雪猎技能后摇，配高迅捷实现高频无限技能，吃满谢拉格高额增伤乘区，帮我补齐前期过渡、叠层、检索和避坑点。」

#### ① 真值锚定与隐形陷阱自动挖掘（`lookup_entity` + `eval_ban_survival`）
- **雪猎**（`char_4211_snhunt`，5★ 狙击·猎手，商店 `chess_char_2_05_a` **Ⅱ 阶**）：
  - 有序盟约：`['谢拉格', '精准']`（**第一盟约 = `谢拉格`**）；
  - 默认技能与模组：默认 **2 技能【风雪连弩】**（`defaultSkillIndex = 1`，瞬发 `dur = 0`，Lv7 耗 **14 SP** / 专三仅 **10 SP**，可充能 2 次，180%~220%×2 连击，对非移动/冻结目标提至 **210%~260%×2**；天赋【裂云一击】开技必派裂云兽打 185% 物伤 + **3 秒寒冷**），默认模组 `uniequip_002_snhunt`；
  - 卫戍特质：`单次叠加`（获得时）使【谢拉格】【精准】层数 **`+4 → +8`**。
- **冻河**（`char_4244_tocka`，6★ 辅助·`supportiveranger`，商店 `chess_char_5_25_a` **Ⅴ 阶**）：
  - 有序盟约：`['乌萨斯', '迅捷']`（**第一盟约 = `乌萨斯`**）；
  - 默认技能与模组：默认 **3 技能【踽踽独行之春】**（`defaultSkillIndex = 2`，无默认模组）；
  - 卫戍特质：`持续叠加`（战斗内攻击范围每有敌人被击倒）使已激活【乌萨斯】`+1(上限16) → +2(上限32)`、【迅捷】`+1(上限8) → +2(上限16)` *(注：`blackboard` 含 `kill_count: 2`，是否每 2 杀判定 1 次标记待局内复核)*；
  - 核心联动技能：**2 技能【意欲呼啸之心】**（SP 6 / 专三 5），对全场 1 名未持有效果干员施加触发效果——技能可开启时 **15 秒内攻速 +35（专三 +50），期间技能变为自动开启**，绕过卫戍全自动模式下手动技能内置间隔/阻回后摇。
- **自动挖出 3 条决定成败的隐形硬约束**：
  1. **隐形核心 Ban 陷阱（`乌萨斯` 必活）**：冻河唯一核心盟约是 **`乌萨斯`**！按 4.1 禁用公式，即使 `谢拉格` 与 `迅捷` 全活，只要 `乌萨斯` 被 Ban，冻河整卡即移出牌库。因此本流派真实 `mustAliveBonds = ['谢拉格', '乌萨斯', '迅捷']`。
  2. **局外 Box 与技能预设门槛（写入 `pregameRequirements`）**：冻河默认携带 **3 技能**，玩本套路**必须玩家本人持有冻河并在局外预设中手动切为 2 技能【意欲呼啸之心】**；若未持有仅靠系统默认 3 技能预设卡，则无法触发“自动开启取消后摇”闭环。
  3. **雪猎无【迅捷】标签启动门槛**：雪猎本身不带【迅捷】，启动永动必须把【迅捷】叠至 **≥ 40 层**解锁全员回技力（或额外使用 `变形同构体 + 迅捷作战粮` 给雪猎转职【迅捷】）。

#### ② 数值联动闭环核验（`calc_stacking` + `effectBuffInfoDataDict`）
- **迅捷永动线**：公式 `prob = 20% + 0.35% × 层数`（**229 层达 100% 必触发**）；**≥ 40 层后全员（含雪猎）技能结束时等概率额外回复 15 SP**。因雪猎 2 技能消耗仅 **10~14 SP ≤ 15 SP**，配冻河 2 技能取消自动施放后摇，即可构成零延迟无限连弩机关枪。
- **谢拉格独立乘区与冻结正反馈**：基础增伤 `125%`，对寒冷/冻结敌人独立增伤 **`135% + 1% × 层数`**（200 层 = 335%）。雪猎无限开技通过天赋【裂云一击】全覆盖寒冷→冻结，同时吃满谢拉格独立乘区与 2 技能对非移动/冻结目标倍率提升，并反向瞬间喂满**初雪 / 圣聆初雪**的冻结叠层上限。

#### ③ 多维联想召回与 1~4 阶道中补全（`recall_archetypes_and_transitions` + `find_search_paths`）
- **唯一双栖枢纽**：**3 阶 `初雪`**（`['谢拉格', '协防干员', '迅捷']`，第一盟约 = `谢拉格`）——一卡点亮两大主盟约，攻击范围冻结叠谢拉格（白 +1/16，金 +2/32），与雪猎形成完美双向正反馈。
- **1~3 阶过渡与提前叠层（自动沉淀/复用为 `TransitionModule`）**：
  - *谢拉格侧*：1 阶 `角峰`（谢拉格/坚守，获得时 +1 逐次升级至 +8）、2 阶 `雪猎`（单次 +4，**前期尽早抓齐 3 张合精锐保专三/模组练度**）、2 阶 `哈洛德`（维多利亚/谢拉格，单次 +4）、3 阶 `耶拉`（谢拉格/奇迹，送 `谢拉格不融冰`）、3 阶 `极光`（谢拉格，首伤 4 秒寒冷稳血）。
  - *迅捷侧*：1 阶 `陨星`（第一盟约 = `迅捷`，开技 +1/2）、2 阶 `波登可`（聚合/迅捷，下回合 +1 金理财）、3 阶 `青枳`（坚守/迅捷，休整给自身及身后一格已激活盟约 +3 / 金 +6 → **贴身站位同时帮雪猎/初雪双叠谢拉格 + 迅捷**）、3 阶 `忍冬`（叙拉古/迅捷，单次 +6）、3 阶 `卡涅利安`（送 `迅捷作战粮`）。
- **4 阶中期提速双核**：**4 阶 `W`**（纯 `迅捷`，第一盟约 = `迅捷`，持续叠加稳定 **`+12` / 金 `+24` 迅捷层数**，冲 40 → 229 层绝对引擎）+ **4 阶 `灵知`**（纯 `谢拉格`，自带特刷必出 1/2 名谢拉格，高效搜雪猎/初雪/圣聆初雪/凛御银灰）。
- **5~6 阶终局补强**：5 阶 `冻河`（机关枪核心启动）+ `圣聆初雪`（冻结回技力 + 谢拉格 +1/24）+ `凛御银灰`（上限 +75%/+150% 放大初雪叠层）+ 6 阶 `妮芙` / `引星棘刺`（高额迅捷叠层补足 229 层 100% 永动线）或 `锏`（补 6 谢拉格）。
- **定向检索锚点（严格按第一盟约校验）**：
  - *4 本捞 `W`*：以 1 阶 **`陨星`**（第一盟约 = `迅捷`）为通讯机/寻呼模块锚点（检索条件为 `迅捷 ∈ bonds(x)`，在 Ban 掉无关大盟约压缩 4 本以下迅捷池后命中 `W` 概率显著跃升）；
  - *5 本捞 `冻河`*：冻河第一盟约是 **`乌萨斯`** 而非 `迅捷`，5 本寻呼/通讯机锚点应优先选乌萨斯第一盟约低阶卡（如 1 阶 `折桠` / `烈夏`）；若多个无关大盟约被 Ban，则 5 本乌萨斯与迅捷双路均可高概率定向捞取。

#### ④ 多 Ban 分支补全（输出至 `banBranches`）与草稿落盘
| 分支名称 | 额外 Ban 条件 | 道中过渡与检索重点 | 不胡/缺件平滑转阵（`pivotTargets`） |
| :--- | :--- | :--- | :--- |
| **分支 A：精准存活完全体** | `精准` 存活，其他无关大盟约被 Ban | 雪猎自带 `精准`，前期顺带凑 3 精准补远程加攻与破甲/法穿；4 本 `陨星` 寻呼捞 `W` + `灵知` 特刷合精锐雪猎，5 本乌萨斯低阶锚点定向捞 `冻河`。 | 若 5 本迟迟不见 `冻河`，暂用高阶精准狙击吃层数稳血等待。 |
| **分支 B：精准被 Ban 缩池分支** | `精准` 被 Ban + 多无关大盟约被 Ban | 放弃精准分支，改用 3 阶 `青枳` 贴身站位双叠雪猎/初雪，4 阶直奔 `W` + `灵知` 双核，利用大盟约被 Ban 后的缩池红利速捞 5 阶 `冻河` + `圣聆初雪` + `凛御银灰`。 | 优先向 6 谢拉格高上限冻结体系靠拢。 |
| **分支 C：缺冻河或无局外 2 技能兜底** | 牌库未搜到 `冻河` 或玩家未持有/未切 2 技能 | 严禁强等残缺机关枪，直接依托前期已叠好的高额 `谢拉格` 层数与 `初雪` / `灵知` 骨架，在 5~6 本无缝转向传统谢拉格体系。 | 平转至 `圣聆初雪 + 凛御银灰 + 锏` 谢拉格冻结叠层流（或 6 阶 `妮芙` 迅捷恐惧流）。 |

最终 Agent 调用 `validate_and_save_draft` 通过全部规则库真值校验，生成 `data/archetypes/drafts/swift_snowhunt_tocka_kjerag.json`（标记 `origin: 'agent_synthesized'`、`verificationStatus: 'theorycrafted'`，并自动挂载「需本人持有冻河并手切 2 技能」「冻河 `kill_count: 2` 待局内复核」警示），待实战验证后一键转正。
