# qBittorrent 控制台 · 液态玻璃（qb-hud-webui）

一个可替换 qBittorrent 自带 WebUI 的纯静态单页应用：液态玻璃（Liquid Glass）风格——柔光渐变底、毛玻璃卡片与深色玻璃侧栏、发光圆环与 iOS 风格胶囊控件，浅色与深色两套明暗，桌面与手机布局共用同一份数据层。所有操作走 qBittorrent 官方 WebAPI `/api/v2`，不需要自建后端。

- 技术栈：Vue 3 + Vite + TypeScript，无 UI 组件库、无图表库
- 形态：纯静态文件（当前发布版在 `release/public/`，`npm run build` 生成 `dist/`），同源调用 qBittorrent API
- 适配：qBittorrent **5.x（WebAPI 2.11+）实测**；对 4.1+ 旧版 WebAPI 做了保守兼容（旧版缺失的选项会禁用并标注，缺失接口给出可读提示）
- 安全边界：只使用 qBittorrent 自身登录会话与 API；当前发布版静态文件无外链请求、无统计；`/api` 不进入 Service Worker 缓存。这是对当前构建的事实描述，不构成安全保证；详见下方“部署与安全”

## 项目性质与免责声明

本项目是个人维护的第三方替代 WebUI，与 qBittorrent 项目及其开发者没有关联，也未获其认可；`qBittorrent` 名称及相关商标归各自权利人所有。

软件按「现状」提供，不提供任何明示或默示担保，包括对适销性、特定用途适用性及不侵权的担保。作者与版权持有人不对合同、侵权或其他情形下的索赔、损害或其他责任负责，包括因使用本软件或与之相关的其他处理所产生的责任。本段是 `LICENSE` 中 MIT 免责条款的中文说明，便于理解；如有不一致，以 `LICENSE` 英文原文为准。

使用者自行评估并承担部署与运行风险：

1. `install.sh` 需要 root 权限，会修改 `qBittorrent.conf`、替换 `<RootFolder>/public/`、停止并启动 qBittorrent 服务，可能造成服务中断、配置或任务数据损坏。使用前先运行 `--dry-run`，自行备份配置、WebUI 目录与重要数据，并确认 `--rollback` 可用。
2. 替代 WebUI 与 qBittorrent 同源并持有登录会话，页面内的删除、限速、暂停、封禁等操作直接作用于真实任务；账号权限与操作后果由使用者负责。
3. 不提供技术支持、维护承诺或响应时间承诺；issue 与讨论区不构成服务承诺。
4. 第三方依赖（Vue、Vite、TypeScript 等）各自适用其许可条款；本声明不替代也不改变上游许可。

本声明不排除依法不得以约定免除的责任。漏洞报告渠道与响应范围见 [SECURITY.md](SECURITY.md)。

## 功能

- **登录/会话**：调用 `auth/login`，兼容 200 Ok./Fails.、403、5.2+ 204/401；会话过期自动回登录页；手机端登录输入框适配自动填充与深色背景
- **任务列表**：虚拟滚动；完成/状态/分类/标签/关键字筛选（侧栏 16 种状态，含 停滞 / 上传已暂停 / 下载已暂停 / 活动中 / 静止 / 校验中 / 移动中 / 排队中 / 获取元数据 / 丢失文件）；排序（名称/进度/上下行速率/比例/大小/ETA/添加时间）；每行显示进度、人话备注、速度、比例、**种/下人数（已连接/总数，固定轨道对齐，桌面 58px 居中列 + 手机行内）**；次行结构化区分「分类 / 种属徽标 / 单任务限速徽标 / 彩色标签胶囊 / 文件保存路径」
- **批量操作**：桌面勾选 / 手机长按进入多选；批量继续、强制继续、暂停、重新校验、重新汇报、队列四项、限速、做种限制、设置位置、分类、标签、删除
- **顶栏**：下载/上传速率波形、总进度环、做种体积、磁盘与备用限速、累计流量圆环；HUD 状态条显示链路/磁盘/下载占比/错误任务并支持可选浏览器通知
- **添加种子**：磁力/HTTP 多行、`.torrent` 拖拽多选；分类、标签、保存路径、暂停、顺序下载、首尾分片优先、强制开始、队列置顶、自动 TMM、重命名、内容布局、停止条件、单任务限速与做种限制；批量「选择要下载的文件」队列（先暂停再逐个挑选、优先级分组批量提交）
- **详情抽屉**（桌面右侧可拖拽调宽并记忆宽度，手机全屏；支持 `#/t/<hash>/<tab>` 深链）：
  - 概览：近 90 秒速率图、指标、属性
  - 用户：增量合并（保留握手阶段丢失的 client/country 等静态字段 + 周期全量回补）；添加/封禁 Peer；地址与地理位置完整展示；匿名模式提示
  - Tracker：增删改、状态中文、Web seed 列表
  - 文件：进度/优先级、单文件与文件夹重命名
  - 分片：`pieceStates` 聚合色带（0 未下载 / 1 下载中 / 2 已下载）
