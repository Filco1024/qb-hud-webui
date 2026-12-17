# qBittorrent 控制台 · 蓝图 · 遥测终端（qb-hud-webui）

一个可替换 qBittorrent 自带 WebUI 的纯静态单页应用：冷白蓝图底 + 深蓝驾驶舱侧栏 + HUD 角标/刻度滚动条/切角控件，桌面与手机两套布局共用同一份数据层。所有操作走 qBittorrent 官方 WebAPI `/api/v2`，不需要自建后端。

- 技术栈：Vue 3 + Vite + TypeScript，无 UI 组件库、无图表库
- 形态：纯静态文件（`dist/` 或 `public/`），同源调用 qBittorrent API
- 适配：qBittorrent **5.x（WebAPI 2.11+）实测**；对 4.1+ 旧版 WebAPI 做了保守兼容（旧版缺失的选项会禁用并标注，缺失接口给出可读提示）
- 安全：只使用 qBittorrent 自身登录会话与 API；无外链请求/无统计；`/api` 不进入 Service Worker 缓存；详见下方“部署与安全”

## 功能

- **登录/会话**：调用 `auth/login`，兼容 200 Ok./Fails.、403、5.2+ 204/401；会话过期自动回登录页；手机端登录输入框适配自动填充与深色背景
- **任务列表**：虚拟滚动；完成/状态/分类/标签/关键字筛选（侧栏 16 种状态，含 停滞 / 上传已暂停 / 下载已暂停 / 活动中 / 静止 / 校验中 / 移动中 / 排队中 / 获取元数据 / 丢失文件）；排序（名称/进度/上下行速率/比例/大小/ETA/添加时间）；每行显示进度、人话备注、速度、走势、比例、**做种/下载人数（已连接/总数，桌面双行居中列 + 手机行内）**；次行结构化区分「分类 / 彩色 #标签胶囊 / 文件保存路径」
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
- **外观**（本地存储）：浅色蓝图 / 深色 HUD / 跟随系统；舒适 / 紧凑密度；标准 / 减弱动效
- **PWA**：manifest、图标、Service Worker（静态外壳缓存，`/api` 直连不缓存；HTTPS 或 localhost 生效）
- **其他**：导出 `.torrent`（qB 5.0+ `/torrents/export` 原始字节，旧版拒绝不安全重建）、统计 / 日志、全部/清除筛选快捷键、响应式 860px 断点、安全区适配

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

## 部署到 qBittorrent（推荐：替代 WebUI）

> **qBittorrent 5.x 的替代 WebUI 固定从 `<RootFolder>/public/` 与 `<RootFolder>/private/` 读取页面**，所以 `RootFolder` 要指向包含 `public` 的那一层目录，不能把 `index.html` 直接放在根目录（否则所有页面返回 500「不可接受的文件类型，只允许使用常规文件」）。

```bash
sudo mkdir -p /opt/qbittorrent-webui/public
sudo cp -r dist/* /opt/qbittorrent-webui/public/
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
public/         PWA 图标、manifest、sw.js、站点图标
dist/           构建产物（已 gitignore，npm run build 生成）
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

未指定（如需要可补充 MIT 等开源协议）。
