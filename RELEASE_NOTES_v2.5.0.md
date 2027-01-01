全平台升级至 **`v2.5.0`**！本次新增**常规组件订单「退款中 / 已退款」状态读取与展示**，并在发布管理中支持 PE 作品一键复制（含联大商品与随机存档 UUID）及标签保存修复。

本次为独立新版本发布，**所有历史版本（[`v2.4.0`](https://github.com/ruanluoyue/Luoyue-MCDevManager/releases/tag/v2.4.0)、[`v2.3.0`](https://github.com/ruanluoyue/Luoyue-MCDevManager/releases/tag/v2.3.0)、[`v2.2.0`](https://github.com/ruanluoyue/Luoyue-MCDevManager/releases/tag/v2.2.0)、[`v1.0.5`](https://github.com/ruanluoyue/Luoyue-MCDevManager/releases/tag/v1.0.5)、[`v1.0.4`](https://github.com/ruanluoyue/Luoyue-MCDevManager/releases/tag/v1.0.4)）均完整保留**，可随时在 [Releases 历史列表](https://github.com/ruanluoyue/Luoyue-MCDevManager/releases) 查看与下载。

## 下载对应平台安装包

| 平台 | 推荐安装包 | 大小 | 说明 |
| :--- | :--- | :---: | :--- |
| **macOS（M 系列芯片）** | `Luoyue-MCDevManager-macOS-arm64-v2.5.0.dmg` | 164.71 MB | Apple Silicon 原生包，新增常规组件退款状态标记、作品一键复制、提审次数限制预警、10 国多语言与多账号快速切换 |
| **Windows（Intel / AMD 64 位）** | `Luoyue-MCDevManager-Windows-x64-v2.5.0.zip` | 180.39 MB | 免安装绿色版，解压即用，完整支持常规组件退款状态标记、提审配额与 10 国语言 |
| **Windows（ARM64 / Mac 虚拟机）** | `Luoyue-MCDevManager-Windows-arm64-v2.5.0.zip` | 180.52 MB | 原生 ARM64 构建，专为 Apple Silicon Mac 的 Parallels / VMware Windows 11 虚拟机与骁龙本优化 |
| **Android（手机 / 平板）** | `Luoyue-MCDevManager-Android-v2.5.0.apk` | 4.02 MB | `versionCode=17`，同签名直接覆盖升级旧版本（保留已下载的 66 MB Chunker 引擎、偏好设置与历史账号）；同步支持常规组件退款状态标记 |
| **Web 本地开源版（全平台）** | `Luoyue-MCDevManager-Web-v2.5.0.zip` | 167.82 MB | 内置便携 Node.js，解压后双击脚本即可在 `http://localhost:3000` 启动 |

## v2.5.0 更新日志

### 1. 新增：常规组件订单「退款中 / 已退款」状态显示
- **官方退款字段直读**：解析网易官方 `items/categories/{pe|comp}/{iid}/incomes/` 订单列表中的 `refund_status`（兼容官方状态码 `309` / `310` 及中文状态文本 `退款中` / `已退款`），零额外接口开销。
- **克制聚焦展示**：仅在**常规组件**存在退款订单时显示轻量状态徽章——
  - 实时收益左侧作品行仅当存在退款单时显示 `退款中 N`（琥珀色）或 `已退款 N`（红色）；
  - 右侧订单明细仅在对应退款单标题旁标出 `退款中` / `已退款`；
  - 正常成交订单与联大商品保持原样，不增加任何冗余信息。
- **防误清空与报表同步**：优化订单汇总校验，避免官方 `day_detail` 扣减已退款钻石后误清空常规组件订单明细；单日全部退款的常规组件亦能正常保留退款订单明细而不虚增总收益。实时收益 PDF 与离线 HTML 导出报表同步标出常规组件退款状态。
- **全端与多语言适配**：同步补齐 10 种界面语言的「退款中 / 已退款」语境化翻译，浅色 / 深色主题与 Web / macOS / Windows / Android 全端生效。

### 2. 发布管理增强与修复
- 新增 **PE 作品一键复制**能力（自动转存原作品资源包、展示图、宣传视频并创建草稿，支持按需随机化存档工程 UUID 与同步复制联大商品分类及商品）。
- 修复 PE 作品编辑保存时官方标签（`tags`）字段未同步提交的问题。

### 3. 测试与稳定性
- 补充常规组件退款状态解析、联大隔离、全退款保留与 `day_detail` 差额兼容等单元测试；**全部 106 项单元测试 100% 通过**。

## 安装提示

- **macOS**：拖入「应用程序」后，如系统提示“已损坏 / 无法验证开发者”，终端运行一次：
  ```bash
  xattr -cr "/Applications/Luoyue MCDevManager.app"
  ```
- **Windows**：请先解压到本地磁盘路径（如 `D:\Luoyue-MCDevManager`）后再启动。
- **Android**：同签名直接覆盖安装 `Luoyue-MCDevManager-Android-v2.5.0.apk` 即可保留已下载的 66 MB Chunker 引擎、偏好设置与历史登录账号。

## SHA-256 校验值

```text
7601b9690463d8300ac57a90a600ad8815646bf2ecdb75f36258932dd0085850  Luoyue-MCDevManager-macOS-arm64-v2.5.0.dmg
c2fa83a3e0ab0f8210745bf27d16932b0d8b7f2c92313c94b12838054a66fe46  Luoyue-MCDevManager-Windows-x64-v2.5.0.zip
9c91ea58626ca00b22b132d4b9ee22b0b6f873438e5d93985147ce04766d323a  Luoyue-MCDevManager-Windows-arm64-v2.5.0.zip
b98dc238534fdfa26fe6c302c9cad9aa306820c54ffa196cdbee2f243d5a0c09  Luoyue-MCDevManager-Android-v2.5.0.apk
e0db82da22723525b6960b8cdd4b341dfcbf3914e43ccc5bd0525225dc19c878  Luoyue-MCDevManager-Web-v2.5.0.zip
```
