# 《卫戍协议》M3 离线攻略采集与提炼管道操作手册（M3_PIPELINE_GUIDE）

> **适用范围**：维护者本机离线运行（`F:\weishuxieyi`，Windows PowerShell 5.1 环境；命令串联请使用 `;`，不要使用 `&&`）。
> **架构红线**：本管道与双端离线客户端完全隔离，仅产出经 L3 确定性校验的标准 `ArchetypeCard` 并合入静态 `data/dist/bundle.json`；**严禁将任何真实 API Key、Cookie 或 Token 写入配置文件或提交至 Git**。

---

## 1. 环境准备与环境变量（零硬编码凭据）

所有敏感凭据仅通过当前 PowerShell 会话环境变量注入，`pipeline/config/sources.yaml` 中只保存环境变量名：

| 环境变量 | 用途 | 必填阶段 | 备注 |
| :--- | :--- | :--- | :--- |
| `BILI_COOKIE` | B站 WBI / 字幕 / 置顶评论 / Opus 采集认证 | `crawl --source bilibili` | 含 `buvid3; buvid4; SESSDATA; bili_jct`；缺省时部分接口可能触发 `-352/-412` |
| `NGA_COOKIE` | NGA `__output=11` JSON 接口认证 | `crawl --source nga` | 含 `ngaPassportUid; ngaPassportCid`；遇限流/403 会自动降级 HTML 解析 |
| `DEEPSEEK_API_KEY` | DeepSeek / OpenAI 兼容 L1 初筛与 L2 精抽 | `extract` | 回退顺序：`sources.yaml` 的 `api_key_env` → `DEEPSEEK_API_KEY` → `OPENAI_API_KEY` |
| `OPENAI_API_KEY` | 通用 OpenAI 兼容端点备用 Key | `extract` | 未设置 `DEEPSEEK_API_KEY` 时自动回退使用 |
| `VLM_API_KEY` | 可选 VLM 一图流长图解析 Key | `extract --vlm` | 回退顺序：`sources.yaml` 的 `vlm_api_key_env` → `DEEPSEEK_API_KEY` → `OPENAI_API_KEY` |

```powershell
# PowerShell 5.1 临时会话注入示例（请替换为个人真实凭据，切勿落盘或提交）
$env:BILI_COOKIE = "<your-bilibili-cookie>"
$env:NGA_COOKIE = "<your-nga-cookie>"
$env:DEEPSEEK_API_KEY = "<your-deepseek-or-openai-compat-api-key>"
$env:VLM_API_KEY = "<optional-vlm-api-key>"
```

- **基础运行命令前缀**：`pipeline\.venv\Scripts\python.exe -m weishu_pipeline <subcommand>`
- **查看全部 8 个子命令**：
  ```powershell
  pipeline\.venv\Scripts\python.exe -m weishu_pipeline --help
  # 子命令: sync, build, all, diff, export-hotwords, crawl, extract, validate
  ```
- **可选扩展依赖**（仅在需要对应能力时安装）：
  - B站无字幕视频 64kbps 音频下载：`yt-dlp`（缺失时自动跳过并返回 `None`）；
  - 本地离线 ASR 语音转写：`pipeline\.venv\Scripts\pip.exe install funasr modelscope`；
  - B站 TLS 指纹抗风控：`curl_cffi`（可选，默认使用 `httpx`）；
  - 小黑盒分享页动态渲染回退：`playwright`。

---

## 2. 核心配置文件与目录地图

| 路径 | 职责说明 |
| :--- | :--- |
| [patch_watermark.yaml](../pipeline/config/patch_watermark.yaml) | **版本水位线一等公民配置**：`season_id`、`patch_version`、`patch_effective_date`、`grace_window_hours`（默认 `12`）、`allow_pinned_errata_rescan`、`major_changelog_summary`、`changed_entities` |
| [sources.yaml](../pipeline/config/sources.yaml) | 多源采集与 LLM/VLM 默认配置：B站白名单 UP（`whitelist_ups`，首次运行需填入真实 `mid` 并设 `enabled: true`）、NGA `fid`（`-34587507`）、小黑盒分享链接正则、LLM `base_url` / 模型 / 预算上限（`max_cny_budget_per_run: 15.0`） |
| [slang_dict.json](../data/overrides/slang_dict.json) | 社区黑话与 ASR 同音错字归一化词典（自动映射至官方 `charId` / `bondId` / `trapId` / `bandId`） |
| `data/snapshots/<season>_<patch>/` | 历史官方解包切片归档（用于 `diff` 比对与防旧节点被删） |
| `data/inbox/` | 小黑盒 / NGA 油猴脚本导出 JSON 的本地收件箱目录 |
| `data/raw_cache/` | 采集与提炼中间产物默认落盘目录（`crawled_guides.json`、`extracted_drafts.json`） |
| `data/review_queue/` | L3 校验未通过或存在过时/幻觉实体的草稿隔离审核队列 |
| `data/archetypes/<season_id>/` | 校验通过的正式流派卡 `<archetypeId>.json`（`build` 自动合入 `bundle.json`） |
| `data/archetypes/drafts/` | 理论构筑草稿区（`build` 时强制标为 `verificationStatus: "theorycrafted"`，可用 `--no-drafts` 排除） |
| `data/dist/` | 最终产物：`bundle.json`、`manifest.json`、`funasr_hotword.txt` |

