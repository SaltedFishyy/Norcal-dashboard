# 英文界面 / English UI

- 状态：**Approved**（Product Owner 2026-12-28 经讨论会话确认要做，并确认第 2 节用语表；同日在实现会话要求连续做，不逐批等待）。提交和发布另等 Product Owner 确认。
- 范围：线路档案 `/` 和线路地图 `/map` 的界面文字。电脑版优先。只改前端，不改 API、数据、依赖。
- 不翻译：PPH、DSP、DMS、ZIP；线路编号、DSP 名、站点代码、地址；报价表里的备注等数据内容；地图底图上的地名。
- 不做：Worker 页面单独翻译；第三种语言。

## 1. Product Owner 已确认的行为

- **EN-1** 两个页面右上角都有“中 / EN”按钮，默认中文。
- **EN-2** 点一下马上切换，不刷新页面，已选的站点、线路、筛选不丢。
- **EN-3** 每台电脑各自记住，两个页面共用。网址也可以带语言。
- **EN-4** 按钮、标题、提示、图例、报错、片区名都翻译。

## 2. 用语表（Product Owner 2026-12-28 已确认）

重点用语：

| 中文 | 英文 | 说明 |
|---|---|---|
| 总单量 | Total Volume | 来自日报 |
| 领件量（DMS） | Pickup Volume (DMS) | 来自 DMS，必须和总单量区分 |
| 熟手 PPH | Experienced PPH | |
| 首票价格 / 续票 | First Parcel Price / Additional Parcel | |

其他用语：

| 中文 | 英文 |
|---|---|
| 美西运营看板 | West Region Ops Dashboard |
| 线路档案 / 线路地图 | Route Profiles / Route Map |
| 片区 / 站点 / 线路 / 邮编 / 总览 | District / Station / Route / ZIP / Overview |
| 平均 PPH / 件 / 无报价 | Average PPH / pcs / No Quote |
| 首公里距离 | First-Mile Distance |
| 人工难度 / 线路难度 / ZIP 难度 / 难度分布 | Manual Difficulty / Route Difficulty / ZIP Difficulty / Difficulty Breakdown |
| 占比 / 持平 / 近 30 天趋势 | Share / No change / 30-Day Trend |
| 更新记录 / 刷新数据 / 区块深浅 / 仓库 | Update History / Refresh Data / Area Opacity / Warehouse |
| S 极难 / A 难 / B 中 / C 易 / D 极易 | S Very Hard / A Hard / B Medium / C Easy / D Very Easy |
| 按线路 / 按难易度 / 按价格 / 按 DSP / 按站点 | By Route / By Difficulty / By Price / By DSP / By Station |

- 片区名用 `config/districts.json` 的 `name_en`。
- 表里没有的按钮、提示、报错按普通英文翻译，用词和上表一致。会影响业务含义又不在表里的词，不猜，交讨论会话确认。

## 3. Claude 定的做法（可改）

- **EN-D1** 新文件 `web/i18n.js` 负责语言：`tr(中文, 英文)` 返回当前语言的文字，切换时通知页面。中英文写在同一处，不另建编号字典。
- **EN-D2** `mapText`、`warehouseText`、`profileText` 各有中英两份，字段必须一致，有测试检查。
- **EN-D3** 固定文字写在 HTML 的 `data-en`、`data-en-title`、`data-en-placeholder`、`data-en-aria-label` 上。
- **EN-D4** 切换时用已有数据重新画，不重新请求列表和地图数据；地图位置、图例筛选、搜索框内容、打开的线路和页签保持不变。
- **EN-D5** 按钮显示要切换到的语言：中文时显示 “EN”，英文时显示 “中”。放在太阳 / 月亮按钮左边。
- **EN-D6** 存储键 `nc-ops-console.language`。网址 `?lang=en` 或 `?lang=zh` 优先于已保存的设置，只对这次打开有效，不改对方电脑的设置；点按钮后保存，并同步网址里的 `lang`。两个页面之间的链接保留 `lang`。
- **EN-D7** 数字、价格、日期格式两种语言相同。
- **EN-D8** 逻辑判断用原始数据值（例如接口里的“A级 难”），只在显示时翻译。

## 4. 验收标准

- **AC1** 默认中文，中文版的文字和改动前一致。
- **AC2** 点按钮后马上变英文，EN-D4 列出的状态都保留；再点回中文同样如此。
- **AC3** 刷新、换页面后保持语言；`?lang=` 按 EN-D6 生效；设置无效时为中文。
- **AC4** 英文版两个页面、弹窗、提示框、报错里没有残留中文（不翻译的数据内容除外），有自动扫描测试。
- **AC5** 用词和第 2 节一致，Total Volume 和 Pickup Volume (DMS) 不混用。
- **AC6** 1280 和 1440 宽度下英文不溢出、不重叠，顶栏不换行，深色和浅色都正常。

## 5. 任务

实际执行时按 `CLAUDE.md` 第 4.2 节拆小。Done 表示 Claude 已审查，不表示 Product Owner 已签字。

| 任务 | 内容 | 状态 |
|---|---|---|
| EN-T1a、T1b | 语言切换、按钮、HTML 固定文字、共用文字 | Done |
| EN-T2、T2b、T2c | 线路档案：总览、列表、搜索的文字和立即切换 | Done |
| EN-T3a、T3b1、T3b2 | 线路详情、历史、趋势图、价格详情的文字和立即切换 | Done |
| EN-T4a、T4b、T4c | 线路地图的文字和立即切换 | Done |
| EN-T5a、T5b | 更新记录、刷新数据、报价同步的文字和立即切换 | Done |
| EN-T5c | 仓库面板和图层（修复 1 轮） | Done |
| EN-T6a1 | 英文标点，两处文字 | Done |
| EN-T6a2 | 英文排版（只加 `:root:lang(en)` 样式，中文版不变；修复 1 轮） | Done |
| EN-T6b | 补语言切换测试 | Done |

## 6. 实现记录

- **切换方式：** 每个区域记住“怎么画自己”，切换语言时用已有数据再画一次，不请求接口。
- **3200 检查（2026-12-28）：** 线路档案、线路详情、历史、价格详情、线路地图、更新记录切换时请求数为 0，切回后中文逐字相同。3200 是只读服务，没有“刷新数据”和“管理仓库”，这两个弹窗用模拟接口检查。
- **EN-T5c 修复：** 仓库表单报错时字段名一度显示成 `address` 这类代码，中文也受影响，已修复并补测试。
- **EN-T6a 第一次执行失败：** Codex 用量到上限，没有改动文件；之后拆成 T6a1 和 T6a2。
- **英文顶栏：** 窗口宽 1600px 以内时，英文版只显示选项，不显示“District”“Station”“DSP”“Date”和“Update History”字样（读屏软件仍能读到），因为英文更长，放不下。更宽时照常显示。中文版不变。
- **排版检查（2026-12-28，3200）：** 英文深色看了 1280、1440、1601、1920；英文浅色看了 1440；中文浅色看了 1280；中文深色看了 1440。没有重叠，浏览器没有报错。
- **邮编卡片检查（2026-12-28，3200）：** 10001（不在支持范围）、90001、90660 切换时请求数为 0，切回后中文逐字相同，焦点留在语言按钮上。
- **没有完全覆盖的：** 一个邮编属于多个站点的卡片，只有自动测试（切换后面板不关、中文能还原），没有在浏览器里看英文；刷新弹窗切换后的焦点没有自动测试。
