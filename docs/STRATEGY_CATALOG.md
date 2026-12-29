# 《卫戍协议·规程》全流派策略库总览（STRATEGY CATALOG）

> **适用赛季 / 版本**：`act3autochess` / `V3_1_1`（`VersionControl:80.4.0`，热修水位线 `>= 2026-12-02T16:00:00+08:00`）  
> **静态产物**：[data/dist/bundle.json](../data/dist/bundle.json)（`2026.12.29.V3_1_1`，`594,913 bytes` / `581.0 KB`）  
> **Bundle SHA-256**：`de41a835781a25b18ec4078a84d0fb166217c60a468f211f51aa50f83e3ce7bd`  
> **流派规模与校验**：共 **21** 套已校验流派卡（全部位于 `data/archetypes/act3autochess/`）—— **21/21** 通过 L3 `validate_archetype_draft` 真值防幻觉校验（**0 errors / 0 warnings / 0 dangling cross-links**）；徽章分布：**20 套 `verified`（实战已验）+ 1 套 `theorycrafted`（理论构筑·降权）**；来源分布：**18 套 `community_extracted`（B站热修后实测攻略提炼）+ 3 套 `manual`（PRTS 真值审计 / 理论构筑种子）**。

---

## 一、10 大核心盟约覆盖矩阵（Core Bonds Coverage Matrix）

当前常驻赛季（`act3autochess V3_1_1`）共有 **10** 个核心盟约。策略库对 **全部 10 个核心盟约实现 100% 覆盖**，且每个核心盟约均满足 **`>= 2` 套流派**，同时具备 **至少 1 套单核+附加盟约基线打法** 与 **至少 1 套双核/高上限联动打法**：

| 核心盟约 (`bondId`) | 覆盖总数 | 单核+附加基线（Single-Core Baseline） | 双核 / 多核联动（Dual-Core / Multi-Sub Combos） |
| :--- | :---: | :--- | :--- |
| **炎** (`yanShip`) | **3** | `yan_arcane_burn`（炎奥灼燃稳血叠层流） | `yan_kjerag_dual_cap`（炎谢双核高上限叠层流）<br>`yan_victoria_dual_equip`（炎维双户口装备灼燃流） |
| **萨尔贡** (`sargonShip`) | **2** | `sargon_raid_skillful`（萨尔贡灵巧突袭速攻流） | `siheyuan_sargon_skillful`（四合院灵巧萨尔贡叠层流 · 萨+谢） |
| **维多利亚** (`victoriaShip`) | **2** | `victoria_equip_stead`（维多利亚装备重锤驱动流） | `yan_victoria_dual_equip`（炎维双户口装备灼燃流 · 炎+维） |
| **谢拉格** (`kjeragShip`) | **4** | `kjerag_freeze_control`（谢拉格灵知初雪冻结永控流） | `yan_kjerag_dual_cap`（炎谢双核高上限叠层流 · 炎+谢）<br>`siheyuan_sargon_skillful`（四合院灵巧萨尔贡叠层流 · 萨+谢）<br>`kjerag_swift_snhunt_tocka`（迅捷雪猎冻河机关枪 · 谢+乌 · 理论构筑） |
| **阿戈尔** (`egirShip`) | **2** | `egir_indom_devour`（阿戈尔不屈吞噬万攻面板流） | `egir_iberia_deepsea_dual`（阿伊深海逐浪双核联动流 · 阿+伊） |
| **叙拉古** (`siracusaShip`) | **2** | `siracusa_lappland_swarm`（叙拉古荒芜拉普兰德群叠流） | `siracusa_lethania_dual`（叙莱复奏双核精准奥术流 · 叙+莱） |
| **卡西米尔** (`kazimierzShip`) | **2** | `kazimierz_raid_skillful`（卡西米尔突袭灵巧机动轮椅流） | `kazimierz_lethania_dual_arcane`（卡莱薇薇安娜锏多核防Ban流 · 卡+莱） |
| **乌萨斯** (`ursusShip`) | **3** | `ursus_indom_brawler`（乌萨斯不屈前排搏命稳血流）<br>`ursus_swift_arcane`（乌萨斯塔露拉冻河奥迅叠层流） | `kjerag_swift_snhunt_tocka`（迅捷雪猎冻河机关枪 · 谢+乌 · 理论构筑） |
| **伊比利亚** (`iberiaShip`) | **2** | `iberia_preci_deput`（伊比利亚精准助力控场流） | `egir_iberia_deepsea_dual`（阿伊深海逐浪双核联动流 · 阿+伊） |
| **莱塔尼亚** (`lethaniaShip`) | **3** | `lethania_arcane_mira`（莱塔尼亚奥术奇迹召唤法爆流） | `kazimierz_lethania_dual_arcane`（卡莱薇薇安娜锏多核防Ban流 · 卡+莱）<br>`siracusa_lethania_dual`（叙莱复奏双核精准奥术流 · 叙+莱） |