---

## 3. CLI 全子命令操作速查

### 3.1 `sync`：同步官方解包并归档快照

从 `torappu.prts.wiki`（备份源 `ArknightsAssets`）动态探测 `versionInfoDict` 最新版本并归档至 `data/snapshots/<activityId>_<versionId>/`：

```powershell
# 常规增量同步（检测 data_version.txt 变动后下载）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline sync

# 强制重新拉取原始表
pipeline\.venv\Scripts\python.exe -m weishu_pipeline sync --force

# 纯离线模式：仅用现有 data/raw_cache/ 重新归档快照
pipeline\.venv\Scripts\python.exe -m weishu_pipeline sync --offline
```

### 3.2 `diff`：双快照比对、推进水位线与存量标废

比对两个归档快照的盟约、干员、特质（含赋予特质反查归属干员）、装备与策略变动：

```powershell
# 仅查看差异摘要（--from / --to 可传 data/snapshots 下的目录名或完整路径）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline diff --from act3autochess_V3_1 --to act3autochess_V3_1_1

# 自动回写 patch_watermark.yaml 并把命中变动实体的存量流派卡标为 needs_review
pipeline\.venv\Scripts\python.exe -m weishu_pipeline diff `
  --from act3autochess_V3_1 `
  --to act3autochess_V3_1_1 `
  --update-watermark `
  --mark-stale `
  --patch-version V3_1_1 `
  --effective-date "2026-12-02T16:00:00+08:00"
```

常用可选参数：`--watermark <path>`（默认 `pipeline/config/patch_watermark.yaml`）、`--archetypes-dir <dir>`（默认 `data/archetypes`）。

### 3.3 `export-hotwords`：生成 FunASR 专有名词热词表

从官方 `bundle.json` + `data/overrides/slang_dict.json` 自动导出全量干员/盟约/装备/策略与黑话热词（自动剔除 DIY 占位槽，当前基线导出 **422 条**热词至 `data/dist/funasr_hotword.txt`）：

```powershell
pipeline\.venv\Scripts\python.exe -m weishu_pipeline export-hotwords

# 自定义输入/输出路径
pipeline\.venv\Scripts\python.exe -m weishu_pipeline export-hotwords `
  --bundle data\dist\bundle.json `
  --slang data\overrides\slang_dict.json `
  --out data\dist\funasr_hotword.txt
```

### 3.4 `crawl`：多源社区攻略采集（强水位线截断）

所有采集器均严格执行 `published_at >= patch_effective_date - grace_window_hours` 硬截断，并按 `(platform, source_id)` 自动去重，输出标准 `RawGuideItem[]` JSON（默认 `data/raw_cache/crawled_guides.json`）。

```powershell
# 1) B站采集（L0 水位线+收藏/投币/时长过滤 -> L1 AI 总结 -> L2 字幕/简介/置顶评论/Opus）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline crawl --source bilibili --mode normal --max-items 30

# 2) B站热修模式：重扫白名单稿件的 UP 主置顶勘误评论
pipeline\.venv\Scripts\python.exe -m weishu_pipeline crawl --source bilibili --mode hotfix

# 3) NGA 采集（__output=11 JSON 直出，403/限流/截断时自动降级 HTML 解析）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline crawl --source nga --max-items 30

# 4) 小黑盒合规采集（严禁 Native hkey 全站爬取！仅支持 Plan A 分享链接 & Plan B 本地收件箱）
# Plan A：解析单条分享链接（api.xiaoheihe.cn/v3/bbs/app/api/web/share?link_id=... 或 xiaoheihe.cn/a/<id>）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline crawl --source heybox --share-url "https://www.xiaoheihe.cn/a/<share_id>"

# Plan B：批量导入 data/inbox/ 收件箱（或通过 --inbox 指定目录）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline crawl --source heybox --inbox data\inbox

