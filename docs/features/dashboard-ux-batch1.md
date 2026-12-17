# 看板顺手度第 1 批（Dashboard UX Batch 1，UX1）

状态：**Approved（UX1-Q1 已定，UX1-Q2 按默认）— 待实现授权**

来源：`docs/reviews/dashboard-ux-review-2026-12.md`（2026-12-17 审查 3200）里的 H2、H5、M3、M7、M9、L1。Product Owner 2026-12-17 选定先做这一批（“写第 1 批 spec”）。

## 1. 目标

把几处“用起来别扭但改起来小”的问题先修掉，不涉及新业务规则、数据结构、后端接口或视觉大改：

| # | 审查编号 | 问题 | 本批要做到的效果 |
|---|---|---|---|
| UX1-1 | H2 | 日期下拉约 70 项，其中约 50 项是“（空）” | 下拉里只有有数据的日期，“最新”写出实际日期 |
| UX1-2 | H5 | 档案页排序选“线路名”实际不排序（沿用服务端顺序），和地图页顺序不一致 | 两页都按线路编号自然排序 |
| UX1-3 | M3 | 档案页搜索后只剩 1 行，标题仍写“37 条” | 标题显示“匹配数 / 总数” |
| UX1-4 | M7 | 同事看到的提示里有 `npm run ...` 命令 | 主文字改成业务语言，命令收进可展开的“技术信息” |
| UX1-5 | M9 | “部分 DMS / DMS”文字徽章紧贴在单量数字后面（“2,156部分 DMS”） | 换成数字旁的小标记，列表底部一行说明 |
| UX1-6 | L1 | 两页浏览器标签标题格式不一致 | 统一为“页面名 · 产品名” |

## 2. 与已有决定的关系（必须先看）

- **UX1-1 与 DV 的 V1 / DV-Q2 冲突。** `docs/features/date-view.md` 第 2 节 V1（Product Owner 2026-11-12）：“没有数据的日期也列出，在日期旁边标‘（空）’”；DV-Q2 默认“（空）日期可以选”。本批 UX1-1 改掉这条决定：Product Owner 2026-12-17 确认**只列有数据的日期**（UX1-Q1），V1 中“空日期也列出”由本 spec 取代；空日期仍可通过 URL 打开（3.1 第 3 条）。
- **UX1-5 保留 ZV 的信息。** `docs/features/zip-daily-volume.md` 规定单量来自日报、缺失时用 DMS 领件量补足，并提示来源。本批只改提示的**样子和位置**，来源判断（`total_volume_source`：`daily_report` / `mixed` / `dms`）和悬停说明文字不变。
- **UX1-2 不改其他排序。** PC（`docs/features/profile-clean.md`）保留的总单量 / PPH / 首票价格 / 难度排序行为不变；地图页“按 DSP”分组时的组顺序（按 ZIP 数降序）不变，只改组内和普通模式下的线路顺序规则。
- 本批不碰正在进行的设计稿工作（顶栏品牌字样、配色、布局）；UX1-6 只改浏览器标签标题，不改页面上的品牌字样。

## 3. 方案

### 3.1 UX1-1 日期下拉（H2）

现状：`web/date-view.js:28` `dateOptions(days)` 把 `snapshot-days` 返回的每一天都列出，`has_data === false` 的加“（空）”。两页共用。

改为（按 UX1-Q1 推荐方案）：

1. 下拉只列 `has_data !== false` 的日期，倒序。
2. 第一项“最新”改为“最新（12/16）”，括号里是列表中最近一个 `has_data` 的日期（同年用 `MM/DD`，跨年用 `YYYY/MM/DD`，复用 `formatViewDate`）。没有任何有数据的日期时仍显示“最新”。
3. URL 里带的 `?date=` 是空日期（旧链接 / 分享链接）时：这一天仍作为一个选项出现并选中，标“（空）”，页面仍显示现有的空状态（“12/13 没有数据 · 查看 12/11”）。即现有“保留列表外的日期”逻辑继续生效。
4. 后端 `snapshot-days` 接口不改；过滤只在前端做。

