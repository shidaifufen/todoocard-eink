# 六色场景版式

目录已合并完全相同的重复项，同一资料的不同外观仍可预览后自行选择。旧文件链接继续可用，并跟随保留版式同步；已导入卡片和历史记录不会被清除。清理范围见 [目录合并记录](../../docs/CATALOG-CLEANUP.md)。

[制作自己的看板与投稿](../CONTRIBUTING.md) · [入门 JSON 示例](../examples/starter-note.json)

包含动态日期与现有内容的预览使用示例数据。每份 JSON 只覆盖一个卡片类型。打开文件页，复制地址到「看板版式包 → 从 GitHub 导入」，也可以用文件页的下载按钮保存 JSON。查看预览后，点「应用版式」才会替换当前卡面。

待办、倒计时、天气、诗词和每日一句继续读取应用里已有的内容。英语短语、成语、开发者笔记、问题卡和名片自带可替换的示例文字。历史一页使用联网版本。要更换这些正文，修改 JSON 中对应的 `text` 再导入。

## 版式版本

同一款看板的不同版本共用一个样式入口。旧链接仍对应经典版，下载新版后可以先预览，再决定是否应用。各客户端使用[版本目录](../catalog.json)。

[今日待办 · v2](android-original-todo-v2.json) · [色块天气 · v2](android-original-weather2-v2.json) · [纪念日清单 · v2](anniversary-list-v2.json) · [桌面月历 · v2](monthly-desk-calendar-v2.json) · [晨间简报 · v2](online-daily-brief-v2.json) · [极简引文 · v2](online-minimal-quote-v2.json) · [诗词日签 · v2](online-verse-almanac-v2.json) · [桌面名片 · v2](profile-card-v2.json) · [清晰天气 · v2](weather-dashboard-v2.json) · [年度点阵 · v2](year-dot-grid-v2.json)

## 联网看板

添加后可从卡片侧栏打开。Android 1.8.13 起，汇率速览、假日倒数、一周地震和剧集档案会在打开、手动刷新和计划推送时拉取 GitHub 最新版。历史一页需要 Android 1.8.11 或更新版本。

| 版式文件 | 联网内容 |
|---|---|
| [汇率速览](live-rates.json) | 美元对人民币、港币、欧元和日元，显示参考汇率日期 |
| [假日倒数](live-holidays.json) | 默认中国内地，完整放假区间、天数、跨年倒数及后续补班日期 |
| [香港假日倒数](live-holidays-hk.json) | 中国香港公众假期和最近一个假期的倒数，可独立添加 |
| [一周地震](live-earthquake.json) | 美国地质调查局近一周最新重要地震，显示震级、时间和深度 |
| [剧集档案](live-television.json) | 每日轮换，包含剧集首播日期、平台、状态、评分及简介 |
| [历史一页](online-history-note.json) | 按当天日期联网查询历史事件，可切换条目 |
| [晨间简报](online-daily-brief.json) | 联网天气、每日一句、待办和年度进度 |
| [通勤气温](online-commute-forecast.json) | 当地气温、小时趋势和未来三天预报 |
| [空气与光照](online-air-sun-dashboard.json) | 空气质量、日出日落、湿度和三天预报 |
| [今天几点天亮](online-day-night.json) | 当地日出和日落 |
| [出门天气](online-weather-field.json) | 小时趋势、三天预报、湿度和日出日落 |
| [天气色卡](online-weather-tiles.json) | 满版色块、空气质量和穿衣参考 |
| [蓝色天气看板](online-weather-blue-weather.json) | 蓝底气温、天气图标和预报 |
| [色块天气·原版](online-weather-blue-weather2.json) | 原有方块排布、无外框满版、等宽分隔线，可调字号与间距；扩展引擎需 Android 1.8.25+ |
| [桌面日程](online-desk-agenda.json) | 当天日期、待办和当地天气 |
| [一句＋天气](online-quote-weather.json) | 每日一句与当前天气 |
| [极简引文](online-minimal-quote.json) | 黑底大字与实际署名 |
| [摘录剪报](online-reading-clipping.json) | 每日一句正文和出处 |
| [歌词海报](online-lyric-poster.json) | 海报版式，可填歌词，也可使用每日一句 |
| [一封短信](online-letter-note.json) | 便笺版式，读取每日一句和署名 |
| [每日诗词·经典白底](online-poem-classic.json) | 保留原白底红色分隔样式，赏析扩展到页脚上方；现有扩展引擎可直接导入 |
| [诗笺](online-poetry-folio.json) | 联网诗词、作者和赏析 |
| [墨色诗帖](online-ink-poem.json) | 联网诗词，采用黄底题签和蓝底正文 |
| [诗词日签](online-verse-almanac.json) | 结合日期展示每日诗词 |

新增自动更新的官方场景时，在本目录发布 `live-名称.json`，并在上表添加一行。文件沿用单模板的 `schemaVersion: 1` 格式。外部接口的结果由发布端写入 JSON，应用在打开场景或执行计划时下载并渲染。已发布场景应保留原文件名和模板类型，这样已添加的卡片和计划可以继续更新。五张 `live-*.json` 卡由 GitHub Actions 每两小时检查数据。

