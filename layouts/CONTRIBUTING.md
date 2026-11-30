# 自己制作看板，并投稿到官方库

不需要开发 Android 应用，也不需要提供 GitHub 令牌。使用现有组件制作的版式只是一份 JSON，支持 Android、Windows、macOS 和纯网页版导入。新增客户端尚不支持的组件、数据字段或网络能力，才需要修改代码并升级客户端。

## 先做一个自己的看板

1. 下载 [入门示例：晨间便笺](examples/starter-note.json)，保存为 `my-note.json`。可先看 [示例预览](examples/starter-note.png)。这是独立的 `custom` 看板，读取当前日期、联网句子和实际署名。纯网页版导入后应用到「自定义」；Android 可从侧栏的「云端看板 → 导入」添加为独立卡片，或从设置导入为对应卡片的版式覆盖。
2. 用文本编辑器修改 JSON。先改 `name` 和固定的 `text`，再调整 `x/y/width/height/textSize`。不要更改 `schemaVersion: 1`，不要增加未知字段。完整规则见 [版式包字段参考](README.md#格式)。
3. 画布固定 528×792，坐标从左上角开始；元素按数组顺序绘制，后面的覆盖前面的。使用黑、白、红、黄、蓝、绿：`black/white/red/yellow/blue/green`。文本用 `wrap: true` 换行、`shrink: true` 在区域内缩小；让文字有足够的宽度和高度。
4. `{{quote}}`、`{{quoteBy}}`、`{{date}}` 等占位符由客户端填充。`sources: ["quote"]` 声明需要句子；天气和诗词对应 `weather`、`poem`。不要凭空写 `apiUrl` 或 JavaScript，普通 schemaVersion 1 的 JSON 不执行脚本；新增接口与自定义输入请用下文 boardVersion 1 配置。兼容各端时只用参考文档里共同支持的字段。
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


## 作者扩展：联网资料与自定义输入

新增两种分发链接，保持原有客户端兼容：

| 文件 | 用途 | 客户端 |
|---|---|---|
| `layouts/boards/community-note.json` | 作者源文件，包含字段表单和公开 API 映射 | 微信小程序 1.1.0+ 在侧栏「云端看板」导入，点「自定义字段」修改 |
| `layouts/scenes/live-community-note.json` | 云端已取值的标准版式 | Android、Windows、macOS、网页及小程序均可按已有导入功能读取 |

其他端直接导入作者源文件目前不能生成任意字段表单，应使用生成链接。需要用户在所有端编辑的文字，可在模板中使用既有 `{{customTitle}}`、`{{customText}}`；它们从各端自定义卡片内容读取。

复制 [联网资料便笺源文件](boards/community-note.json)，按下面结构修改：

```json
{
  "boardVersion": 1,
  "name": "我的联网便笺",
  "fields": {
    "heading": {"label": "标题", "type": "text", "default": "我的项目"},
    "stars": {"label": "收藏数", "type": "number", "default": 0}
  },
  "feeds": [{
    "name": "项目公开资料",
    "url": "https://api.github.com/repos/shidaifufen/todoocard-eink",
    "ttlMinutes": 30,
    "bindings": {"stars": "stargazers_count"}
  }],
  "template": {"nodes": [
    {"type":"rect","x":0,"y":0,"width":528,"height":792,"fill":"white"},
    {"type":"text","x":28,"y":40,"width":472,"height":180,"text":"{{heading}} · {{stars}}","textSize":40,"color":"black","wrap":true,"shrink":true}
  ]}
}
```

字段名以英文字母开头，可带数字和下划线，最长40字符。支持 text、number，最多30个；输入单项最多4000字符。接口绑定覆盖同名手填值，因此给用户留的备注字段不应放在 bindings 中。模板仍用已有六色元素、528×792画布、最多96个元素。`showIf` 可使用声明的字段名，空值时隐藏对应元素。字段内容作为纯文字，不执行 HTML、JavaScript，也不能改变传输参数。

接口最多3个，限定无需凭据的公开 HTTPS GET JSON。bindings 值为点分路径，例如 `data.items.0.title`，不支持表达式。禁止 IP 地址、内网目标、带用户名密码的地址、自定义请求头及重定向。不要将密钥放在地址参数里；需要密钥的服务应由维护者另建受控云端适配，不能投稿到公开配置。云函数限定单接口4.5秒、响应512KB。`ttlMinutes` 为0～1440，默认5分钟，只控制小程序云函数实例内缓存；实例重启后会重新取值。手动刷新也遵守作者声明的缓存周期；需即时更新可用0。定时推送在发送前重新解析，过期缓存会联网更新。

小程序通过已绑定云函数获取资料，不受这些外部 API 的小程序域名登记限制。获取失败保留已有卡面并显示错误；计划候选卡片失败会写发送历史，多选计划会尝试其他类别。首次导入失败时保留字段默认值并提示数据源错误。断网仍可看最近保存的卡面，但不能承诺数据实时。

### 投稿与维护者发布

1. 作者提交 `layouts/boards/英文文件名.json`，附接口说明、刷新频率、许可和预览，并在目录登记作者源文件链接。
2. 安装 Node.js 20+ 和 Python/Pillow，运行 `python tools/validate-layouts.py layouts/boards/英文文件名.json`。校验不访问外部 API。
3. 维护者审接口来源及长短文本效果，合并后 Actions 的 **Refresh online dashboards** 会生成 `layouts/scenes/live-英文文件名.json`，每两小时更新一次；也可在 Actions 手动运行。
4. 为生成文件在 `layouts/scenes/README.md` 增加跨端导入条目。旧客户端读生成文件，无需重打包；小程序作者字段表单使用源文件链接。
5. 定时发布源失败会保留上一次生成文件并让 Actions 报错，不用空白卡覆盖。可在本地运行 `node tools/refresh-community-boards.mjs` 检查真实取值。

无需给投稿人仓库写权限；你审核并合并 PR 即可。客户端新引擎能力和需要凭据的 API 仍需单独审查代码。

## 版式扩展兼容检查

投稿前查看 [统一能力清单](CAPABILITIES.md)，在 `requires` 中声明新能力；文字、图表、画布和排版参数联动可组合使用。配置通过检查并提供预览后即可更新同一路径的云端文件。旧引擎不支持的新能力需要先升级引擎，不能忽略未知字段。
