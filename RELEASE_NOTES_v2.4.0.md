全平台升级至 **`v2.4.0`**！本次新增对接网易《我的世界》开发者平台最新推出的**提审次数限制（提审配额）**读取与提示功能，并同步适配全部 10 种界面语言。

本次为独立新版本发布，**所有历史版本（[`v2.3.0`](https://github.com/ruanluoyue/Luoyue-MCDevManager/releases/tag/v2.3.0)、[`v2.2.0`](https://github.com/ruanluoyue/Luoyue-MCDevManager/releases/tag/v2.2.0)、[`v1.0.5`](https://github.com/ruanluoyue/Luoyue-MCDevManager/releases/tag/v1.0.5)、[`v1.0.4`](https://github.com/ruanluoyue/Luoyue-MCDevManager/releases/tag/v1.0.4)）均完整保留**，可随时在 [Releases 历史列表](https://github.com/ruanluoyue/Luoyue-MCDevManager/releases) 查看与下载。

## 下载对应平台安装包

| 平台 | 推荐安装包 | 大小 | 说明 |
| :--- | :--- | :---: | :--- |
| **macOS（M 系列芯片）** | `Luoyue-MCDevManager-macOS-arm64-v2.4.0.dmg` | 165.61 MB | Apple Silicon 原生包，新增提审次数限制展示与超限预警、10 国多语言、多账号快速切换与内置 7-Zip / FFmpeg |
| **Windows（Intel / AMD 64 位）** | `Luoyue-MCDevManager-Windows-x64-v2.4.0.zip` | 180.36 MB | 免安装绿色版，解压即用，完整支持提审次数配额与 10 国语言 |
| **Windows（ARM64 / Mac 虚拟机）** | `Luoyue-MCDevManager-Windows-arm64-v2.4.0.zip` | 180.50 MB | 原生 ARM64 构建，专为 Apple Silicon Mac 的 Parallels / VMware Windows 11 虚拟机与骁龙本优化 |
| **Android（手机 / 平板）** | `Luoyue-MCDevManager-Android-v2.4.0.apk` | 4.01 MB | `versionCode=16`，同签名直接覆盖升级旧版本（保留已下载的 66 MB Chunker 引擎、偏好设置与历史账号）；同步支持提审次数限制 |
| **Web 本地开源版（全平台）** | `Luoyue-MCDevManager-Web-v2.4.0.zip` | 167.77 MB | 内置便携 Node.js，解压后双击脚本即可在 `http://localhost:3000` 启动 |

## v2.4.0 更新日志

### 1. 新增：网易开发者平台「提审次数限制」读取与预警
- **官方接口直连**：对接网易官方 `items/submission-quota?category=pe` 接口，随 PE 资源列表并行拉取（不增加额外等待时间，容错不影响原列表），并支持单独点击「刷新配额」实时刷新。
- **分池状态条展示**：在 **「发布管理 → 资源发布」** 顶部新增提审次数限制状态条，按官方配额池清晰区分 **非皮肤类** 与 **皮肤类**：
  - 展示 `已用 X / 上限 Y`、`剩余 N 次` 与进度条（无限制池显示 `不限制`）；
  - 使用量达到 80% 时自动切换琥珀色提醒，达到上限时标红提示 `已达上限`。
- **提审前精准预警 & 超限自动刷新**：
  - 在 **「提交审核」** 弹窗与编辑器 **「保存并提审」** 确认弹窗内，自动根据当前作品大类匹配对应配额池并提示剩余次数或超限告警；
  - 若官方 `apply_review` 接口因超限拒绝提交，立即透传官方原因并自动刷新配额计数。
- **多语言与全端同步**：全部新增文案与提示均已同步适配 10 种界面语言，Web / macOS / Windows x64 / Windows ARM64 / Android 全端生效。

### 2. 测试与稳定性
- 新增 `tests/submission-quota.test.mjs`，全面校验官方配额解析、大类池映射与超限报错透传；**全部 102 项单元测试 100% 通过**。

## 安装提示

- **macOS**：拖入「应用程序」后，如系统提示“已损坏 / 无法验证开发者”，终端运行一次：
  ```bash
  xattr -cr "/Applications/Luoyue MCDevManager.app"
  ```
- **Windows**：请先解压到本地磁盘路径（如 `D:\Luoyue-MCDevManager`）后再启动。
- **Android**：同签名直接覆盖安装 `Luoyue-MCDevManager-Android-v2.4.0.apk` 即可保留已下载的 66 MB Chunker 引擎、偏好设置与历史登录账号。

## SHA-256 校验值

```text
ae7c1bf9384f8e7263d3df59667659ec31f37e6bfdd56e978c2c43ad96870c93  Luoyue-MCDevManager-macOS-arm64-v2.4.0.dmg
828237c6b40d9db0789ae93b0e8edab8282b655df6b480d96650342e542d4194  Luoyue-MCDevManager-Windows-x64-v2.4.0.zip
010a1019cde0807d119e20c3c2c2c2cafc1bd7359b8c67529d44b818facb2a2b  Luoyue-MCDevManager-Windows-arm64-v2.4.0.zip
aec38362efcb4a35a6b6bddac5c4429aaa424fde234a90c61503bdf84234b473  Luoyue-MCDevManager-Android-v2.4.0.apk
a0d1ab3677951bcd3f5a013b132b640f2b9605b2142107130dd0df49ce135e60  Luoyue-MCDevManager-Web-v2.4.0.zip
```
