# 土豆片 · 安卓版（原生 Kotlin）

TodooCard / T3 六色墨水屏的**原生安卓客户端**：Compose UI、原生 BLE、前台服务 + WorkManager 后台推送、系统照片选择器读相册。

## 1.8.42 版

打开「卡片 → 云端看板 → 官方场景」，按类型筛选。每个样式分支直接显示版本卡片和墨水屏缩略图，卡片标出本地在用版本。点击版本卡片可查看完整 528×792 预览和多卡包内容，确认后才应用，计划沿用原看板 ID。打开「我的看板 → 版式更新 / 历史」可恢复个人修改。应用内提供官方目录和静态版式副本，实时资讯需联网。

## 兼容性

| 项 | 说明 |
|---|---|
| minSdk | 26（Android 8.0） |
| targetSdk | 35（Android 15）；Android 16/17 可直接运行（向前兼容） |
| 鸿蒙 | **HarmonyOS 4 及更早**（兼容 AOSP 分支）可安装 APK；**HarmonyOS NEXT 不再支持 APK**，需单独做 ArkTS 应用 |
| 屏幕 | 任意尺寸，UI 自适应 |

> 关于“Android 17”：目前 Google 最新公开版本是 Android 16（API 36）。本工程用 `compileSdk 35 / targetSdk 35`，在 Android 16/17 上按系统的向前兼容策略运行；等 API 37 SDK 发布后只需改一行。

## 构建

没有本地 Android SDK 也能出包——用 GitHub Actions：

1. 打开仓库的 Actions，选择 build-android 运行签名构建。
2. 检查测试、固定签名、模拟器启动和覆盖升级结果。签名 APK 位于 todocard-release-apk，发行操作见 [签名说明](SIGNING.md)。

本地构建（需 JDK 17 + Android SDK 35）：

```bash
gradle assembleDebug
# 产物：app/build/outputs/apk/debug/app-debug.apk
```

## 已实现

- **六色打包**：`Payload.kt` 是桌面版 `payload.py` 的 Kotlin 移植
  - cover 裁切 528×792、Floyd–Steinberg 抖动、4bit/像素
  - 面板标定（旋转 180° + 水平翻转）、控制器视角（顺时针 + 镜像）
  - 老固件兼容包（每 64 字节加 `74 43 40` 头）
- **BLE 协议**：`BleClient.kt` 实现服务/特征发现、通知订阅、命令 01/03、数据块 `[idx LE32]+chunk`、回执 `05 00 <idx>` / `05 08`
- **相册**：系统照片选择器（Photo Picker），Android 13+ 无需存储权限
- **后台**：`PushService`（前台服务 + 常驻通知）+ `PushWorker`（WorkManager 周期任务）
