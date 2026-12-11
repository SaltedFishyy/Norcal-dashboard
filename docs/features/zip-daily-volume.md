# 邮编总单量（飞书“运营日报详情 / 邮编明细”）— Spec

状态：**Approved**（Product Owner 2026-12-10：“可以，然后在测试网页打开给我看”）。实现按下方任务表连续执行；migration 上正式库、正式库写入、`.env` 修改、Worker 重启属于停止条件，到时单独确认。

## 1. 目标

看板上“件量”改用飞书日报里的**总票数**，统一叫“**总单量**”：日报优先，日报不可用或没有该邮编时退回 DMS 领件量。

## 2. 已确认的决定（Product Owner 2026-12-10）

| # | 决定 |
|---|---|
| ZV1 | 数据源：飞书 wiki “运营日报详情”（wiki token `EkBJwE3ISioEiokLE9acJEbwnlb`）中只用工作表“邮编明细”（`pZXWLY`）。用报价同步的同一个飞书应用读取（2026-12-10 已开通 `wiki:node:read` 并验证可读）。 |
| ZV2 | 业务上“总票数”与 DMS“领件量”是同一种东西（PO 2026-12-10），看板统一显示名“**总单量**”。内部字段名（`pickup_volume`、`pickup_volume_daily`）不改。 |
| ZV3 | **每个邮编单独判断**：日报有效且有该邮编（站点 + 邮编匹配）→ 日报总票数；否则 → DMS `pickup_volume_daily`；两边都没有 → “—”。 |
| ZV4 | **日报有效**：库中最新报表日期距今天（America/Los_Angeles）不超过 2 天（今天、昨天、前天）。超过则整张日报不用，全部退回 DMS。 |
| ZV5 | **匹配**：日报“签出中心”= 看板站点代码（如 `ABQ01`），日报“邮编”= 路区 ZIP。站点内 ZIP 唯一（现有爬虫已校验），不会重复计数。 |
| ZV6 | **线路级总单量** = 该线路各邮编按 ZV3 取到的值之和（全部为 null 时显示“—”）。线路列表的数值、横条、“件量”排序，地图线路信息都用它。 |
| ZV7 | **标出来源**：使用 DMS 值的邮编旁显示小标记“DMS”，提示“日报中无此邮编，显示 DMS 领件量”；线路级若含 DMS 值也标出（如“部分 DMS”）。日报值旁注明报表日期。 |
| ZV8 | **线路历史 / 日期视图**：本版不改，仍是 DMS 领件量、仍叫“领件量”（历史数据保留）。改为切换日后用新算法、图上标切换日 → 后续单独任务（ZV-Q1）。 |
| ZV8a | 日报总票数与 DMS 件量出入较大（如 ABQ01-003：DMS 1586，日报 98；ABQ01 合计 DMS 15471、日报 19179）属正常，因当前单量暴涨（PO 2026-12-10）。不做校验或告警。 |
| ZV9 | 同步：Worker 每小时读一次（与报价同步同一个调度，报价同步后执行），日报每天约 17:41 PT 更新。按（报表日期, 签出中心, 邮编）写入并保留历史；同一键再次出现时更新数值。 |

## 3. 日报表结构（2026-12-10 实测）

`pZXWLY`“邮编明细”，约 1981 行 × 20 列，第 1 行表头，后 7 列为空：

`报表日期 | 运行时间(PT) | 签出中心 | 邮编 | 总票数 | 已妥投 | 异常件 | 妥投中 | 妥投率 | 异常率 | 主要DSP | 主要DSP票数 | DSP数`

示例：`2026-12-09 | 2026-12-09 17:41 | ABQ01 | 87144 | 2751 | 1015 | 58 | 1678 | 0.368957 | 0.021083 | ABQ-RWV | 2751 | 1`。数值单元格以**字符串**返回。