- **RSS**：订阅/文件夹/移动/刷新/标为已读/未读计数/下载；自动下载规则完整 CRUD、生效订阅勾选、匹配条目预览
- **搜索**：插件启用/停用/安装/卸载/更新；类别与插件筛选；分页加载
- **选项**：7 个标签约 220 项，覆盖 qBittorrent 5.1.2 全部 `app/preferences` 键（仅运行时只读字段除外）；下载/连接/速度/BitTorrent/RSS/Web UI/高级；支持依赖字段成组提交、随机端口联动、旧版不支持的项禁用标注、配置导出/导入（含全部偏好与界面外观）
- **外观**（本地存储）：液态玻璃材质下的 浅色 / 深色 / 跟随系统；舒适 / 紧凑密度；标准 / 减弱动效（减弱会关闭过渡、脉冲与光晕动画）；顶栏「传输详情」旁的 `默认关闭 / 默认打开` 开关
- **PWA**：manifest、图标、Service Worker（静态外壳缓存，`/api` 直连不缓存；HTTPS 或 localhost 生效）
- **做种/辅种自动判定**：显式标签或分类（`辅种` / `cross-seed` / `cross_seed` / `crossseed` / `做种`）优先；否则对已完成任务按 `downloaded/size` 判定：≈0（<5%）为**辅种**、≥50% 为**做种**、5%–50% 若无同名同大小已完整做种的成对任务则不显示徽标；未完成、出错、文件丢失不显示；徽标可点击筛选
- **侧栏与筛选**：分区为「任务（全部/下载中/做种中/已完成/已暂停/活动中 6 个主状态 + 「更多状态」折叠含错误等次要状态）」「类型（做种/辅种计数，点击筛选）」「分类」「标签」；工具栏筛选芯片条逐项 × 移除或一键清除；手机筛选弹层同步「类型」与重置；侧栏底部工具与选项/退出采用对齐网格，末行显示同步状态与版本
- **数值列观感**：种/下与速率列采用固定轨道（标签 + 右对齐数值/斜杠/总数，等宽数字），零值只淡化已连接/零值本身、必要总数保持可读；深色与紧凑密度适配
- **其他**：导出 `.torrent`（qB 5.0+ `/torrents/export` 原始字节，旧版拒绝不安全重建）、统计 / 日志、全部/清除筛选快捷键、响应式 860px 断点、安全区适配

## 当前发布版（2026-12-19）

可直接部署的构建产物在 `release/public/`：

- 资源：`assets/index-seed-49ec731e108a.js`、`assets/index-seed-d129961acbc6.css`，入口 `index.html`
- 基于 qBittorrent 5.1.2 / WebAPI 2.11.4 与 5.0.4 / WebAPI 2.11.2 验证
- 本轮（1.1.0 → 1.1.5）：整体改为液态玻璃外观并持续加强；登录页、手机端与图标重设计；进度条随进度渐变 + 末端光点；弹窗/设置/详情玻璃补齐；手机去逐卡模糊；侧栏品牌图标与 favicon 一致；标签去 # 前缀；单任务限速在列表与详情可见；HUD 并入顶栏；筛选与排序缓存（F5 保持）；进度百分比随进度条位置移动；备用限速模块、搜索框与排序控件、复选框、滚动条、表头、圆环与波形光效重做；详细变更见 `CHANGELOG.md`
- 既有能力保留：做种/辅种自动判定与徽标、类型筛选、筛选芯片条、种/下与速率列固定轨道、零值降噪、未分类截断修复
- 界面仍为纯静态：无外链、无统计、只调用 qBittorrent 自身 `/api/v2`

部署时直接把 `release/public/` 内容复制到 qBittorrent 的 `<RootFolder>/public/`（见下方“部署到 qBittorrent”）。

> `src/` 为早期 Vue 工程源码；`release/public/` 含后续在构建产物上迭代的修复与界面改动（R2 会话修复、布局、自动判定、侧栏与数值列优化等），二者尚未完全合并回源码。重新 `npm run build` 会得到早期版本的 `dist/`。