### 核心盟约流派明细表（18 套）

| # | `archetypeId` | 流派名称 | 类型 | 必活盟约 (`mustAliveBonds`) | 必活核心干员 (`mustAliveUnits`) | 终局主C | 推荐策略 | 置信度 / 徽章 | 平滑转阵 (`pivotTargets`) |
| :-: | :--- | :--- | :---: | :--- | :--- | :--- | :--- | :---: | :--- |
| 1 | `yan_arcane_burn` | **炎奥灼燃稳血叠层流** | 单核 | `炎`, `奥术` | 风絮, 余, 夕, 逻各斯, 塞雷娅 | 逻各斯, 夕 | 黑白相易 / 广交豪杰 / 二重奏 | `0.92` 实战已验 | `yan_kjerag_dual_cap`, `yan_victoria_dual_equip`, `ursus_swift_arcane` |
| 2 | `yan_kjerag_dual_cap` | **炎谢双核高上限叠层流** | 双核 | `炎`, `谢拉格`, `灵巧` | 仇白, 凛御银灰, 华法琳, 风絮, 余 | 仇白, 凛御银灰 | 二重奏 / 黑白相易 / 不融信念 | `0.96` 实战已验 | `yan_arcane_burn`, `kjerag_freeze_control`, `yan_victoria_dual_equip`, `siheyuan_sargon_skillful` |
| 3 | `yan_victoria_dual_equip` | **炎维双户口装备灼燃流** | 双核 | `炎`, `维多利亚` | 烛煌, 涤火杰西卡, 余, 白铁, 塞雷娅 | 烛煌, 夕 | 二重奏 / 自发制造 / 黑白相易 | `0.91` 实战已验 | `yan_arcane_burn`, `victoria_equip_stead`, `yan_kjerag_dual_cap` |
| 4 | `victoria_equip_stead` | **维多利亚装备重锤驱动流** | 单核 | `维多利亚`, `坚守`, `精准` | 涤火杰西卡, 白铁, 凯瑟琳, 塞雷娅, 空弦 | 蕾缪安, 维娜·维多利亚 | 自发制造 / 人才盲盒 / 精巧设计 | `0.94` 实战已验 | `yan_victoria_dual_equip`, `iberia_preci_deput`, `sub_speed_skillful_swift_preci` |
| 5 | `kjerag_freeze_control` | **谢拉格灵知初雪冻结永控流** | 单核 | `谢拉格`, `精准`, `灵巧` | 初雪, 灵知, 圣聆初雪, 凛御银灰, 雪猎 | 雪猎, 蕾缪安 | 正直教官 / 雪域礼赠 / 不融信念 | `0.94` 实战已验 | `kjerag_swift_snhunt_tocka`, `yan_kjerag_dual_cap`, `sub_speed_skillful_swift_preci` |
| 6 | `kjerag_swift_snhunt_tocka` | **迅捷雪猎冻河机关枪** | 双核 | `谢拉格`, `乌萨斯`, `迅捷` | 雪猎, 冻河, 初雪, W | 雪猎, 圣聆初雪 | 雪域礼赠 / 不融信念 / 无惧风雪 | `0.84` 理论构筑·降权 | `siheyuan_sargon_skillful`, `siracusa_lappland_swarm` |
| 7 | `sargon_raid_skillful` | **萨尔贡灵巧突袭速攻流** | 单核 | `萨尔贡`, `突袭`, `灵巧` | 佩佩, 真言, 异客, 赫德雷, 史尔特尔 | 真言, 史尔特尔 | 沙洲梦魇 / 博学多通 / 变形同构 | `0.92` 实战已验 | `siheyuan_sargon_skillful`, `kazimierz_raid_skillful`, `sub_speed_skillful_swift_preci` |
| 8 | `siheyuan_sargon_skillful` | **四合院灵巧萨尔贡叠层流** | 双核 | `萨尔贡`, `灵巧`, `谢拉格` | 佩佩, 凛御银灰, 华法琳, 阿米娅 | 佩佩, 真言 | 博学多通 / 沙洲梦魇 / 变形同构 | `0.96` 实战已验 | `siracusa_lappland_swarm`, `kjerag_swift_snhunt_tocka` |
| 9 | `siracusa_lappland_swarm` | **叙拉古荒芜拉普兰德群叠流** | 单核 | `叙拉古` | 荒芜拉普兰德, 伺夜, 铃兰 | 荒芜拉普兰德, 贝洛内 | 量体裁衣 / 团伙行动 / 众志合一 | `0.94` 实战已验 | `siheyuan_sargon_skillful`, `kjerag_swift_snhunt_tocka` |
| 10 | `siracusa_lethania_dual` | **叙莱复奏双核精准奥术流** | 双核 | `叙拉古`, `莱塔尼亚`, `精准`, `奥术` | 复奏, 荒芜拉普兰德, 薇薇安娜, 艾雅法拉, 伺夜 | 荒芜拉普兰德, 艾雅法拉 | 量体裁衣 / 流动乐章 / 团伙行动 | `0.94` 实战已验 | `siracusa_lappland_swarm`, `lethania_arcane_mira`, `kazimierz_lethania_dual_arcane` |
| 11 | `ursus_indom_brawler` | **乌萨斯不屈前排搏命稳血流** | 单核 | `乌萨斯`, `不屈` | 折桠, 乌啾, 塔露拉, 风丸 | 塔露拉, 怒潮凛冬 | 无惧风雪 / 意志鼓舞 / 食腐之蝶 / 坚不可摧 | `0.90` 实战已验 | `ursus_swift_arcane`, `egir_indom_devour`, `sub_immune_mira_doc_indom` |
| 12 | `ursus_swift_arcane` | **乌萨斯塔露拉冻河奥迅叠层流** | 单核 | `乌萨斯`, `迅捷`, `奥术` | 塔露拉, 冻河, W, 溯光星源 | 塔露拉, 冻河 | 无惧风雪 / 集结指示 / 二重奏 / 变形同构 | `0.91` 实战已验 | `ursus_indom_brawler`, `kjerag_swift_snhunt_tocka`, `sub_speed_skillful_swift_preci` |
| 13 | `egir_indom_devour` | **阿戈尔不屈吞噬万攻面板流** | 单核 | `阿戈尔`, `不屈` | 幽灵鲨, 归溟幽灵鲨, 浊心斯卡蒂, 克莱门莎 | 克莱门莎, 幽灵鲨 | 崇高牺牲 / 猎人战法 / 优等生 / 意志鼓舞 | `0.93` 实战已验 | `egir_iberia_deepsea_dual`, `ursus_indom_brawler`, `sub_immune_mira_doc_indom` |
| 14 | `egir_iberia_deepsea_dual` | **阿伊深海逐浪双核联动流** | 双核 | `阿戈尔`, `伊比利亚` | 浊心斯卡蒂, 克莱门莎, 流明, 引星棘刺 | 克莱门莎, 引星棘刺 | 出航时刻 / 崇高牺牲 / 变形同构 / 众志合一 | `0.91` 实战已验 | `egir_indom_devour`, `iberia_preci_deput`, `sub_immune_mira_doc_indom` |
| 15 | `iberia_preci_deput` | **伊比利亚精准助力控场流** | 单核 | `伊比利亚`, `精准`, `助力` | 旅骨, 流明, 引星棘刺, 迷迭香 | 引星棘刺, 艾丽妮 | 强制休整 / 出航时刻 / 变形同构 / 众志合一 | `0.92` 实战已验 | `egir_iberia_deepsea_dual`, `sub_speed_skillful_swift_preci`, `siracusa_lappland_swarm` |
| 16 | `kazimierz_raid_skillful` | **卡西米尔突袭灵巧机动轮椅流** | 单核 | `卡西米尔`, `突袭`, `灵巧` | 玛恩纳, 瑕光, 耀骑士临光, 隐德来希 | 玛恩纳, 耀骑士临光 | 骑士团长 / 业务指标 / 意志鼓舞 / 精巧设计 | `0.93` 实战已验 | `kazimierz_lethania_dual_arcane`, `sub_speed_skillful_swift_preci`, `sargon_raid_skillful` |
| 17 | `kazimierz_lethania_dual_arcane` | **卡莱薇薇安娜锏多核防Ban流** | 双核 | `卡西米尔`, `莱塔尼亚` | 薇薇安娜, 锏, 艾雅法拉, 玛恩纳 | 艾雅法拉, 锏 | 骑士团长 / 正直教官 / 流动乐章 / 变形同构 | `0.94` 实战已验 | `lethania_arcane_mira`, `kazimierz_raid_skillful`, `siracusa_lethania_dual` |
| 18 | `lethania_arcane_mira` | **莱塔尼亚奥术奇迹召唤法爆流** | 单核 | `莱塔尼亚`, `奥术`, `奇迹` | 复奏, 艾雅法拉, 薇薇安娜, 阿米娅 | 艾雅法拉, 逻各斯 | 流动乐章 / 二重奏 / 正直教官 / 众志合一 | `0.92` 实战已验 | `kazimierz_lethania_dual_arcane`, `siracusa_lethania_dual`, `sub_immune_mira_doc_indom` |