解析规则：按表头名定位列（不按列序号）；必需列：报表日期、签出中心、邮编、总票数。报表日期 `YYYY-MM-DD`；签出中心 `^[A-Z]{3}\d{2}$`；邮编 `^\d{5}$`；总票数为非负整数（数字或十进制整数字符串）。其他列可空，非法时存 null 并计 warning。不合格行拒绝（计数），不影响其他行。表头缺必需列 → 整次 `header_invalid`，不写库。同一（日期, 中心, 邮编）在表中重复：内容完全相同合并，不同则两行都拒绝。

## 4. 架构

```text
Lark wiki → sheet values → parse (zip-volume) → nc.zip_daily_volumes → reader view → volume index → route-map / profiles / route-details API → web
```

- 新目录 `server/src/zip-volume/`：`parse.js`（表头与行解析）、`db.js`（upsert）、`job.js`（一次同步 + 状态文件 `zip-volume-sync-status.json`）、`index.js`（构建 volume index 和合并规则 ZV3/ZV4/ZV6，纯函数）。
- 复用 `server/src/quotations/lark-client.js` 和 `lark-config.js`；client 增加 `getWikiNode(token)`（`GET /wiki/v2/spaces/get_node?token=…&obj_type=wiki` → `obj_token`）。
- 配置（`.env`，Worker）：`LARK_ZIP_VOLUME_WIKI_TOKEN=EkBJwE3ISioEiokLE9acJEbwnlb`、`LARK_ZIP_VOLUME_SHEET_ID=pZXWLY`。两者都设置才启用；未设置时跳过（不报错）。写库用现有 `NC_DB_QUOTATION_URL`（`nc_quotation` 角色）。
- migration `011_zip_daily_volumes.sql`：表 `zip_daily_volumes`（主键 `report_date, station_code, postal_code`；`total_pieces int NOT NULL CHECK >= 0`，其余列可空；`run_time_raw text`、`imported_at`、`updated_at`）；视图 `v_zip_daily_volume_latest`（最新报表日期的全部行 + `report_date`）；`GRANT SELECT` 视图给 reader，`GRANT SELECT, INSERT, UPDATE` 表给 `{{quotation_role}}`。
- 读取：`db-data-source` 增加 `readZipDailyVolumes()`；`server.js` 参照 `readPriceIndex` 构建 `readVolumeIndex`（失败返回 null → 全部用 DMS，不影响其他数据）。只在当前数据（无 `date` 参数）时使用；日期视图不用（ZV8）。JSON 数据源时为 null。

### 4.1 API 字段（新增，旧字段保留不变）

- ZIP 级（`/api/route-map` features、`/api/route-map/district`、`/api/route-map/zip`、`/api/route-details` 的 `zips[]`）：`zip_volume`（number|null）、`zip_volume_source`（`daily_report` | `dms` | null）、`zip_volume_report_date`（日报值时为 `YYYY-MM-DD`，否则 null）。
- 线路级（`/api/route-profiles` rows、route-map `routes[]` 和 `route`）：`total_volume`（number|null）、`total_volume_source`（`daily_report` | `mixed` | `dms` | null）、`total_volume_report_date`。线路无任何 ZIP 值时：`total_volume` 退回原 `pickup_volume`，source `dms`。
- `/api/route-details` 需要站点：用 detail 的 `station`。

## 5. 前端

- 线路档案列表：数值、横条、“件量”排序改用 `total_volume`；文字“件”不变；按钮文字“件量”→“总单量”。来源非 `daily_report` 时显示小标记。
- 路区详情弹窗：ZIP 表“领件量（日均）”列 → “总单量”，数值用 `zip_volume`，默认按它降序；“DMS”小标记 + 提示；表头或说明注明报表日期。路区级指标卡 “Pickup Volume / 领件量” → “总单量” 用 `total_volume`。
- 地图：ZIP 标注、ZIP 信息、线路信息中的件量 → `zip_volume` / `total_volume`，名称“总单量”，带 DMS 标记。
- 线路历史、日期视图：不改（ZV8）。

## 6. 不做