## 界面预览

以下截图全部用**纯模拟数据**渲染：所有 `/api/v2` 请求在浏览器请求阶段被拦截并替换为虚构的任务名、分类、标签、保存路径与统计值，不连接任何真实 qBittorrent 实例；截图前对页面文本与元素属性做过隐私关键词扫描。图中的 `DEMO-*` 任务、`/srv/qb/downloads/` 路径、`*.example.invalid` Tracker 均为演示用虚构内容。

| 桌面总览（浅色玻璃） | 展开传输详情 |
| --- | --- |
| ![桌面总览](docs/screenshots/desktop-overview.png) | ![展开传输详情](docs/screenshots/desktop-expanded.png) |

| 类型筛选（做种） | 深色主题 |
| --- | --- |
| ![类型筛选](docs/screenshots/desktop-cross-seed-filter.png) | ![深色主题](docs/screenshots/desktop-dark.png) |

| 手机布局 |
| --- |
| ![手机布局](docs/screenshots/mobile-overview.png) |

## 已知限制

- 制作 Torrent：qBittorrent 5.1.2 的 WebAPI 没有 `torrentcreator` 接口，无法提供
- 历史流量图：qBittorrent API 不提供跨天历史，仅统计页提供会话实时速率曲线
- 部分 peer 的 `client` 为 qBittorrent 服务端返回空（未完成握手或开启「匿名模式」）：界面会如实显示“未知客户端”，并在用户页提示匿名模式的影响
- 本地文件操作（打开目录/播放器、剪贴板监听）受浏览器限制不可用

## 本地预览 / 构建

```bash
npm install
npm run build          # 生成 dist/
npm run mock           # http://127.0.0.1:8080 模拟 18 个不同状态种子（免登录）
MOCK_AUTH=1 node mock/server.mjs   # 需要登录：admin / adminadmin
npm run dev            # 开发模式，/api 代理到 mock 8080
```

## 一键安装到已有 qBittorrent（install.sh）

已经装好 qBittorrent 5.x 的 Linux VPS（systemd 的 `qbittorrent-nox@<user>.service` 或 `qbittorrent-nox.service`），可以用一条命令从任意 GitHub 仓库/分支/tag 拉取静态 WebUI 并部署到当前实例：

```bash
curl -fsSL https://raw.githubusercontent.com/Filco1024/qb-hud-webui/main/install.sh \
  | sudo bash -s -- Filco1024/qb-hud-webui --dry-run
```

去掉 `--dry-run` 即正式安装；也可以指定其他仓库或版本：

```bash
# 本仓库最新 main
curl -fsSL https://raw.githubusercontent.com/Filco1024/qb-hud-webui/main/install.sh \
  | sudo bash -s -- https://github.com/Filco1024/qb-hud-webui

# 固定 tag / commit，或指定仓库内构建目录
sudo bash install.sh owner/repo@v1.2.0 --path dist

# 回滚到安装前的 public 与 qBittorrent.conf
sudo bash install.sh --rollback
```

脚本做的事（只动三处：`<WebUI RootFolder>/public`、qBittorrent.conf 里的 `WebUI\AlternativeUIEnabled` / `WebUI\RootFolder`、对应 systemd 服务的停止/启动）。正式安装前会打印风险提示并要求确认，`--yes` 可跳过；`--dry-run` 与 `--rollback` 不打断：

1. 从 systemd 识别 `qbittorrent-nox` 实例、运行用户、`~/.config/qBittorrent/qBittorrent.conf`（多实例用 `--user`，也可 `--config` 直接指定）；
2. 用 `https://codeload.github.com/<owner>/<repo>/tar.gz/<ref>` 下载（默认先试 `main` 再试 `master`；私有仓库设置 `GITHUB_TOKEN`）；拒绝符号链接、设备文件、绝对路径与 `..` 路径，解压超过 512MB 拒绝；
3. 自动在仓库内查找 `release/public`、`public`、`dist`、根目录中含 `index.html` 的目录（或 `--path` 指定），校验 `index.html` 引用的本地 JS/CSS/文件全部存在；
4. 备份现有 `public` → `public-prev`、配置 → `/var/lib/qb-webui-deploy/backup-<时间>/`，暂存 `public-new` 后原子替换，文件归 `root:root` 只读可执行位；
5. 唯一地修改上述两个配置键（保留其余配置与文件属主/权限），重启服务；
6. 用本机 `http://127.0.0.1:<端口>/` 验收：首页引用新 JS/CSS 且资源 200 才算成功；失败自动恢复旧 `public` 与旧配置并重启；
7. 写入最后安装记录；`--rollback` 可恢复上一版。