### 3.2 UX1-2 线路名排序（H5）

现状：
- 档案页 `web/app.js:79-87`：选 `name` 时 `sort = { key: null }`，`web/format.js:4` `sortRows` 对未知 key 返回原顺序 → 服务端顺序。
- 地图页 `web/map-state.js:87` 和 `web/map-panel.js:73` 用 `a.route_name.localeCompare(b.route_name)`。

改为：
1. 在 `web/format.js` 新增一个共享的线路名比较函数（如 `compareRouteName`），用 `localeCompare(…, undefined, { numeric: true, sensitivity: 'base' })` 做自然排序（`SFO01-3` < `SFO01-10`），名称为空的排最后，再按原顺序稳定。
2. 档案页：`sortRows` 支持 `name` key（升序），默认排序即按线路名；其他 key 的现有行为、同值保持原序的规则不变。
3. 地图页：`map-state.js:87`、`map-panel.js:73` 改用同一个比较函数。
4. 档案页和地图页同一站点同一筛选下的线路顺序一致。

### 3.3 UX1-3 搜索后的计数（M3）

现状：`web/app.js:159` 标题计数只在选了 DSP 时显示“x / 总数”，本地搜索（`localFilter`）不影响计数。

改为：
- 没有 DSP 筛选、没有搜索：`37 条`（不变）。
- 有 DSP 或搜索任一：`<可见行数> / <总数> 条`，可见行数 = 实际渲染的行数（DSP 和搜索同时生效后）。
- 地图页不改：5 位 ZIP 搜索是“定位到该 ZIP 并选中线路”，列表不过滤是现有设计（`map-state.js:91-95`）；线路名搜索已经会过滤并更新“x 条线路”。

### 3.4 UX1-4 提示文字去掉开发命令（M7）

涉及的文字：

| 位置 | 现在 | 主文字改为（推荐） |
|---|---|---|
| `web/format.js:21` `profileText.empty` | “所选站点 暂无数据。请运行 npm run dms:scrape 创建快照。” | “该站点还没有数据，请联系管理员更新。” |
| `web/format.js:31` `profileText.scrapeHint` | “可运行 npm run dms:scrape-route-details … 获取。” | “ZIP 详情还未获取，请联系管理员更新。” |
| `web/map-text.js:48` `loadError`（`postal_codes_missing`） | “… 请运行 npm run dms:scrape -- --station X。” | “无法加载线路地图：该站点缺少线路邮编数据，请联系管理员更新。” |
| `web/data-status.js:21` `languageNotice` | “… 如仍失败，请运行 npm run dms:login 重新登录。” | 只在“更新记录 / 刷新”面板出现，面向操作刷新的人；**保持原文**，不在本批改（UX1-Q2 可改）。 |

做法：
1. 主文字用上表业务语言；原来的命令放进同一位置下方一个默认收起的 `<details><summary>技术信息</summary>…</details>`，内容是原命令，供管理员复制。
2. 错误码（如 `(postal_codes_missing)`）也放进“技术信息”，不在主文字里出现。
3. 不改任何判断逻辑、重试按钮行为和触发条件。

### 3.5 UX1-5 单量来源标记（M9）

现状：`web/format.js:110-118` `decorateVolume` 在单量数字节点里追加 `<span class="volume-source">部分 DMS</span>` 或 `DMS`，`title` 是说明文字。用在档案列表、ZIP 表、地图列表等处。

