全平台统一升级至 **`v2.3.0`**！本次重点带来**全平台 10 国界面多语言切换功能**，全部文案结合网易我的世界开发者业务语境精心校对，拒绝生硬机翻，并严格保持资源名称、玩家评论与玩家 ID 原文不变。

本次为独立新版本发布，**所有历史版本（[`v2.2.0`](https://github.com/yueluo865-bit/Luoyue-MCDevManager/releases/tag/v2.2.0)、[`v1.0.5`](https://github.com/yueluo865-bit/Luoyue-MCDevManager/releases/tag/v1.0.5)、[`v1.0.4`](https://github.com/yueluo865-bit/Luoyue-MCDevManager/releases/tag/v1.0.4)）均完整保留**，可随时在 [Releases 历史列表](https://github.com/yueluo865-bit/Luoyue-MCDevManager/releases) 查看与下载。

## 下载对应平台安装包

| 平台 | 推荐安装包 | 大小 | 说明 |
| :--- | :--- | :---: | :--- |
| **macOS（M 系列芯片）** | `Luoyue-MCDevManager-macOS-arm64-v2.3.0.dmg` | 165.98 MB | Apple Silicon 原生包，新增 10 国界面语言、流金弯月图标、多账号切换与内置 7-Zip / FFmpeg |
| **Windows（Intel / AMD 64 位）** | `Luoyue-MCDevManager-Windows-x64-v2.3.0.zip` | 180.35 MB | 免安装绿色版，解压即用，内置全套 10 国语言包 |
| **Windows（ARM64 / Mac 虚拟机）** | `Luoyue-MCDevManager-Windows-arm64-v2.3.0.zip` | 180.49 MB | 原生 ARM64 构建，专为 Apple Silicon Mac 的 Parallels / VMware Windows 11 虚拟机与骁龙本优化 |
| **Android（手机 / 平板）** | `Luoyue-MCDevManager-Android-v2.3.0.apk` | 4.01 MB | `versionCode=15`，同签名直接覆盖升级 `v2.2.0` / `v2.0.x`（保留已下载的 66 MB Chunker 引擎、设置与历史账号）；新增 10 国语言并原生持久化 |
| **Web 本地开源版（全平台）** | `Luoyue-MCDevManager-Web-v2.3.0.zip` | 167.75 MB | 内置便携 Node.js，按需懒加载 9 套语言分包，默认简体中文零额外体积 |

## v2.3.0 更新日志

### 1. 全平台新增：10 国语境化界面语言切换
- **入口位置**：
  - 在 **「设置 → 基本功能」最底部** 新增 **「界面语言」** 卡片，以 2 列网格展示全部 10 种语言（始终保留各语言原生名称，切换不迷路）；支持**点击实时预览、取消自动还原、保存永久生效**。
  - 在**登录界面右上角**同步提供轻量地球图标语言下拉菜单，未登录状态下也能一键切换。
- **完整支持 10 种语言（默认简体中文）**：
  1. **简体中文**（`zh-CN`，默认）
  2. **繁體中文（台灣）**（`zh-TW`，地道台灣介面用語：檔案、資料夾、快取、匯出、重新整理、連線大廳商品、鑽石營收、專案等）
  3. **繁體中文（香港）**（`zh-HK`，地道香港介面用語：檔案、帳戶、登入、電郵、上載、解像度、大廳商品、農曆新年、香港天文台天氣術語等）
  4. **English**（`en`）
  5. **日本語**（`ja`）
  6. **한국어**（`ko`）
  7. **Deutsch**（`de`）
  8. **Español**（`es`）
  9. **Français**（`fr`）
  10. **Русский**（`ru`）
- **拒绝机翻 · 贴合业务语境**：
  - 全部 2,630+ 条界面词条与 350+ 条动态模板均结合《我的世界》中国版开发者后台实际场景定向校对（如「联大商品」译为 Lobby Store / ロビー商品 / 로비 상품 / Lobby-Shop 等，绝不误译；完整区分常规模组、钻石流水、周期现金收益、分成返还、模组激励、催促审核、弱下架等专业术语）。
- **只翻译界面，不破坏原始数据**：
  - 明确通过 `data-no-i18n="true"` 与模板槽位隔离保护所有用户与业务原文内容：**资源名称、玩家评论、玩家 ID、问题反馈、开发者回复、站内邮件标题/正文、账号昵称与自定义工作台名称均原样保留**。
- **按需懒加载 & 全端持久化**：
  - 9 套非默认语言均按独立 JS 分包懒加载，默认简体中文零性能与加载开销。
  - Android 端已将 `luoyue-ui-locale` 同步接入原生 `SharedPreferences` 持久化镜像与首屏预恢复脚本，并改造移动端底部导航与返回键逻辑（改用 `data-nav-id` 与 `data-i18n-aria`），确保在任意语言下重启不重置、导航与硬件返回键 100% 正常工作。

### 2. 测试与稳定性验证
- 新增 `tests/i18n.test.mjs` 全面校验 10 语言注册表、首屏恢复脚本、9 套词典完整性、`zh-TW` / `zh-HK` 地区词汇差异、模板槽位隔离、React 19 文本节点无损分布、用户内容保护与 Android 持久化逻辑。
- **全部 99 项单元测试 100% 通过**，并通过桌面端与手机竖屏多语言实时切换与刷新持久化实测。

## 安装提示

- **macOS**：拖入「应用程序」后，如系统提示“已损坏 / 无法验证开发者”，终端运行一次：
  ```bash
  xattr -cr "/Applications/Luoyue MCDevManager.app"
  ```
- **Windows**：请先解压到本地磁盘路径（如 `D:\Luoyue-MCDevManager`）后再启动。
- **Android**：同签名直接覆盖安装 `Luoyue-MCDevManager-Android-v2.3.0.apk` 即可保留已下载的 66 MB Chunker 引擎、已保存的偏好设置与历史登录账号。

## SHA-256 校验值

```text
72364d4736ccc33c0494c4c43953d65b5cdbb96a4f575cbcad1b5f5903d341ae  Luoyue-MCDevManager-macOS-arm64-v2.3.0.dmg
fa9b64f30146407d4768abc677db059a78fae6fef35a80502819f88acf6eff4f  Luoyue-MCDevManager-Windows-x64-v2.3.0.zip
c5d37c29ec38da4a6389cd27b3fbf9eaf254b8e9bd88cbfa7702532ef4e938f4  Luoyue-MCDevManager-Windows-arm64-v2.3.0.zip
173c3841afd4af07220f214272aedc83565f39e239cc7b3979e371d545c0addb  Luoyue-MCDevManager-Android-v2.3.0.apk
a3634f83e2e1000383fa6c509daff585c98800ebc88701de2b441735eb00516c  Luoyue-MCDevManager-Web-v2.3.0.zip
```