常用选项：`--ref`（分支/tag/commit）、`--path`（仓库内目录）、`--user`、`--config`、`--root-folder`、`--port`、`--no-restart`、`--dry-run`、`--yes`（跳过执行前风险确认）、`--force`（跳过 <5.x 版本拒绝）。完整说明见 `bash install.sh --help`。

- **信任提示**：任意仓库的 HTML/JS 会运行在 qBittorrent 同源页面内、可调用全部 `/api/v2` 并持有登录会话；只使用可信仓库，优先固定 tag 或 commit（`owner/repo@<sha>`），不要随意把未审查的短链喂给 `sudo bash`。
- **Docker 版**不适用自动改配置：用 `--config <宿主机上的 qBittorrent.conf> --root-folder <宿主机目录> --no-restart` 只落盘与改配置，随后自行把目录挂载到容器的 `<RootFolder>/public` 并重启容器。
- 仅支持 qBittorrent 5.x 的替代 WebUI 目录规则；4.x 会拒绝（除非 `--force`）。
- 脚本不安装/升级 qBittorrent、不改端口/账号/密码/限速等任何其他设置。

## 部署到 qBittorrent（推荐：替代 WebUI）

> **qBittorrent 5.x 的替代 WebUI 固定从 `<RootFolder>/public/` 与 `<RootFolder>/private/` 读取页面**，所以 `RootFolder` 要指向包含 `public` 的那一层目录，不能把 `index.html` 直接放在根目录（否则所有页面返回 500「不可接受的文件类型，只允许使用常规文件」）。

```bash
sudo mkdir -p /opt/qbittorrent-webui/public
sudo cp -r release/public/* /opt/qbittorrent-webui/public/
sudo chown -R root:root /opt/qbittorrent-webui   # 建议只读，防前端文件被篡改
sudo chmod -R a+rX /opt/qbittorrent-webui
```

在 `qBittorrent.conf` 的 `[Preferences]` 中：

```ini
WebUI\AlternativeUIEnabled=true
WebUI\RootFolder=/opt/qbittorrent-webui
```

重启 `qbittorrent-nox`（systemd 服务名如 `qbittorrent-nox@<user>`；Docker 版填**容器内路径**并把该目录只读挂载进容器）。

## 部署与安全

- 建议通过 Caddy/Nginx 反向代理 + HTTPS 访问，qBittorrent 只监听 `127.0.0.1`；HTTPS 下 PWA 与浏览器通知才可用
- 使用强密码，不要将 WebUI 端口裸暴露公网；可在「选项 → Web UI」开启反向代理支持、CSRF 保护、点击劫持保护、Host 校验等
- 界面为纯静态文件，不执行服务器端代码；仅在用户点击/保存时调用 qBittorrent API，不自动修改偏好或任务
- 「选项 → 导出全部配置」的备份 JSON 可能包含代理/邮件/DDNS 密码，请妥善保管
- 请勿将真实 VPS 地址、账号密码写入本仓库

## 目录

```
src/            Vue 3 前端（api/store/actions/format/states/styles + components）
mock/           Node 模拟 qBittorrent WebAPI（含速率仿真与详情接口）
dev/            基于 CDP 的无头 Edge 自动化/截图脚本（测试用，可选）
install.sh      一键部署脚本（从 GitHub 仓库安装到已有 qBittorrent 5.x）
public/         PWA 图标、manifest、sw.js、站点图标
dist/           早期源码工程构建产物（已 gitignore，npm run build 生成）
release/public/ 当前发布版静态文件（可直接部署到 qBittorrent 的 public/）
docs/screenshots/ 纯模拟数据界面截图
CHANGELOG.md   更新日志
LICENSE        MIT 许可证
SECURITY.md    漏洞报告渠道与响应范围
```

## 自测（可选）

需要本机 Edge 且 mock 运行在 8080（测试脚本使用临时浏览器 profile 并在关闭时自动清理）：

```bash
node dev/flow-test.mjs      # 桌面主流程
node dev/mobile-test.mjs    # 手机端
node dev/features-test.mjs  # 功能回归 44 项
node dev/partials-test.mjs  # RSS/搜索插件/重命名/Peers/监视文件夹
```

## License

MIT，见 [LICENSE](LICENSE)。项目性质与免责声明见上文，安全说明见 [SECURITY.md](SECURITY.md)。