假日倒数沿用原文件地址，已添加此云端看板的 Android 1.8.13 及以上版本，重新打开或手动刷新即可从香港切换为中国内地，不需要安装新 APK。香港假期保留为单独看板。内地数据优先读取 holiday-cn 官方通知整理数据，失败时尝试国内 Timor 接口，最后使用仓库中已核对的日历；补班不计入假期，不推算尚未公布的下一年安排。日历来源、维护规则和验证命令见 [中国内地假期云端配置](../../data/holidays-cn/README.md)。网页版及 Android 1.8.19 的在线场景查询也支持中国内地；旧版应用的内置查询需要升级，云端看板排版无需升级。假期名旁显示放假时长，右侧显示距该假期开始的倒计时。

## 作者联网看板

| 版式文件 | 内容 |
|---|---|
| [联网资料便笺](live-community-note.json) | GitHub 项目名、收藏数及默认备注，云端定时更新；自定义字段编辑使用下方教程的原始配置 |

## 计划与日期

![计划与日期六张卡面预览](previews/planning.png)

| 版式文件 | 应用到 | 内容 |
|---|---|---|
| [习惯清单](habit-checklist.json) | 今日待办 | 读取自己的待办，版式可切换编号 |
| [期限看板](deadline-board.json) | 倒计时 | 项目、考试或交付日的剩余天数 |
| [纪念日清单](anniversary-list.json) | 倒计时 | 生日、假期和纪念日 |
| [桌面月历](monthly-desk-calendar.json) | 月历 | 实时月历和当天待办数 |
| [年度点阵](year-dot-grid.json) | 时间进度 | 全年比例、点阵和今日日期 |

## 日常信息

![日常信息六张卡面预览](previews/daily.png)

| 版式文件 | 应用到 | 内容 |
|---|---|---|
| [一周安排](weekly-overview.json) | 今日待办 | 适合把一周要事录入待办，再按编号查看 |
| [家庭备忘](household-memo.json) | 今日待办 | 把采购、家务和提醒集中在一张卡 |
| [今天与今年](milestone.json) | 时间进度 | 今天日期、全年进度和当天待办 |

## 学习与创作

![学习与创作六张卡面预览](previews/learning.png)

| 版式文件 | 应用到 | 内容 |
|---|---|---|
| [英语短语](english-phrase.json) | 自定义卡片 | 自带短语、释义、例句和搭配的示例 |
| [成语笔记](idiom-notebook.json) | 自定义卡片 | 收录成语读音、释义和例句，可替换词条 |
| [开发者笔记](developer-note.json) | 自定义卡片 | 包含一条可实用的 Git 技巧，命令与解释可编辑 |
| [问题卡](question-card.json) | 自定义卡片 | 在桌边展示一个复盘或学习问题 |
| [桌面名片](profile-card.json) | 自定义卡片 | 姓名、角色和联络方式为可替换示例 |

## 其他可选版式

| 版式文件 | 内容 |
|---|---|
| [专注清单](../focus-list.json) | 大字待办和年度进度 |
| [诗词日历](../verse-almanac.json) | 诗词日签 |

场景设计参考了阅星晖的清单、日期、阅读、学习和名片等用途，版式和示例文字为土豆片六色屏重新设计。 [Xteink 场景广场](https://www.xteink.cn/app/scene-market)

| [联网资料便笺·可编辑字段](../boards/community-note.json) | 作者联网看板 | 小程序 1.1.0+ 支持输入自己的标题和备注；通过 API 更新项目资料 |

## 原版恢复

用于已被整套场景包覆盖的内置卡片：在「设置 → 外观 → 看板版式包」导入下列单独修复包并预览应用，只恢复这两张，其余模板、内容、字体与计划设置保持不动。恢复不是整包重置。

| 版式文件 | 用途 |
|---|---|
| [仅恢复原版诗词与天气](../restore-poem-weather.json) | 每日诗词恢复经典白底红线，天气看板恢复安装版本的原内置版式；赏析最小18，超长明确省略 |

“诗词日签”和“出门天气”原链接继续保留各自黑/黄、蓝/黄配色与布局，只补文字最小字号18和溢出提示；不是用新皮肤替换旧卡片。已导入的本地副本需要重新获取原链接、预览并应用才能更新。

## 安卓原版样式跨端测试

![安卓样式七张示例预览，使用虚构测试内容](previews/android-original.png)

以 Android 1.8.39 内置布局和配色为参照，使用跨端 JSON 重建；字体、列表换行与总结进度显示存在适配差异，详见[测试包说明](../README.md#安卓原版样式--跨端测试)。可导入[七张整包](../android-original.json)，也可只选择以下一张。内容读取本地配置和现有数据源；获取、预览后确认才会应用。

| 版式文件 | 内容 |
|---|---|
| [安卓原版 · 天气看板](android-original-weather.json) | 红色气温、小时趋势和三天预报 |
| [安卓原版 · 色块天气](android-original-weather2.json) | 官方满版色块天气 |
| [安卓原版 · 每日一句](android-original-quote.json) | 红色引号、竖线和实际署名 |
| [安卓原版 · 今日待办](android-original-todo.json) | 黄色标题与自动换行编号列表 |
| [安卓原版 · 每日总结](android-original-summary.json) | 日期、天气、待办、年度百分比和句子 |
| [安卓原版 · 倒计时](android-original-countdown.json) | 读取本地纪念日的可换行列表 |
| [安卓原版 · 每日诗词](android-original-poem.json) | 经典白底、红线、正文和赏析 |