---

## 二、3 套纯附加盟约兜底流派（Pure Sub-Bond-Only Builds）

针对高难对局中**重度 Ban 核心盟约**（甚至同时 Ban 掉 5～10 个核心盟约）的极端卡池，策略库专门收录 **3 套零核心盟约依赖**的跨阵营兜底流派。其所有 `mustAliveBonds`、`primaryBonds` 及全部 `mustAliveUnits` 均满足 **`coreBondIds == []`**（严格无核心盟约绑定），且在核心 Ban 池推演下可利用卡池压缩（`poolCompression`）反而获得更高的检索命中率与推荐分。

| # | `archetypeId` | 流派名称 | 核心盟约数 | 必活附加盟约 (`mustAliveBonds`) | 副联动 / 免疫盟约 (`secondaryBonds`) | 必活零核心干员 (`mustAliveUnits`) | 终局主C | 推荐策略 | 置信度 |
| :-: | :--- | :--- | :---: | :--- | :--- | :--- | :--- | :--- | :---: |
| 19 | `sub_econ_visi_invest_loop` | **远见+投资人+奇迹 跨阵营经济倒转流** | **0** | `远见` (`visiShip`), `投资人` (`investShip`), `奇迹` (`miraShip`) | `奥术`, `精准`, `灵巧` | 逻各斯, 可露希尔, 锡人, 山, 云迹, 阿米娅 | 逻各斯, 帕拉斯 | 利滚利 / 私募基金 / 御守之力 / 变形同构 | `0.94` |
| 20 | `sub_speed_skillful_swift_preci` | **灵巧+迅捷+精准 跨阵营极速高频连发流** | **0** | `灵巧` (`skillfulShip`), `迅捷` (`swiftShip`), `精准` (`preciShip`) | `助力`, `远见`, `奥术` | 蕾缪安, 帕拉斯, 华法琳, W, 空弦, 陨星 | 蕾缪安, 帕拉斯 | 以己之长 / 集结指示 / 众志合一 / 变形同构 | `0.93` |
| 21 | `sub_immune_mira_doc_indom` | **奇迹+聚合+不屈+协防 免疫Ban万能兜底流** | **0** | `奇迹` (`miraShip`), `聚合` (`docShip`), `不屈` (`indomShip`) | `协防干员` (`emptyShip`), `调和` (`maniShip`), `坚守`, `灵巧` | 遥, 阿米娅, Mon3tr, 夜莺, 塞雷娅, 华法琳, 史尔特尔, 魔王 | 史尔特尔, Mon3tr | 众志合一 / 食腐之蝶 / 意志鼓舞 / 加急调派 | `0.92` |