# 5) 一次运行全部三源
pipeline\.venv\Scripts\python.exe -m weishu_pipeline crawl --source all --mode normal --out data\raw_cache\crawled_guides.json
```

#### 小黑盒 / NGA 油猴脚本收件箱操作（Plan B，零风控）
1. 在浏览器 Tampermonkey / Violentmonkey 中安装 [weishu_heybox_exporter.user.js](../pipeline/src/weishu_pipeline/collectors/userscript/weishu_heybox_exporter.user.js)（`@grant none`，匹配 `xiaoheihe.cn/app/bbs/link/*`、`xiaoheihe.cn/a/*`、`bbs.nga.cn/read.php*`、`nga.178.com/read.php*`）。
2. 正常浏览高价值攻略帖时，点击页面右下角悬浮按钮 **「导出至卫戍CLI收件箱」**，浏览器会下载标准 JSON 文件。
3. 将导出的 `.json` 文件移入 `F:\weishuxieyi\data\inbox\`，运行 `crawl --source heybox --inbox data\inbox` 即可自动完成水位线过滤、去重与归一化。

### 3.5 `extract`：低成本 LLM 漏斗提炼（L1 初筛 + 可选 VLM + L2 精抽）

使用 `httpx` 直连 OpenAI 兼容 `/chat/completions` 接口（默认 DeepSeek `https://api.deepseek.com/v1`，模型 `deepseek-chat`，可在 `sources.yaml` 中改为任意 OpenAI 兼容中转/模型）：

- **L1 初筛**：仅发送标题 + AI 总结 + 简介前 500 字，剔除无关水贴与旧版本搬运；
- **可选 VLM（`--vlm`）**：仅对命中启发式规则的“一图流/站位表/高纵横比长图”调用视觉模型，自动过滤头像/表情/GIF/普通截图；
- **L2 精抽**：注入 `patch_watermark.yaml` 的版本水位线、`major_changelog_summary` 与 `bundle.json` 生成的受控实体白名单，强制 JSON 输出与 `evidence_quotes` 证据句，解析失败自动触发 1 次纠错重试，并在结束时打印估算费用（CNY）。

```powershell
# 标准漏斗提炼（L1 + L2，不含 VLM）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline extract `
  --input data\raw_cache\crawled_guides.json `
  --out data\raw_cache\extracted_drafts.json

# 开启一图流 VLM 解析（适合含站位长图的专栏/小黑盒/NGA帖）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline extract `
  --input data\raw_cache\crawled_guides.json `
  --out data\raw_cache\extracted_drafts.json `
  --vlm

# 针对精选人工收件箱跳过 L1 直接精抽
pipeline\.venv\Scripts\python.exe -m weishu_pipeline extract `
  --input data\raw_cache\crawled_guides.json `
  --out data\raw_cache\extracted_drafts.json `
  --skip-l1
```

### 3.6 `validate`：L3 确定性防幻觉校验与多源融合

对 `extract` 产出的草稿执行 6 重确定性校验，杜绝“裸写库”：
1. **水位线与过时检测拦截**：`outdated_content_detected=true` 或发布时间早于水位线（`manual`/`prts`/置顶勘误重扫除外）直接路由至 `data/review_queue/`；
2. **实体归一化与白名单强校验**：结合 `bundle.json` + `slang_dict.json` 映射官方 ID，未命中实体记为 `UNRESOLVED_ENTITY` 拦截；
3. **转职装备真值校验**：拦截全部 8 个不可转职盟约与 `giveBondId != targetBondId` 错误（`INVALID_TRANSFER_EQUIP`）；
4. **定向检索第一盟约与等阶校验**：核对 `bondIds[0]` 锚点、魔王通讯机空集自回退特例及信标/拟态同阶规则；
5. **单核心隐形 Ban 陷阱检测**：如发现单核心干员遗漏必活核心盟约（如冻河遗漏 `ursusShip`），自动告警（`MISSING_IMPLICIT_CORE_BOND`）并补齐；
6. **多源融合（`--merge`）**：按 `archetypeId` 聚合多篇校验通过的卡片，按时间新鲜度与置信度加权合并，对策略/白金偏好/升本节奏/9人口依赖等作者分歧自动写入 `sources[].conflictNote`。

```powershell
# 校验、多源融合并落盘至 data/archetypes/<season_id>/（失败样本自动转入 data/review_queue/）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline validate `
  --input data\raw_cache\extracted_drafts.json `
  --merge

# 指定自定义输出目录与审核队列目录
pipeline\.venv\Scripts\python.exe -m weishu_pipeline validate `
  --input data\raw_cache\extracted_drafts.json `
  --merge `
  --out-dir data\archetypes\act3autochess `
  --review-dir data\review_queue
```

### 3.7 `build` 与 `all`：构建静态数据包

```powershell
# 基于最新快照与 data/archetypes/<season_id>/*.json 构建 bundle.json + manifest.json（含 SHA-256）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline build

# 若需排除 data/archetypes/drafts/ 中的 theorycrafted 草稿卡
pipeline\.venv\Scripts\python.exe -m weishu_pipeline build --no-drafts

# 一键同步官方解包并重新构建（sync + build）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline all
```

---

## 4. 赛季与热修维护 SOP

### 场景 A：赛季内平衡热修（如 `V3_1` → `V3_1_1`）

```powershell
# Step 1: 同步官方解包并归档新快照
pipeline\.venv\Scripts\python.exe -m weishu_pipeline sync

# Step 2: 自动 Patch Diff，更新 patch_watermark.yaml 并将受影响存量流派卡标为 needs_review
pipeline\.venv\Scripts\python.exe -m weishu_pipeline diff `
  --from <old_snapshot_name> `
  --to <new_snapshot_name> `
  --update-watermark `
  --mark-stale `
  --patch-version <NEW_PATCH_VER> `
  --effective-date "<ISO-8601-TIMESTAMP+08:00>"

# Step 3: 人工补充 patch_watermark.yaml 中的 major_changelog_summary，并先重编基础包 + 刷新热词表
pipeline\.venv\Scripts\python.exe -m weishu_pipeline build
pipeline\.venv\Scripts\python.exe -m weishu_pipeline export-hotwords

# Step 4: 增量采集（B站 hotfix 置顶勘误重扫 + NGA/小黑盒收件箱新帖）
pipeline\.venv\Scripts\python.exe -m weishu_pipeline crawl --source all --mode hotfix --out data\raw_cache\hotfix_guides.json

# Step 5: L1/L2 低成本提炼与 L3 确定性防幻觉校验融合
pipeline\.venv\Scripts\python.exe -m weishu_pipeline extract --input data\raw_cache\hotfix_guides.json --out data\raw_cache\hotfix_drafts.json
pipeline\.venv\Scripts\python.exe -m weishu_pipeline validate --input data\raw_cache\hotfix_drafts.json --merge

# Step 6: 人工抽查 data/review_queue/（如有），合并 PRTS 勘误至 data/overrides/ 后最终打包
pipeline\.venv\Scripts\python.exe -m weishu_pipeline build

# Step 7: 全仓双端自动化回归（必须全绿后再分发 bundle.json + manifest.json）
pipeline\.venv\Scripts\pytest.exe -v pipeline\tests
pnpm.cmd typecheck; pnpm.cmd build; pnpm.cmd test
```

### 场景 B：大赛季换代 / 序列轮换（如序列Ⅰ → 序列Ⅱ）

1. **备份与 Schema 探测**：运行 `sync` 归档新赛季快照，核查 `autoChessData.versionInfoDict` 及新盟约池变动，更新 `data/overrides/ban_rules.yaml` 与 `data/overrides/mechanics_overrides.yaml`。
2. **旧赛季归档**：旧赛季流派卡保留于 `data/archetypes/<old_season_id>/`（或标记 `meta.status: "deprecated"`），新赛季流派卡写入独立目录 `data/archetypes/<new_season_id>/`。
3. **重置水位线与热词**：将 `pipeline/config/patch_watermark.yaml` 的 `season_id`、`patch_version`、`patch_effective_date` 与 `major_changelog_summary` 重置为新赛季开服日，运行 `build` + `export-hotwords` 刷新全量热词表与 `slang_dict.json`。
4. **冷启动采集与发版判断**：开荒期运行 `crawl --source all --mode normal` → `extract` → `validate --merge` → `build`；若无引擎层公式破坏性改动，**仅分发新版 `bundle.json` / `manifest.json` 供客户端热更新**，无需重发 `.exe` / `.apk`。

---

## 5. 离线回归与合规检查清单

在每次修改 `pipeline/`、词典或合入新流派卡后，执行以下离线回归命令（零外网依赖）：

```powershell
# 1) Python 管道全量测试（M3 验收基线：110 passed / 7 files）
pipeline\.venv\Scripts\pytest.exe -v pipeline\tests

# 2) TypeScript 全仓类型检查、生产构建与核心引擎/前端单测（M3 验收基线：53 passed / 9 files）
pnpm.cmd typecheck; pnpm.cmd build; pnpm.cmd test
```

- **合规与安全红线复核**：
  - 确认 `pipeline/config/sources.yaml`、`pipeline/src/`、`data/archetypes/` 中无任何真实 API Key 或 Cookie；
  - 小黑盒仅通过分享链接或油猴脚本导出收件箱进入，不引入任何 `hkey` 逆向代码；
  - 仅持久化结构化流派规则与 `sources` 出处链接/时间戳，不分发原作者完整图文或音视频。