- 线路历史 / 日期视图切换（ZV-Q1）。
- 停止 DMS 产能抓取（ZV-Q2）。
- 3100 数据状态页显示同步行（ZV-Q3，本版只写状态文件和日志）。
- 日报其他列（妥投率等）的展示。

## 7. 验收标准

- **ZV-AC1** 解析：按表头定位；字符串数字转换；必需列缺失 → `header_invalid`；非法行拒绝并计数；重复键规则同第 3 节。
- **ZV-AC2** migration 011 在测试库可执行、可重复检查权限：reader 只能读视图；`nc_quotation` 可 upsert；其他角色无权限。
- **ZV-AC3** 同步写入为 upsert，单事务；`header_invalid` / Lark 读取失败不改库；状态文件记录结果与计数；不打印凭据。
- **ZV-AC4** 合并规则 ZV3/ZV4/ZV6 的纯函数测试：日报有效/过期、邮编匹配/不匹配、跨站同邮编不串、线路全日报/混合/全 DMS/全空。
- **ZV-AC5** API 新增字段正确，旧字段不变；volume index 读取失败时全部退回 DMS 且接口正常。
- **ZV-AC6** 前端按第 5 节显示；无 XSS（文本节点）；无数据显示“—”。
- **ZV-AC7** `npm test` 全部通过（新测试文件需加入 `server/test/index.js`）；`git diff --check` 通过。
- **ZV-AC8** 3200 预览：Product Owner 能看到总单量、DMS 标记和报表日期（Product Owner 签字）。

## 8. 任务拆分（Codex）

| 任务 | 内容 | 主要文件 |
|---|---|---|
| ZV-T1 | migration 011 + 解析 + DB upsert（测试库验证） | `server/db/migrations/011_zip_daily_volumes.sql`、`server/src/zip-volume/parse.js`、`server/src/zip-volume/db.js` |
| ZV-T2 | Lark wiki 读取 + 同步 job + Worker 调度 + CLI `npm run zip-volume:sync` | `lark-client.js`、`server/src/zip-volume/job.js`、`server/bin/worker.js`、`server/bin/zip-volume-sync.js`、`package.json`（scripts，非依赖） |
| ZV-T3 | volume index + 合并规则 + API 字段 | `server/src/zip-volume/index.js`、`server/src/db/db-data-source.js`、`server/src/api/server.js`、`server/src/route-map/route-map.js` |
| ZV-T4 | 前端显示 | `web/app.js`、`web/format.js`、`web/route-detail.js`、`web/map-panel.js`、`web/map-view.js`、`web/map-text.js` |

停止点：T1 后在正式库执行 migration 011（需 PO 确认）；T2 后修改 `.env`、首次正式同步写库（需 PO 确认）；Worker 重启以加载调度（需 PO 确认，可延后，预览只需手动同步一次）。

## 8.1 实现记录（2026-12-10）

| 任务 | 结果 |
|---|---|
| ZV-T1 | Done（r0 通过）。migration 011 已在正式库执行（PO 2026-12-10 确认）。 |
| ZV-T2 | Done（r0 通过）。`.env` 已加 `LARK_ZIP_VOLUME_*`；首次正式同步：1835 行、0 拒绝、报表日期 2026-12-09（PO 确认）。Worker 尚未重启，自动每小时同步待重启后生效。 |
| ZV-T3 | Done（r1 修复：route-profiles 读取 route detail 失败时不再整体失败）。 |
| ZV-T4 | Done，PO 2026-12-10 在 3200 签字。已知小缺口：地图 ZIP 悬浮提示只显示数值，无 DMS 标记（右侧 ZIP 信息栏有）。 |

全量测试 997/997 通过。代码未提交。

## 9. Open questions

- ZV-Q1 线路历史 / 日期视图是否改用总单量（切换日标记）。
- ZV-Q2 日报稳定后是否停止 DMS 产能（按邮编）抓取以减少请求。
- ZV-Q3 3100 数据状态页是否加“日报同步”一行。