### 重度 Ban 池实测验证结果（`@weishu/core-engine` + 浏览器 CDP E2E）

- **5 核心盟约同时被 Ban**（`炎`, `萨尔贡`, `维多利亚`, `谢拉格`, `乌萨斯`；前端实时计算：`已Ban 5 (核5/副0) | 存活 96/142 -32.4% | 必出 12`）：
  - **10** 套受影响的核心流派自动移入「被 Ban 阻塞流派 (10)」并给出 `平滑转阵` 提示；
  - 全部 **3 套纯附加盟约兜底流派** 保持 `100% playable` 并包揽「本局可玩 (11)」排行榜 **Top 1–3**：
    1. `远见+投资人+奇迹 跨阵营经济倒转流` — **97.5**（`利好Ban: 4`）
    2. `奇迹+聚合+不屈+协防 免疫Ban万能兜底流` — **96.9**（`利好Ban: 5`）
    3. `灵巧+迅捷+精准 跨阵营极速高频连发流` — **94.9**（`利好Ban: 4`）
- **10 个核心盟约全部被 Ban**（极限压测，`mode_multi_hard` 引擎推演）：
  - 全部 3 套纯附加盟约流派依然保持 **`100% playable`**（综合分 `97.06` / `96.98` / `96.63`，`core=100`, `stack=100`, `pivot=100`）。

