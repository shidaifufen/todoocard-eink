# 跨端看板目录与版本选择

[官方目录](../layouts/catalog.json) 收录 12 类、48 个样式分支和 58 个版本。10 个分支提供新版与经典版。52 份静态版式随客户端提供，另外 6 个实时看板需要联网。天气、诗词等动态内容由各客户端另行获取。

## 选择与回退

- 小程序在卡片侧栏打开「云端看板」，搜索或选择类型、样式和版本，预览后确认。自建 GitHub 文件支持按所选模板单独添加。手动刷新失败时保留原卡面。
- Android 在「云端看板 → 官方场景」选择类别和版本。Android 和小程序切换同一分支下同一模板的版本时复用看板 ID，保留排序与计划引用。
- 桌面与网页在「看板版式包」选择类型、样式分支和版本。检查预览后应用，可撤销或重新选择经典版。桌面还可添加独立模板。
- iOS 在「官方看板目录」选择版本，预览后点「使用此版本」。iOS 使用自身支持的版式元素绘制本地副本，复杂图表与数据绑定的显示范围取决于 iOS 渲染器。

## 本次新增

出门天气、安卓原版色块天气、待办、纪念日清单、月历、晨间简报、极简引文、诗词日签、名片和年度点阵各有 v2。清晰天气为小时趋势、三天预报和日出日落预留独立区域。色块天气采用单条 2 像素分隔线。

## 维护目录

1. 在 [场景清单](../layouts/scenes/README.md) 中登记基础版。新版文件名为同一分支名称加 `-v2.json` 等后缀。出门天气的分支名为 `weather-dashboard`。保持分支 ID 和已有文件路径稳定。
2. 在仓库根目录运行 `node tools/build-layout-catalog.mjs`，随后运行 `node tools/build-layout-catalog.mjs --check`。将 `web/online/catalog.json` 与 `web/online/layout-snapshots.json` 同步到网页仓库的 `online/`。
3. 运行 `python tools/validate-layouts.py layouts/catalog.json layouts/scenes/*.json` 和 `node --test miniprogram/tests/*.test.mjs`。实时版的内容由定时任务更新。目录中 main 下的文件可随仓库更新，需要锁定文件内容时可使用提交链接。
4. 桌面按平台标签构建。Android 按[固定签名规则](../android/SIGNING.md)打包。iOS 在 CI 编译模拟器；微信开发工具上传和公众平台审核是独立流程。