改为：
1. 徽章改为数字右上方的小标记：`部分 DMS` → 空心小圆点 `◐`，`DMS` → 实心小圆点 `●`（字号约 0.7em，颜色用现有次要文字色，不用状态色），与数字之间留 2–4px 间距。
2. 保留 `title` 说明文字，并加 `aria-label`（如“单量来源：部分邮编用 DMS 领件量补足”），屏幕阅读器可读。
3. 档案页线路列表底部（列表滚动区之后、固定可见）加一行小字脚注，仅当当前列表里至少有一行带标记时显示：“● 日报不可用，显示 DMS 领件量　◐ 部分邮编用 DMS 补足”。
4. 数字列右对齐不受标记影响（标记不占数字宽度或各行等宽占位），保证数字竖向对齐。
5. 来源判断、`title` 文案、日报日期 title 不变。

### 3.6 UX1-6 标签标题（L1）

现状：`web/index.html:6` “美西线路画像”；`web/map.html:6` 和 `web/map-text.js:67` “线路地图 — NC Ops Console”。

改为（UX1-Q2 默认）：
- 档案页：`线路档案 · 美西运营看板`
- 地图页：`线路地图 · 美西运营看板`
- 产品名放在一个共享常量里（如 `web/format.js` 或现有共享文本模块），两页引用，不各写一份。
- 页面内顶栏品牌字样（`web/data-status.js:5` “West Region Ops Dashboard”）不改。

## 4. 影响的模块

| 文件 | 改动 | 任务 |
|---|---|---|
| `web/date-view.js` | `dateOptions` 过滤空日期、“最新（日期）” | T1 |
| `web/app.js`、地图页日期调用处（`web/map-view.js` 或 `web/map-panel.js`，以实际代码为准） | 传入当前 URL 日期，保证空日期链接仍可选中 | T1 |
| `web/format.js` | `compareRouteName`、`sortRows` 支持 `name` | T2 |
| `web/app.js` | 排序 `name` 不再置空；计数规则 | T2 |
| `web/map-state.js`、`web/map-panel.js` | 改用共享比较函数 | T2 |
| `web/format.js`、`web/map-text.js`、显示这些文字的渲染处 | 文案 + “技术信息”折叠 | T3 |
| `web/format.js` `decorateVolume`、`web/styles.css`、`web/app.js` 列表脚注 | 来源标记 + 脚注 | T4 |
| `web/index.html`、`web/map.html`、`web/map-text.js` | 标题 | T3（顺带） |

不改：`server/`（API、数据访问、builder、DMS）、数据库、`package.json`、`docs/data-schema.md`。新增 web 文件时要同步 `server/src/api/static-files.js` 白名单，并提醒 Product Owner 运行中的 3000 / 3100 需重启（memory：新 web 文件在运行中的服务会 404）；**优先不新增文件**。

## 5. 边界情况

- 片区视图（多个 Station）：日期“有数据”沿用 `snapshot-days` 现有的片区合并规则（DV-Q1），本批不改。
- `snapshot-days` 不可用（JSON 模式 / 请求失败）：保持现有行为（隐藏日期选择、回到最新）。
- 线路名为空或重复：空名排最后；同名按原顺序。
- 搜索结果为 0：计数显示 `0 / 37 条`，现有“没有匹配的线路”提示不变。
- 列表里没有任何 DMS 来源：不显示脚注。
- 390px 窄屏：标记和脚注不造成横向滚动。

## 6. 验收标准