---

## 三、B站攻略溯源与可信度徽章（Provenance & Verification Badges）

### 1. 校验徽章与防幻觉门禁统计

| 维度 | 统计结果 | 说明 |
| :--- | :---: | :--- |
| **L3 防幻觉真值校验 (`validate_archetype_draft`)** | **21 / 21 通过** | 0 errors / 0 warnings；所有 `charId`、`bondId`、`trapId`、`bandId`、`applicableModes` 均 100% 锚定 `data/dist/bundle.json` 与 `patch_watermark.yaml` |
| **交叉引用完整性** | **0 悬空引用** | 全部 `pivotTargets`、`relatedArchetypeIds` 与 `banBranches[*].pivotTargets` 闭环指向 21 张有效流派卡 |
| **徽章：`verified`（`实战已验`）** | **20 套** | 18 套来自热修后 B 站实况/一图流/精讲视频 + 2 套 PRTS 真值审计种子卡（`siheyuan_sargon_skillful`、`siracusa_lappland_swarm`） |
| **徽章：`theorycrafted`（`理论构筑·降权`）** | **1 套** | `kjerag_swift_snhunt_tocka`（`conf=0.84`，引擎按契约降权展示） |
| **热修水位线过滤（`>= 2026-12-02`）** | **27 采 / 25 入库引用** | 阶段 2 共抓取 27 篇热修后 B 站攻略（21 篇含完整字幕、5 篇含 AI 总结、12 篇含置顶评论），最终 **25** 篇高质量信源进入 18 套社区提炼卡的 `sources` 数组（附时间戳 `timestamps`） |

### 2. Bilibili 攻略信源总索引（25 篇入库引用，按发布日期倒序）

