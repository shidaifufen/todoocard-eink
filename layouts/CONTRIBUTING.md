# 自己制作看板，并投稿到官方库

不需要开发 Android 应用，也不需要提供 GitHub 令牌。使用现有组件制作的版式只是一份 JSON，支持 Android、Windows、macOS 和纯网页版导入。新增客户端尚不支持的组件、数据字段或网络能力，才需要修改代码并升级客户端。

## 先做一个自己的看板

1. 下载 [入门示例：晨间便笺](examples/starter-note.json)，保存为 `my-note.json`。可先看 [示例预览](examples/starter-note.png)。这是独立的 `custom` 看板，读取当前日期、联网句子和实际署名。纯网页版导入后应用到「自定义」；Android 可从侧栏的「云端看板 → 导入」添加为独立卡片，或从设置导入为对应卡片的版式覆盖。
2. 用文本编辑器修改 JSON。先改 `name` 和固定的 `text`，再调整 `x/y/width/height/textSize`。不要更改 `schemaVersion: 1`，不要增加未知字段。完整规则见 [版式包字段参考](README.md#格式)。
3. 画布固定 528×792，坐标从左上角开始；元素按数组顺序绘制，后面的覆盖前面的。使用黑、白、红、黄、蓝、绿：`black/white/red/yellow/blue/green`。文本用 `wrap: true` 换行、`shrink: true` 在区域内缩小；让文字有足够的宽度和高度。
4. `{{quote}}`、`{{quoteBy}}`、`{{date}}` 等占位符由客户端填充。`sources: ["quote"]` 声明需要句子；天气和诗词对应 `weather`、`poem`。不要凭空写 `apiUrl` 或 JavaScript，JSON 不执行脚本、不支持任意网络接口。兼容各端时只用参考文档里共同支持的字段。
5. 导入本地 JSON，预览后再应用。至少用短句、长句、空内容，以及 100% 和较大字号检查重叠、截断和对比度。若替换内置天气等卡片，在 `templates` 使用对应的类型；一个包可有多个类型。自用文件可保留在自己的公开 GitHub 仓库，别人复制文件页链接即可导入。

可用类型：`summary/quote/todo/progress/calendar/weather/weather2/countdown/poem/custom`。单个 JSON 不超过 256 KB。请勿把接口密钥、照片、电话号码、设备地址或真实个人信息放进投稿文件。

## 本地检查和预览

有 Python 的作者可在项目根目录运行：

```sh
python -m pip install Pillow
python tools/validate-layouts.py layouts/examples/starter-note.json
```

脚本只校验版式结构、字段和边界，不调用内容接口。视觉检查请使用应用或网页里的真实预览；校验通过不代表不会压字。作者也可从应用导出已有版式，再按相同方法修改。

## 投稿到官方库

1. 在 [todoocard-eink 仓库](https://github.com/shidaifufen/todoocard-eink) 点击 **Fork**，创建自己的副本。
2. 在自己的仓库里添加 `layouts/scenes/你的英文文件名.json`。建议一个文件一个场景，文件名使用小写字母、数字和短横线，名称、颜色和示例内容自拟。
3. 在 `layouts/scenes/README.md` 的合适分类表格中加入一行。沿用原表格格式，例如：
   `| [我的便笺](my-note.json) | 自定义卡片 | 日期、联网句子和实际署名 |`
   两列表格则使用两列；不要把名称误写成目录或仓库首页链接。
4. 在 PR 描述里写明作者署名、用途、数据来源、所用素材权利或许可，以及兼容端。附至少一张预览图；图片放 PR 描述即可，不必提交大尺寸照片。
5. 点击 **Contribute → Open pull request**，向官方库的 `main` 提交。投稿模板会提示需要的信息，PR 自动运行 JSON 检查。你仍可向自己的分支继续提交修正，PR 会自动更新。
6. 等维护者审核、合并。合并前只是投稿，不会自动上架。无需账号授权给维护者，更不需要把个人令牌写进仓库或聊天。

不会 Fork 的作者也可先用 [Issue 投稿表单](https://github.com/shidaifufen/todoocard-eink/issues/new?template=board-submission.yml) 提交公开 JSON 链接和预览，由维护者确认后整理成 PR。

## 维护者（你）需要做什么

1. 打开 PR，查看新增 JSON、目录条目、预览图、署名和素材许可。确认没有密钥、个人信息或大体积附件。
2. 等 **Validate layout packs** 检查通过。用当前 Android 和网页导入该 PR 文件，查看短长内容、大字号、颜色和留白；联网场景确认真实数据缺失时也可读。外部接口要确认稳定性、限流与许可。
3. 确认后合并 PR。常规看板位于 `layouts/scenes/` 并在目录表格中登记，Android 用户刷新「云端看板 → 官方场景」后能找到；引擎已支持的版式不需要打包 APK。
4. 纯网页版的「示例版式」目前是精选清单，合并目录不会自动将全部投稿塞进下拉框。作者文件可立即通过 GitHub 链接导入；需要放进精选时，再把路径加入 `todoocard-web/js/layout-ui.js` 的 `presets`，以及工坊仓库 `web/layout-ui.js`。同步发布网页即可。
5. 保持已发布文件名和模板类型稳定。后续修订继续提交同一路径，并在 PR 说明变化；删除或改名会让已有导入链接失效。静态投稿更新后，用户重新获取、预览、确认。官方 `live-*.json` 看板在 Android 1.8.13+ 会自动获取最新版，因此只有接入了发布任务并经过审核的联网场景才使用这个命名前缀。
6. 不合适的投稿可在 PR 留出具体修改意见；不要为了上架新增未支持的 JSON 字段。涉及新引擎能力时单独审代码并安排客户端升级。

不需要给投稿人仓库写权限、Secrets 或管理员权限。合并到 `main` 由你控制；GitHub Rulesets、分支保护和“必须通过检查”可在仓库 Settings 里按需要启用，此次没有替你修改这些仓库管理权限。

## 联网看板与更新

普通版式只绑定已有数据源。希望新增一个 API（例如独立的假期、汇率或其他榜单），在投稿中提供接口文档、匿名示例、刷新频率和许可说明，由维护者接入云端发布流程。云端把已取得的内容写成客户端现有组件支持的 JSON，客户端不需要携带接口密钥。参考 [中国内地假期云端配置](../data/holidays-cn/README.md) 和 `tools/refresh-online-dashboards.mjs`。

不要在 PR 中放真实 API 密钥。需要定时更新的私有凭据由维护者自行添加到 GitHub Actions Secrets；来自 Fork 的 PR 检查不读取任何发布或签名 Secrets。
