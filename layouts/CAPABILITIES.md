# 云端版式能力与兼容规则

版式继续使用 `schemaVersion: 1`。扩展引擎（Android 1.8.25 起，以及本次更新的 Python / Canvas 源码）支持以下可组合能力。**已有字段的默认行为保持不变**；未使用扩展字段的旧卡片不会被自动改排版。

| 能力名称 | 用途 |
|---|---|
| `text-v2` | 文字基线、垂直对齐、明确的溢出策略、字号上下限、绝对行距、无衬线或等宽字体 |
| `chart-v2` | 三天温度条的文字大小、起始基线、行距、条高、标签宽度比例 |
| `layout-adjustments` | 位置、尺寸、文字及图表数值随用户字号、行距、元素间距变化 |
| `viewport` | 将逻辑画布的指定区域铺满屏幕，适用于去除外边距；不改变元素之间的相对位置 |

作者在包顶层声明所需能力：

```json
{
  "schemaVersion": 1,
  "name": "可调整的天气",
  "requires": ["text-v2", "layout-adjustments"],
  "templates": {
    "custom": {
      "nodes": [{
        "type": "text", "x": 24, "y": 40, "width": 480, "height": 160,
        "text": "{{weatherCity}}\n{{weatherTemp}}°  {{weatherText}}",
        "textSize": 32, "minTextSize": 18, "maxTextSize": 60,
        "baseline": 48, "lineGap": 52, "overflow": "shrink",
        "adjustments": {"y": {"elementSpacing": 30}}
      }]
    }
  }
}
```

解析器会补齐实际用到的能力声明；导入、拆分、合并、导出、历史恢复后再次解析仍可识别。未知能力或字段会明确拒绝，并保留当前可用版式，不能静默忽略后显示成错误排版。旧引擎遇到扩展包需要先升级引擎。

## 通用文字规则

- `baseline`：第一行相对于元素顶部的基线，单位为逻辑像素，不随字号自动改变；可通过 `adjustments` 配置变化。未指定时按字体度量计算。
- `verticalAlign`：`top/center/bottom`。只在没有显式 `baseline` 时决定文字整体的垂直位置。
- `overflow`：`clip` 保持字号并裁剪；`shrink` 缩到可容纳的大小，最多缩至下限；`ellipsis` 保持字号，对放不下的内容加省略号。下限仍放不下时 `shrink` 也省略。多行启用 `wrap`。
- `minTextSize/maxTextSize`：实际字号的上下限（10～240），在用户字号缩放之后应用。原始 `textSize` 仍为 10～160。
- `lineGap`：基线间的逻辑像素距离，随用户行距系数变化；不指定时沿用 `lineHeight` 与字体度量。
- `fontFamily`：`sans/mono`。不同系统字体的字形有差别，中文内容优先使用 `sans`。布局坐标语义一致不代表各平台字体像素完全相同。

只要使用任意新文字字段，即启用上述文字规则。原有节点没有这些字段时保留旧规则。

## 图表与画布

`forecastBars` 可设置 `textSize/minTextSize/maxTextSize/firstBaseline/rowGap/barHeight/labelFraction`。起始基线相对于图表元素顶部；行距过大时按元素高度收紧，避免第三行消失。`labelFraction` 为 0.1～0.8，`barHeight` 为 1～80。未设置这些字段的旧图表保留原有路径。

模板可设置 `"viewport":{"x":32,"y":32,"width":464,"height":728}`，将这个逻辑区域映射到 528×792。它会整体缩放文字、图标与线宽；需要 2 个输出像素的分隔线时，应按映射比例换算逻辑尺寸。示例见 [色块天气](weather-blocks.json)。不写 `viewport` 时画布行为不变。

## 排版参数联动

节点可以为数值字段添加 `adjustments`，计算方式固定为：

`结果 = 原值 + fontScale系数 × (用户字号−1) + lineSpacing系数 × (用户行距−1) + elementSpacing系数 × (用户元素间距−1)`

每条规则还可提供 `min/max` 限制结果。没有写出的系数视为 0。用户设置有效范围分别为 0.8～1.5、0.8～1.6、0.7～1.4。系数必须为有限数值（−792～792），不接受表达式或脚本。

支持目标：`x/y/width/height/textSize/minTextSize/maxTextSize/baseline/lineGap/firstBaseline/rowGap/barHeight/labelFraction`。除几何默认值以外，目标字段必须已有原值，并且适用于该类型。校验器会检查全部参数边界组合，拒绝可能越出画布的配置。

## 发布、同步和回退

1. 作者修改 JSON，使用本仓库校验工具检查，检查空内容、长内容、大字号及间距极值；提交 PR 时附预览和所需能力。
2. 维护者更新原链接对应的 JSON；只修改需要更新的模板。内置卡片和单独添加的云端卡片都可使用同一渲染器。
3. Android「设置 → 外观 → 看板版式包」检查 GitHub 更新，预览后应用；内容、资料源选择、照片、计划和设备配置保持独立。此入口可恢复历史版本并在应用前预览。未确认不覆盖当前版式。
4. 手动发送和定时发送读取已应用的同一份模板。断网继续使用已保存版式；联网信息刷新由原内容模块负责。

支持能力以内的重排、字号、颜色、线条、图表参数和组合可持续通过云端更新，不需再打包。新增现有引擎无法表达的组件、字体资源或硬件能力仍需要升级引擎；提交者应先查 [能力清单](capabilities.json)，不要任意新增字段并假定旧客户端会支持。

现有 `boardVersion: 1` 支持外部 JSON 资料源与自定义字段，与版式能力分层：资料获取先生成普通版式包，再由同一渲染器校验并显示。不要把接口请求、令牌或执行代码放进绘制节点。详见 [投稿教程](CONTRIBUTING.md)。
