# 中国内地假期云端配置

`layouts/scenes/live-holidays.json` 是默认中国内地假日倒数，香港版独立为 `live-holidays-hk.json`。保持原文件名与 `custom` 模板类型，已有云端看板和计划就可继续刷新，无需重新打包客户端。

## 数据与来源

优先通过 [NateScarlet/holiday-cn](https://github.com/NateScarlet/holiday-cn) 的年度 JSON 获取根据国务院办公厅通知整理的放假、补班日期；请求失败时尝试国内 [Timor 假期接口](https://timor.tech/api/holiday/year/2027)，再失败则读取本目录已核对的年度文件。保留原 `papers` 字段，可追溯官方通知：

- [2026 年放假调休通知](https://www.gov.cn/zhengce/content/202511/content_7047090.htm)
- [2027 年放假调休通知](https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm)

每个年度文件使用 `{year, papers, days: [{date, name, isOffDay}]}` 格式。日期必须属于该年且采用 YYYY-MM-DD；`isOffDay: true` 表示放假，`false` 表示补班。同名连续放假日期合并为完整假期，补班单独展示。普通周末不额外计入法定节假日。倒数按中国标准时间自然日计算，假期期间显示「正在放假」，跨年继续读取下一年度。不使用接口里的相对 `rest` 数字，不推算未公布日期；无后续已公布假期时明确显示「安排待公布」。

## 云端更新

GitHub Actions 每两小时检查一次，打开云端看板、手动刷新或执行计划时，客户端下载最新卡面。数据更新延迟取决于 Actions 调度及网络，倒数显示发布时的数据日期。

发布新年度配置时，核对官方通知，将年度 JSON 加入本目录即可；提交会触发刷新工作流。修改布局请编辑 `tools/refresh-online-dashboards.mjs` 的中国假日卡面生成函数，数据规范和日期逻辑在 `tools/china-holidays.mjs`。不要仅手改生成的 `live-holidays.json`，否则定时任务会覆盖。

本地验证：

```sh
node --test tools/test-china-holidays.mjs
node tools/refresh-online-dashboards.mjs --only=holidays,holidays-hk
```

网页版与 Android 1.8.19 起的在线场景也默认支持中国内地，数据计算复用 web/online/china-holidays.js。空查询、中国、中国大陆、CN 均可使用；香港保留独立查询。内地卡面假期名旁显示放假天数，右侧显示距开始日期的天数。云端看板仍在「切换卡片 → 云端看板 → 联网看板 → 假日倒数」。