| # | BVID | 发布日期 | UP 主 | 攻略标题 | 关联流派卡 (`archetypeId`) |
| :-: | :--- | :---: | :--- | :--- | :--- |
| 1 | [`BV1152czyEqH`](https://www.bilibili.com/video/BV1152czyEqH) | 2026-12-29 | KKKui07 | ❄️谢拉格大炎☀️ 由此而生的双生武魂，唯一没有疲软期的t0玩法，教会你坐轮椅的是..... | `kjerag_freeze_control`, `yan_arcane_burn`, `yan_kjerag_dual_cap` |
| 2 | [`BV1yJ25zUEME`](https://www.bilibili.com/video/BV1yJ25zUEME) | 2026-12-28 | 魔法Zc目录 | 【明日方舟】卫戍协议联赛！《舟戍杯#3乌萨斯major》比赛录像 | `ursus_indom_brawler` |
| 3 | [`BV12w27zZESY`](https://www.bilibili.com/video/BV12w27zZESY) | 2026-12-27 | 黑脸儿DarkFace | 【卫戍攻略01】最能兜的一集！苏苏洛伊比利亚全局攻略 | `iberia_preci_deput` |
| 4 | [`BV1jz2jzCEhY`](https://www.bilibili.com/video/BV1jz2jzCEhY) | 2026-12-27 | 傲娇败犬太多了 | 【宝宝巴四#1】非坚雷情况下，佩佩/华法空弦四合院-银兔薇配件选择（含四合院叠层速查表） | `sargon_raid_skillful`, `sub_speed_skillful_swift_preci` |
| 5 | [`BV1SmSgz9Ebd`](https://www.bilibili.com/video/BV1SmSgz9Ebd) | 2026-12-26 | 雷霆大思考 | 95%胜率！AI卫戍协议，最轮椅叙拉古打法 | `siracusa_lethania_dual` |
| 6 | [`BV1rAS3zCEXZ`](https://www.bilibili.com/video/BV1rAS3zCEXZ) | 2026-12-26 | 奈七奈 | 【卫戍协议】自动倒转！一回合能给队友发10个缪缪？3金白手起家干满8个999！ | `sub_econ_visi_invest_loop` |
| 7 | [`BV1KWSxz4E33`](https://www.bilibili.com/video/BV1KWSxz4E33) | 2026-12-24 | 柠檬味の小小猪 | 【卫戍协议：规程】焰尾队608莱塔尼亚302奥术201谢拉格201卡西米尔200聚合72灵巧 | `kazimierz_lethania_dual_arcane` |
| 8 | [`BV1FUSpzkEv4`](https://www.bilibili.com/video/BV1FUSpzkEv4) | 2026-12-24 | 卑微_の中二骚年 | 道中不区的慢本奇迹倒转攻略 | `sub_econ_visi_invest_loop`, `sub_immune_mira_doc_indom` |
| 9 | [`BV14DUmzWEZi`](https://www.bilibili.com/video/BV14DUmzWEZi) | 2026-12-23 | 柠檬味の小小猪 | 超高下限！灵巧奥术莱塔尼亚运营思路保姆级解说一图流【卫戍协议：规程】 | `kazimierz_lethania_dual_arcane`, `lethania_arcane_mira`, `siracusa_lethania_dual` |
| 10 | [`BV1gdSAzKELJ`](https://www.bilibili.com/video/BV1gdSAzKELJ) | 2026-12-22 | 猫鱼喵喵喵喵喵喵喵喵 | 炎谢：超高上限的选择 全场实况解说运营思路讲解【卫戍协议：规程】 | `yan_kjerag_dual_cap` |
| 11 | [`BV1nPUxzjEnc`](https://www.bilibili.com/video/BV1nPUxzjEnc) | 2026-12-20 | 星梦黄昏月 | 【经典玩法、炎维炎谢】复奏超强势超稳定的炎维炎谢，附省流图 | `yan_arcane_burn`, `yan_kjerag_dual_cap`, `yan_victoria_dual_equip` |
| 12 | [`BV1m5U7ziEoh`](https://www.bilibili.com/video/BV1m5U7ziEoh) | 2026-12-19 | PoopybutthoIe | 【卫戍协议】二本pith阿戈尔四场超详细讲解！！ | `egir_indom_devour` |
| 13 | [`BV1YkULzzEA6`](https://www.bilibili.com/video/BV1YkULzzEA6) | 2026-12-19 | 柠檬味の小小猪 | 轻松上手！迅捷灵巧乌萨斯运营思路保姆级解说一图流【卫戍协议：规程】 | `ursus_indom_brawler`, `ursus_swift_arcane` |
| 14 | [`BV1hMmRzGERG`](https://www.bilibili.com/video/BV1hMmRzGERG) | 2026-12-17 | カワカミ | 卫戍协议：规程阿戈尔本家卡牌用法介绍 | `egir_iberia_deepsea_dual`, `egir_indom_devour` |
| 15 | [`BV1TkmZz2EPi`](https://www.bilibili.com/video/BV1TkmZz2EPi) | 2026-12-17 | 冷殿-feat_ika | 【卫戍协议】维多利亚运营思路与关底暴力美学分享 | `victoria_equip_stead`, `yan_victoria_dual_equip` |
| 16 | [`BV1iLUNz7EdY`](https://www.bilibili.com/video/BV1iLUNz7EdY) | 2026-12-15 | 星梦黄昏月 | 【偶尔解腻，尝个咸淡】机械师灵巧不屈卡西米尔，附省流图 | `kazimierz_raid_skillful` |
| 17 | [`BV1J1CmzFEa4`](https://www.bilibili.com/video/BV1J1CmzFEa4) | 2026-12-14 | 金乌___ | 【冻河2实战】萨谢双雪雪！轻松百万DPS的玻璃大炮 | `ursus_swift_arcane` |
| 18 | [`BV1HiC1ztE9g`](https://www.bilibili.com/video/BV1HiC1ztE9g) | 2026-12-13 | owo流星owo | 【倒转区必看！】卫戍三大类倒转方式（含全类型全局精讲） | `lethania_arcane_mira`, `sub_econ_visi_invest_loop`, `sub_immune_mira_doc_indom` |
| 19 | [`BV143k9zXEzU`](https://www.bilibili.com/video/BV143k9zXEzU) | 2026-12-08 | 取之_有道 | 【卫戍协议∶规程】维多利亚从基础到进阶！一期视频教您从零精通维多利亚！ | `victoria_equip_stead`, `yan_victoria_dual_equip` |
| 20 | [`BV1atCMzMEf6`](https://www.bilibili.com/video/BV1atCMzMEf6) | 2026-12-06 | 纳努克信徒 | 一口气看完常见的伊比利亚误区，你的伊比利亚吸血了吗 | `egir_iberia_deepsea_dual`, `iberia_preci_deput` |
| 21 | [`BV1RjCPzFEDM`](https://www.bilibili.com/video/BV1RjCPzFEDM) | 2026-12-06 | 纯这昵称不够长呢 | 超低叠层也能打50%？！无限技能！新版本迅捷萨尔贡一图流攻略！ | `sargon_raid_skillful` |
| 22 | [`BV1GykYz6EfF`](https://www.bilibili.com/video/BV1GykYz6EfF) | 2026-12-05 | lei_莫提 | 【卫戍协议】不怕ban位，无需四合院，精灵迅谢拉格低本流坚雷思路讲解 | `kjerag_freeze_control`, `sub_speed_skillful_swift_preci` |
| 23 | [`BV1GKkYziEzw`](https://www.bilibili.com/video/BV1GKkYziEzw) | 2026-12-05 | YaCkylove | 【卫戍协议】叙拉古焚诀 轮椅！但走地流Goat！上能和高远见争播报！一图流+ppt+实战 | `siracusa_lethania_dual` |
| 24 | [`BV1f9kCzVEeC`](https://www.bilibili.com/video/BV1f9kCzVEeC) | 2026-12-03 | 梦灵飞鸟 | 明日方舟_卫戍协议攻速机制讲解 | `sub_speed_skillful_swift_preci` |
| 25 | [`BV1Lq16zuEXH`](https://www.bilibili.com/video/BV1Lq16zuEXH) | 2026-12-02 | YaCkylove | 【卫戍协议】卡西米尔焚诀！卡真的不是吸血阵容！一图流+PPT+实战视频讲解 | `kazimierz_raid_skillful` |

> **其余 3 套手工基线卡信源**：`siheyuan_sargon_skillful` 与 `siracusa_lappland_swarm` 来自 PRTS 真值审计（`2026-12-03`，`verified`）；`kjerag_swift_snhunt_tocka` 来自策略构筑合成（`Stronghold Strategist §9.4`，`2026-12-04`，`theorycrafted`）。另 `sub_immune_mira_doc_indom` 结合了 2 篇 B 站倒转攻略与 PRTS 真值审计。

---

## 四、DeepSeek Flash 管道加速优化笔记（Pipeline Speedup Notes）

针对 M3 离线采集管道在批量提炼 27 篇 B 站攻略时的吞吐与成本瓶颈，我们对 `deepseek-flash`（`https://api.deepseek.com/v1/chat/completions`）实施了 4 项实测校准优化：

1. **原生关闭思考链（`thinking: {"type": "disabled"}`）与 VLM 空响应根因修复**（`llm_deepseek.py`、`vlm_image.py`）：
   - 实测对比发现：`reasoning_effort: "low"` 在 L1 仍消耗 `98` reasoning tokens（`1.07s`），在 VLM 更是将全部 `2048/2048` tokens 耗尽在思考链中导致 `content=""`（`10.04s`，即 `Empty VLM response content` 根因）；`reasoning_effort: "minimal"` 与 `enable_thinking: false` 均被服务端忽略（消耗 `231–294` reasoning tokens）。
   - 统一改用 DeepSeek 原生参数 **`thinking: {"type": "disabled"}`** 后，L1 / L2 / VLM 全部达到 **`HTTP 200` + `reasoning_tokens=0`**（L1 `0.99s` / VLM `0.85s` 产出干净 JSON，与 `reasoning_effort: "none"` 等效）。
2. **B站防盗链图片直连内联加速**（`vlm_image.py`）：
   - `_inline_hotlink_image` 优先使用 `trust_env=False` 直连 B 站图床 CDN，单图拉取耗时由 **`6.61s` 降至 `0.42s`**；端到端实测 `extract_infographic_vlm`（`BV1gdSAzKELJ`）仅耗时 **`2.33s`**（`1,552 tokens`，准确识别 `["炎狱炎熔", "凛御银灰"]`）。
3. **战术关键词高密度字幕截断**（`llm_deepseek.py`）：
   - `build_l2_messages` 内置 `truncate_transcript(text, max_chars=9000)`：按时间顺序保留 ~3,000 字开头 + ~4,000 字战术关键词密度最高中段（盟约/叠层/转职/站位/装备/检索/主C/升本/策略/避坑）+ ~2,000 字结尾，显著压缩超长实况视频的输入 Token 膨胀。
4. **CLI 多线程并发提炼（`--workers 4`）**（`cli.py`）：
   - `weishu_pipeline extract --workers 4` 基于 `ThreadPoolExecutor` 并发执行，保持输入顺序、线程安全汇总 Token/跳过/失败计数并隔离单条异常。

### 实测性能与成本基准

| 压测场景 | 优化前 | 优化后（`thinking: disabled` + `--workers 4`） | 提速 / 成本结论 |
| :--- | :---: | :---: | :--- |
| **3 篇炎谢对照集** (`yanxie_raw.json`) | `3m16s` (`196s`) | **`13.21s`** 提炼（**`13.46s`** 总墙钟） | **~14.8x 提速**，3/3 成功，`27,360 tokens`，预估成本 **`¥0.0616`** |
| **27 篇全量 B 站攻略库** (`batch_harvest`) | 预计 ~30 分钟 | **`77.13s`**（27/27 成功，`skipped_l1=0`, `failed=0`） | 平均 **`2.86s/篇`**，`234,069 tokens`，全库提炼预估仅 **`¥0.5267`** |
| **VLM 一图流单图提炼** (`BV1gdSAzKELJ`) | `10.04s`（偶发空串失败） | **`2.33s`**（`0.42s` 拉图 + `0.85s` 推理） | 100% 稳定非空 JSON，`1,552 tokens` |