- **UX1-AC1** 两页日期下拉不再出现“（空）”选项；第一项为“最新（MM/DD）”，括号日期 = 最近一个有数据的日期；没有有数据日期时显示“最新”。
- **UX1-AC2** 用 `?date=<空日期>` 打开任一页：该日期作为“MM/DD（空）”选中，页面显示现有空状态和“查看最近有数据日”按钮；从下拉切换到其他日期后，该空日期选项消失。
- **UX1-AC3** 档案页默认（“线路名”）顺序为自然排序：`SFO01-003` 在 `SFO01-004` 之前，`SFO01-054` 在最后；`X-9` 排在 `X-10` 之前（单元测试）。地图页同站点同筛选下的线路顺序与档案页一致。
- **UX1-AC4** 总单量 / PPH / 首票价格 / 难度排序结果与改动前一致（现有 `profile-sort` 测试全部通过）。
- **UX1-AC5** 档案页搜索后标题为“可见行数 / 总数 条”；同时选 DSP 时可见行数同时计入两种筛选；清空搜索且未选 DSP 时回到“37 条”。
- **UX1-AC6** UX1-4 表中 3 处主文字不含 `npm`、`--station` 或错误码；原命令可在“技术信息”展开后看到；`languageNotice` 未改（除非 UX1-Q2 另有决定）。
- **UX1-AC7** 单量来源标记显示为 ● / ◐，悬停 `title` 与原说明文字一致，有 `aria-label`；数字列右对齐（任取两行，数字右边缘 x 坐标相差 ≤ 1px）；有标记时列表底部显示脚注，没有时不显示。
- **UX1-AC8** 浏览器标签标题为“线路档案 · 美西运营看板”“线路地图 · 美西运营看板”（或 UX1-Q2 确定的名称）；产品名只定义一处。
- **UX1-AC9** 不新增依赖；不改 `server/` 和数据库；`npm test` 全部通过；`git diff --check` 通过；390px 无横向滚动；中文文案。

## 7. 测试要求

- 单元测试：`dateOptions` 过滤和“最新（日期）”；保留 URL 空日期；`compareRouteName` 自然排序；`sortRows` 的 `name` key；计数文字；`decorateVolume` 输出标记 / title / aria-label；文案不含 `npm`。
- 按模块放进现有测试文件（`server/test/date-view-web.test.js`、`server/test/profile-sort.test.js`、`server/test/map-state.test.js` 等），不按任务编号新建测试文件。
- 浏览器检查只用 3200（或 Codex 自己起的临时静态服务 + 合成数据），不碰 3000，不触发刷新或 DMS 抓取；检查后清理 headless Chrome。

## 8. 风险

- UX1-1 改的是 PO 以前定下的规则（V1），必须先确认（UX1-Q1）。
- UX1-5 改了单量数字节点的结构，现有测试或样式可能依赖 `.volume-source` 文本，需同步更新测试，不能删掉测试断言了事。
- 风险整体低：只有前端，不涉及数据、权限、部署。按 `CLAUDE.md` 第 6 节，属于代码改动，完成后提交前仍需 Product Owner 确认。

## 9. 任务拆分

| 任务 | 内容 | 对应 AC | 授权 |
|---|---|---|---|
| UX1-T1 | 日期下拉过滤空日期 + “最新（日期）” + 空日期链接兼容 | AC1、AC2、AC9 | 实现授权；UI 预览签字 |
| UX1-T2 | 共享线路名自然排序（两页）+ 档案页搜索计数 | AC3、AC4、AC5、AC9 | 实现授权；UI 预览签字 |
| UX1-T3 | 提示文字去命令 + “技术信息”折叠 + 标签标题 | AC6、AC8、AC9 | 实现授权（UX1-Q2 可用默认） |
| UX1-T4 | 单量来源标记 + 列表脚注 | AC7、AC9 | 实现授权；UI 预览签字 |

四个任务改的文件基本不重叠（T2 和 T4 都碰 `web/format.js` / `web/app.js` 的不同函数），按 T1 → T2 → T3 → T4 顺序串行。

## 10. 待确认

- ~~**UX1-Q1**~~（已定）日期下拉是否改为只列有数据的日期？→ **只列有数据的**（Product Owner 2026-12-17），取代 DV 的 V1。
- **UX1-Q2** 产品中文名用“美西运营看板”可以吗（标签标题用）？另外，“更新记录”面板里给操作员看的 `npm run dms:login` 提示要不要也收进“技术信息”（默认不改）？

## 11. 实现记录（Implementation Notes）

（实现后填写）
