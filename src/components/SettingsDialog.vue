<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import * as api from '../api'
import { dialogs, exportUiPrefs, importUiPrefs, loadPrefs, toast } from '../store'
import Icon from './Icon.vue'

type FType = 'text' | 'check' | 'number' | 'kb' | 'select' | 'textarea' | 'password' | 'json' | 'scan_dirs'
interface Field {
  key: string
  label: string
  type: FType
  options?: { value: string | number; label: string }[]
  unit?: string
  span2?: boolean
  min?: number
  max?: number
  allowFloat?: boolean
}
interface Section {
  title: string
  fields: Field[]
}
interface TabDef {
  key: string
  label: string
  sections: Section[]
}

const num = (key: string, label: string, opts: Partial<Field> = {}): Field => ({ key, label, type: 'number', ...opts })
const chk = (key: string, label: string, opts: Partial<Field> = {}): Field => ({ key, label, type: 'check', ...opts })
const txt = (key: string, label: string, opts: Partial<Field> = {}): Field => ({ key, label, type: 'text', ...opts })
const pwd = (key: string, label: string, opts: Partial<Field> = {}): Field => ({ key, label, type: 'password', ...opts })
const area = (key: string, label: string, opts: Partial<Field> = {}): Field => ({ key, label, type: 'textarea', span2: true, ...opts })

const tabs: TabDef[] = [
  {
    key: 'downloads',
    label: '下载',
    sections: [
      {
        title: '保存位置与内容管理',
        fields: [
          txt('save_path', '默认保存路径', { span2: true }),
          chk('temp_path_enabled', '保存未完成的 Torrent 到临时目录', { span2: true }),
          txt('temp_path', '临时目录', { span2: true }),
          chk('preallocate_all', '预分配所有文件磁盘空间'),
          chk('incomplete_files_ext', '为未完成的文件追加 !qB 扩展名'),
          chk('use_unwanted_folder', '使用“未想要的”文件夹'),
          chk('use_subcategories', '启用子分类'),
          chk('use_category_paths_in_manual_mode', '手动模式下也使用分类保存路径'),
          chk('auto_tmm_enabled', 'Torrent 自动管理（自动 TMM）'),
          chk('category_changed_tmm_enabled', '修改分类时自动切换 TMM'),
          chk('save_path_changed_tmm_enabled', '修改保存路径时自动切换 TMM'),
          chk('torrent_changed_tmm_enabled', '修改 Torrent 时自动切换 TMM'),
          chk('add_stopped_enabled', '添加新任务时不自动开始'),
          {
            key: 'torrent_content_layout', label: 'Torrent 内容布局', type: 'select', options: [
              { value: 'Original', label: '原始' },
              { value: 'Subfolder', label: '创建子文件夹' },
              { value: 'NoSubfolder', label: '不创建子文件夹' },
            ],
          },
          {
            key: 'torrent_content_remove_option', label: '移除 Torrent 内容时', type: 'select', options: [
              { value: 'MoveToTrash', label: '移到回收站' },
              { value: 'Delete', label: '直接删除' },
            ],
          },
          chk('delete_torrent_content_files', '删除 Torrent 时默认同时删除文件'),
          txt('export_dir', '导出 .torrent 目录（export_dir）', { span2: true }),
          txt('export_dir_fin', '已完成 Torrent 导出目录（export_dir_fin）', { span2: true }),
        ],
      },
      {
        title: '队列',
        fields: [
          chk('queueing_enabled', '启用队列（限制同时活动数量）', { span2: true }),
          chk('add_to_top_of_queue', '新任务添加到队列顶部'),
          chk('dont_count_slow_torrents', '不将慢速 Torrent 计入队列上限'),
          num('max_active_downloads', '最大活动下载数', { min: 0 }),
          num('max_active_uploads', '最大活动上传数', { min: 0 }),
          num('max_active_torrents', '最大活动 Torrent 数', { min: 0 }),
          num('max_active_checking_torrents', '最大活动校验数', { min: 0 }),
          num('slow_torrent_dl_rate_threshold', '慢速判定：下载低于（KiB/s）', { min: 0 }),
          num('slow_torrent_ul_rate_threshold', '慢速判定：上传低于（KiB/s）', { min: 0 }),
          num('slow_torrent_inactive_timer', '慢速判定：持续（秒）', { min: 0 }),
          {
            key: 'torrent_stop_condition', label: '新任务停止条件', type: 'select', options: [
              { value: 'None', label: '不自动停止' },
              { value: 'MetadataReceived', label: '获取到元数据后停止' },
              { value: 'FilesChecked', label: '文件校验完成后停止' },
            ],
          },
        ],
      },
      {
        title: '自动添加 Tracker 与大小限制',
        fields: [
          chk('add_trackers_enabled', '自动为所有 Torrent 添加以下 Tracker', { span2: true }),
          area('add_trackers', 'Tracker 列表（每行一个）'),
          chk('add_trackers_from_url_enabled', '从 URL 自动添加 Tracker 列表', { span2: true }),
          txt('add_trackers_url', 'Tracker 列表 URL', { span2: true }),
          area('add_trackers_url_list', '从 URL 获取到的 Tracker 列表（只读参考/可手动编辑）'),
          num('torrent_file_size_limit', '.torrent 文件大小上限（字节，0 不限）', { min: 0 }),
        ],
      },
      {
        title: '排除文件名与监视文件夹',
        fields: [
          chk('excluded_file_names_enabled', '启用排除文件名（不下载匹配的文件）', { span2: true }),
          area('excluded_file_names', '排除规则（每行一个通配符，如 *.exe）'),
          { key: 'scan_dirs', label: '监视文件夹（放入 .torrent 自动添加；路径需真实存在于服务器）', type: 'scan_dirs', span2: true },
        ],
      },
      {
        title: '外部程序',
        fields: [
          chk('autorun_enabled', 'Torrent 完成时运行外部程序', { span2: true }),
          txt('autorun_program', '完成时运行的程序（支持 %f/%n 等参数）', { span2: true }),
          chk('autorun_on_torrent_added_enabled', '添加 Torrent 时运行外部程序', { span2: true }),
          txt('autorun_on_torrent_added_program', '添加时运行的程序', { span2: true }),
        ],
      },
    ],
  },
  {
    key: 'connection',
    label: '连接',
    sections: [
      {
        title: '监听',
        fields: [
          num('listen_port', '监听端口', { min: 1, max: 65535 }),
          chk('random_port', '每次启动使用随机端口'),
          chk('upnp', '使用 UPnP / NAT-PMP 端口转发'),
          num('upnp_lease_duration', 'UPnP/NAT-PMP 租期（秒，0 默认）', { min: 0 }),
          {
            key: 'bittorrent_protocol', label: '对等连接协议', type: 'select', options: [
              { value: 0, label: 'TCP 和 μTP' },
              { value: 1, label: '仅 TCP' },
              { value: 2, label: '仅 μTP' },
            ],
          },
          txt('announce_ip', '向 Tracker 汇报的 IP（留空自动）'),
          num('announce_port', '汇报端口（0 使用监听端口）', { min: 0, max: 65535 }),
        ],
      },
      {
        title: '连接数与速率限制',
        fields: [
          num('max_connec', '全局最大连接数（-1 不限）', { min: -1 }),
          num('max_connec_per_torrent', '每任务最大连接数（-1 不限）', { min: -1 }),
          num('max_uploads', '全局最大上传槽（-1 不限）', { min: -1 }),
          num('max_uploads_per_torrent', '每任务最大上传槽（-1 不限）', { min: -1 }),
          chk('limit_lan_peers', '对本地局域网对等体应用限速'),
          chk('limit_tcp_overhead', '把 TCP 开销计入限速'),
          chk('limit_utp_rate', '对 μTP 应用限速'),
          num('connection_speed', '每秒发起连接数上限', { min: 1 }),
          num('outgoing_ports_min', '对外连接端口下限（0 随机）', { min: 0, max: 65535 }),
          num('outgoing_ports_max', '对外连接端口上限（0 随机）', { min: 0, max: 65535 }),
          num('max_concurrent_http_announces', '最大并发 HTTP 汇报数', { min: 1 }),
        ],
      },
      {
        title: '代理',
        fields: [
          {
            key: 'proxy_type', label: '代理类型', type: 'select', options: [
              { value: 'None', label: '不使用代理' },
              { value: 'HTTP', label: 'HTTP' },
              { value: 'SOCKS4', label: 'SOCKS4' },
              { value: 'SOCKS5', label: 'SOCKS5' },
            ],
          },
          txt('proxy_ip', '代理主机'),
          num('proxy_port', '代理端口', { min: 1, max: 65535 }),
          txt('proxy_username', '代理用户名'),
          pwd('proxy_password', '代理密码'),
          chk('proxy_auth_enabled', '启用代理认证'),
          chk('proxy_peer_connections', '对等连接使用代理'),
          chk('proxy_bittorrent', 'Tracker 与 DHT 等 BitTorrent 流量使用代理'),
          chk('proxy_rss', 'RSS 使用代理'),
          chk('proxy_misc', '其他流量使用代理'),
          chk('proxy_hostname_lookup', '代理时解析主机名'),
        ],
      },
      {
        title: 'IP 过滤',
        fields: [
          chk('ip_filter_enabled', '启用 IP 过滤'),
          chk('ip_filter_trackers', '同时过滤 Tracker 连接'),
          txt('ip_filter_path', '过滤文件路径（dat 格式）', { span2: true }),
          area('banned_IPs', '手动封禁的 IP（每行一个，支持范围 a.b.c.d-e.f.g.h）'),
        ],
      },
      {
        title: 'I2P',
        fields: [
          chk('i2p_enabled', '启用 I2P'),
          chk('i2p_mixed_mode', 'I2P 混合模式'),
          txt('i2p_address', 'I2P 主机'),
          num('i2p_port', 'I2P 端口', { min: 1, max: 65535 }),
          num('i2p_inbound_quantity', '入站隧道数量', { min: 0 }),
          num('i2p_inbound_length', '入站隧道长度', { min: 0 }),
          num('i2p_outbound_quantity', '出站隧道数量', { min: 0 }),
          num('i2p_outbound_length', '出站隧道长度', { min: 0 }),
        ],
      },
      {
        title: '动态 DNS（DDNS）',
        fields: [
          chk('dyndns_enabled', '启用动态 DNS'),
          {
            key: 'dyndns_service', label: 'DDNS 服务', type: 'select', options: [
              { value: 0, label: 'DynDNS' },
              { value: 1, label: 'No-IP' },
            ],
          },
          txt('dyndns_domain', '域名'),
          txt('dyndns_username', '用户名'),
          pwd('dyndns_password', '密码'),
        ],
      },
    ],
  },
  {
    key: 'speed',
    label: '速度',
    sections: [
      {
        title: '全局限速',
        fields: [
          { key: 'dl_limit', label: '普通模式：下载限速', type: 'kb', unit: 'KB/s' },
          { key: 'up_limit', label: '普通模式：上传限速', type: 'kb', unit: 'KB/s' },
          { key: 'alt_dl_limit', label: '备用模式：下载限速', type: 'kb', unit: 'KB/s' },
          { key: 'alt_up_limit', label: '备用模式：上传限速', type: 'kb', unit: 'KB/s' },
        ],
      },
      {
        title: '计划任务（备用限速时段）',
        fields: [
          chk('scheduler_enabled', '启用计划任务（设定时段内自动开启备用限速）', { span2: true }),
          num('schedule_from_hour', '开始时间（时）', { min: 0, max: 23 }),
          num('schedule_from_min', '开始时间（分）', { min: 0, max: 59 }),
          num('schedule_to_hour', '结束时间（时）', { min: 0, max: 23 }),
          num('schedule_to_min', '结束时间（分）', { min: 0, max: 59 }),
          num('scheduler_days', '生效日（位掩码，0 表示每天）', { min: 0, max: 127 }),
        ],
      },
      {
        title: '默认做种限制',
        fields: [
          chk('max_ratio_enabled', '启用分享率限制'),
          num('max_ratio', '分享率上限（-1 不限）', { min: -1, allowFloat: true }),
          {
            key: 'max_ratio_act', label: '达到上限时', type: 'select', options: [
              { value: 0, label: '暂停 Torrent' },
              { value: 1, label: '移除 Torrent' },
            ],
          },
          chk('max_seeding_time_enabled', '启用做种时间限制'),
          num('max_seeding_time', '做种时间上限（分钟，-1 不限）', { min: -1 }),
          chk('max_inactive_seeding_time_enabled', '启用非活跃做种时间限制'),
          num('max_inactive_seeding_time', '非活跃做种上限（分钟，-1 不限）', { min: -1 }),
        ],
      },
    ],
  },
  {
    key: 'bittorrent',
    label: 'BitTorrent',
    sections: [
      {
        title: '隐私与发现',
        fields: [
          chk('dht', '启用 DHT（分布式哈希表）'),
          chk('pex', '启用对等交换（PeX）'),
          chk('lsd', '启用本地对等发现（LSD）'),
          chk('anonymous_mode', '启用匿名模式'),
          {
            key: 'encryption', label: '加密模式', type: 'select', options: [
              { value: 0, label: '允许加密' },
              { value: 1, label: '强制加密' },
              { value: 2, label: '禁用加密' },
            ],
          },
          chk('resolve_peer_countries', '解析对等体国家/地区'),
          chk('mark_of_the_web', '为下载文件添加 Mark-of-the-Web 标记'),
          chk('block_peers_on_privileged_ports', '阻止特权端口上的对等连接'),
          chk('validate_https_tracker_certificate', '校验 HTTPS Tracker 证书'),
          chk('announce_to_all_tiers', '向同一 Tracker 的所有层级汇报', { span2: true }),
          chk('announce_to_all_trackers', '向所有 Tracker 汇报', { span2: true }),
          area('dht_bootstrap_nodes', 'DHT 引导节点（逗号分隔 host:port）'),
        ],
      },
      {
        title: '上传与连接行为',
        fields: [
          {
            key: 'upload_choking_algorithm', label: '上传阻塞算法', type: 'select', options: [
              { value: 0, label: '固定槽位' },
              { value: 1, label: '最快上传' },
              { value: 2, label: '轮转' },
            ],
          },
          {
            key: 'upload_slots_behavior', label: '上传槽行为', type: 'select', options: [
              { value: 0, label: '固定槽位数量' },
              { value: 1, label: '基于上传速率调整' },
            ],
          },
          {
            key: 'utp_tcp_mixed_mode', label: 'μTP-TCP 混合模式', type: 'select', options: [
              { value: 0, label: '优先 TCP' },
              { value: 1, label: '对等体比例（限制 TCP）' },
            ],
          },
          chk('enable_multi_connections_from_same_ip', '允许同一 IP 的多个连接'),
          chk('enable_piece_extent_affinity', '启用分片区间亲和'),
          chk('enable_upload_suggestions', '启用上传建议'),
          chk('merge_trackers', '合并重复的 Tracker'),
          chk('reannounce_when_address_changed', 'IP 地址变化时强制重新汇报'),
          chk('recheck_completed_torrents', '完成时重新校验'),
        ],
      },
    ],
  },
  {
    key: 'rss',
    label: 'RSS',
    sections: [
      {
        title: 'RSS 订阅处理',
        fields: [
          chk('rss_processing_enabled', '启用 RSS 处理'),
          chk('rss_auto_downloading_enabled', '启用 RSS 自动下载'),
          chk('rss_download_repack_proper_episodes', '自动下载 Repack/Proper 剧集'),
          num('rss_refresh_interval', '订阅刷新间隔（分钟）', { min: 1 }),
          num('rss_fetch_delay', '抓取间隔（秒）', { min: 0 }),
          num('rss_max_articles_per_feed', '每个订阅保留条目数', { min: 1 }),
          area('rss_smart_episode_filters', '智能剧集过滤规则（每行一个正则）'),
        ],
      },
    ],
  },
  {
    key: 'webui',
    label: 'Web UI',
    sections: [
      {
        title: 'Web 用户界面',
        fields: [
          {
            key: 'locale', label: '语言（需重启 qBittorrent 生效）', type: 'select', options: [
              { value: 'zh_CN', label: '简体中文' },
              { value: 'zh_TW', label: '繁體中文' },
              { value: 'en', label: 'English' },
              { value: 'en_GB', label: 'English (UK)' },
              { value: 'ja', label: '日本語' },
              { value: 'ko', label: '한국어' },
              { value: 'de', label: 'Deutsch' },
              { value: 'fr', label: 'Français' },
              { value: 'es', label: 'Español' },
              { value: 'ru', label: 'Русский' },
              { value: 'pt_BR', label: 'Português (Brasil)' },
            ],
          },
          num('web_ui_port', 'WebUI 端口（修改后需重启 qBittorrent）', { min: 1, max: 65535 }),
          txt('web_ui_address', 'WebUI 监听地址（* 为所有地址）'),
          txt('web_ui_username', 'WebUI 用户名'),
          pwd('web_ui_password', 'WebUI 密码（留空表示不修改）'),
          chk('web_ui_upnp', '使用 UPnP 自动映射 WebUI 端口'),
          chk('status_bar_external_ip', '在状态栏显示外部 IP'),
          chk('use_https', '启用 HTTPS'),
          num('ssl_listen_port', 'HTTPS 端口', { min: 1, max: 65535 }),
          txt('web_ui_https_cert_path', 'HTTPS 证书路径'),
          txt('web_ui_https_key_path', 'HTTPS 私钥路径'),
          chk('web_ui_use_custom_http_headers_enabled', '启用自定义 HTTP 响应头', { span2: true }),
          area('web_ui_custom_http_headers', '自定义 HTTP 响应头'),
        ],
      },
      {
        title: '认证与安全',
        fields: [
          chk('bypass_local_auth', '本机访问时跳过认证'),
          chk('bypass_auth_subnet_whitelist_enabled', '对白名单子网跳过认证', { span2: true }),
          area('bypass_auth_subnet_whitelist', '认证白名单子网（每行一个，CIDR）'),
          num('web_ui_max_auth_fail_count', '最大认证失败次数', { min: 1 }),
          num('web_ui_ban_duration', '失败封禁时长（秒）', { min: 1 }),
          num('web_ui_session_timeout', '会话超时（秒）', { min: 1 }),
          chk('web_ui_clickjacking_protection_enabled', '启用点击劫持保护'),
          chk('web_ui_csrf_protection_enabled', '启用 CSRF 保护'),
          chk('web_ui_host_header_validation_enabled', '启用 Host header 验证'),
          chk('web_ui_secure_cookie_enabled', '对 Cookie 启用 Secure 标志'),
          area('web_ui_domain_list', 'Host 白名单/域名列表（按行）'),
        ],
      },
      {
        title: '反向代理',
        fields: [
          chk('web_ui_reverse_proxy_enabled', '启用反向代理支持', { span2: true }),
          area('web_ui_reverse_proxies_list', '可信反向代理列表（按行）'),
        ],
      },
      {
        title: '备用 WebUI',
        fields: [
          chk('alternative_webui_enabled', '使用备用 WebUI（关闭后刷新将进入 qBittorrent 自带 WebUI）', { span2: true }),
          txt('alternative_webui_path', '备用 WebUI 目录路径', { span2: true }),
        ],
      },
    ],
  },
  {
    key: 'advanced',
    label: '高级',
    sections: [
      {
        title: '磁盘缓存与 I/O',
        fields: [
          num('disk_cache', '磁盘缓存大小（-1 自动，MiB）', { min: -1 }),
          num('disk_cache_ttl', '缓存过期时间（秒）', { min: 1 }),
          {
            key: 'disk_io_type', label: '磁盘 I/O 类型', type: 'select', options: [
              { value: 0, label: '默认' },
              { value: 1, label: 'mmap' },
              { value: 2, label: '其他（如 posix_fadvise）' },
            ],
          },
          {
            key: 'disk_io_read_mode', label: '磁盘读取模式', type: 'select', options: [
              { value: 0, label: '禁用缓存' },
              { value: 1, label: '启用缓存' },
            ],
          },
          {
            key: 'disk_io_write_mode', label: '磁盘写入模式', type: 'select', options: [
              { value: 0, label: '禁用缓存' },
              { value: 1, label: '启用缓存' },
              { value: 2, label: '写穿透' },
            ],
          },
          chk('enable_coalesce_read_write', '合并读写请求'),
          num('async_io_threads', '异步 I/O 线程数', { min: 1 }),
          num('hashing_threads', '校验线程数', { min: 1 }),
          num('file_pool_size', '文件池大小', { min: 1 }),
          num('checking_memory_use', '校验时内存占用（MiB）', { min: 1 }),
          num('disk_queue_size', '磁盘队列大小（字节）', { min: 1 }),
          num('memory_working_set_limit', '物理内存上限（MiB，0 自动）', { min: 0 }),
          num('bdecode_depth_limit', 'Bencode 解码深度上限', { min: 1 }),
          num('bdecode_token_limit', 'Bencode 解码词元上限', { min: 1 }),
        ],
      },
      {
        title: '连接与底层网络参数',
        fields: [
          num('peer_tos', '对等体 ToS 值', { min: -1, max: 255 }),
          num('peer_turnover', '对等体更换（每次连接轮换比例 %）', { min: 0, max: 100 }),
          num('peer_turnover_cutoff', '对等体更换阈值（低于此完成度 %）', { min: 0, max: 100 }),
          num('peer_turnover_interval', '对等体更换间隔（秒）', { min: 0 }),
          num('request_queue_size', '请求队列大小', { min: 1 }),
          num('socket_backlog_size', 'Socket 监听队列长度', { min: 1 }),
          num('socket_receive_buffer_size', 'Socket 接收缓冲区（字节，0 默认）', { min: 0 }),
          num('socket_send_buffer_size', 'Socket 发送缓冲区（字节，0 默认）', { min: 0 }),
          num('send_buffer_low_watermark', '发送缓冲区低水位（KiB）', { min: 0 }),
          num('send_buffer_watermark', '发送缓冲区高水位（KiB）', { min: 0 }),
          num('send_buffer_watermark_factor', '发送缓冲区高水位系数（%）', { min: 0 }),
          num('stop_tracker_timeout', '停止 Tracker 超时（秒）', { min: 0 }),
        ],
      },
      {
        title: '性能、杂项与确认',
        fields: [
          chk('performance_warning', '显示性能警告'),
          chk('ssrf_mitigation', '启用 SSRF 防护'),
          chk('idn_support_enabled', '启用 IDN 支持'),
          chk('ignore_ssl_errors', '忽略 SSL 错误'),
          txt('python_executable_path', 'Python 可执行文件路径（搜索插件需要）', { span2: true }),
          txt('app_instance_name', '实例名称（多实例区分用）'),
          {
            key: 'resume_data_storage_type', label: '断点数据存储类型', type: 'select', options: [
              { value: 'Legacy', label: 'Legacy（旧式）' },
              { value: 'SQLite', label: 'SQLite' },
            ],
          },
          num('save_resume_data_interval', '保存断点数据间隔（秒）', { min: 1 }),
          num('save_statistics_interval', '保存统计间隔（秒）', { min: 1 }),
          num('refresh_interval', 'WebUI 同步刷新间隔（毫秒）', { min: 500, max: 60000 }),
          chk('confirm_torrent_deletion', '删除 Torrent 时弹出确认'),
          chk('confirm_torrent_recheck', '强制重新校验时弹出确认'),
          chk('enable_embedded_tracker', '启用内嵌 Tracker'),
          chk('embedded_tracker_port_forwarding', '为内嵌 Tracker 启用端口转发'),
          num('embedded_tracker_port', '内嵌 Tracker 端口', { min: 1, max: 65535 }),
          num('auto_delete_mode', '自动删除模式（高级枚举值 0/1/2）', { min: 0, max: 2 }),
        ],
      },
      {
        title: '日志',
        fields: [
          chk('file_log_enabled', '启用文件日志'),
          txt('file_log_path', '日志目录', { span2: true }),
          num('file_log_age', '日志保留数量', { min: 0 }),
          {
            key: 'file_log_age_type', label: '日志保留单位', type: 'select', options: [
              { value: 0, label: '天' },
              { value: 1, label: '月' },
              { value: 2, label: '年' },
            ],
          },
          num('file_log_max_size', '单个日志大小上限（MiB）', { min: 1 }),
          chk('file_log_backup_enabled', '启用日志备份'),
          chk('file_log_delete_old', '自动删除旧日志'),
        ],
      },
      {
        title: '邮件通知',
        fields: [
          chk('mail_notification_enabled', '启用邮件通知（Torrent 完成时）', { span2: true }),
          txt('mail_notification_smtp', 'SMTP 服务器（可含端口，如 smtp.example.com:465）'),
          chk('mail_notification_ssl_enabled', '使用 SSL'),
          chk('mail_notification_auth_enabled', '需要认证'),
          txt('mail_notification_username', 'SMTP 用户名'),
          pwd('mail_notification_password', 'SMTP 密码'),
          txt('mail_notification_sender', '发件人地址'),
          txt('mail_notification_email', '收件人地址'),
        ],
      },
    ],
  },
]

const tab = ref('downloads')
const loading = ref(false)
const busy = ref(false)
const err = ref('')
const raw = ref<Record<string, any>>({})
const form = ref<Record<string, any>>({})
const scanRows = ref<{ dir: string; mode: 'same' | 'default' | 'custom'; path: string }[]>([])
const supportedKeys = ref<Set<string>>(new Set())
function isSupported(f: Field): boolean {
  return supportedKeys.value.has(f.key)
}
const backupInput = ref<HTMLInputElement | null>(null)
const backupBusy = ref(false)

async function exportConfig() {
  err.value = ''
  try {
    const p = await api.getPreferences()
    const data = { app: 'qb-glass-webui', version: 1, exportedAt: new Date().toISOString(), uiPrefs: exportUiPrefs(), prefs: p }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `qb-webui-config-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 4000)
    toast('已导出配置备份（qBittorrent 偏好 + 界面外观）', 'ok')
  } catch (e: any) {
    err.value = e?.message || '导出失败'
  }
}

function pickBackup() {
  backupInput.value?.click()
}

async function onBackupFile(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  if (!f) return
  backupBusy.value = true
  err.value = ''
  try {
    const text = await f.text()
    const data = JSON.parse(text)
    if (!data || typeof data !== 'object' || !data.prefs || typeof data.prefs !== 'object') throw new Error('不是有效的配置备份文件')
    if (!window.confirm('导入将用备份文件覆盖当前 qBittorrent 偏好（同名项）与界面外观设置，确定继续？')) {
      backupBusy.value = false
      return
    }
    const current = await api.getPreferences()
    const patch: Record<string, any> = {}
    for (const [k, v] of Object.entries<any>(data.prefs)) {
      if (k in current || k === 'scan_dirs' || k === 'web_ui_password') patch[k] = v
    }
    if (data.uiPrefs) importUiPrefs(data.uiPrefs)
    if (Object.keys(patch).length) await api.setPreferences(patch)
    await loadPrefs()
    await load()
    toast(`已导入 ${Object.keys(patch).length} 项偏好与界面外观设置`, 'ok')
  } catch (e: any) {
    err.value = e?.message || '导入失败（文件格式不正确）'
  } finally {
    backupBusy.value = false
  }
}

const allFields = computed<Field[]>(() => tabs.flatMap((t) => t.sections.flatMap((s) => s.fields)))
const curTab = computed(() => tabs.find((t) => t.key === tab.value) || tabs[0])

function fmtForField(f: Field, v: any): any {
  if (f.type === 'check') return !!v
  if (f.type === 'kb') return String(v && Number(v) > 0 ? Math.round(Number(v) / 1024) : 0)
  if (f.type === 'number') return v === undefined || v === null ? '' : String(v)
  if (f.type === 'select') return String(v ?? f.options?.[0]?.value ?? '')
  if (f.type === 'json') {
    try {
      return JSON.stringify(v && typeof v === 'object' ? v : {}, null, 2)
    } catch {
      return '{}'
    }
  }
  if (f.type === 'scan_dirs') return ''
  return v === undefined || v === null ? '' : String(v)
}

function resetForm() {
  const next: Record<string, any> = {}
  for (const f of allFields.value) next[f.key] = fmtForField(f, raw.value[f.key])
  form.value = next
}

/** 对不同版本的 qBittorrent 做缺省补齐：缺少的偏好键按类型给默认值，避免未修改的字段卡住校验或被误提交 */
function withDefaults(p: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { ...p }
  for (const f of allFields.value) {
    if (out[f.key] !== undefined) continue
    if (f.type === 'check') out[f.key] = false
    else if (f.type === 'select') out[f.key] = f.options?.[0]?.value ?? ''
    else if (f.type === 'number') out[f.key] = f.min === -1 ? -1 : f.min ?? 0
    else if (f.type === 'kb') out[f.key] = 0
    else if (f.type === 'json') out[f.key] = {}
    else out[f.key] = ''
  }
  return out
}

async function load() {
  loading.value = true
  err.value = ''
  try {
    const fetched = await api.getPreferences()
    // 记录当前 qBittorrent 实际支持的偏好键：旧版本缺少的项显示“当前版本不支持”并禁止修改/提交
    const keys = new Set(Object.keys(fetched || {}))
    keys.add('web_ui_password') // 出于安全 qB 不回传密码，但该键可写
    supportedKeys.value = keys
    raw.value = withDefaults(fetched)
    const sd: Record<string, any> = raw.value.scan_dirs && typeof raw.value.scan_dirs === 'object' ? raw.value.scan_dirs : {}
    scanRows.value = Object.entries(sd).map(([dir, v]) => ({
      dir,
      mode: v === 0 || v === '0' ? 'same' : v === 1 || v === '1' ? 'default' : 'custom',
      path: typeof v === 'string' && v !== '0' && v !== '1' ? v : '',
    }))
    resetForm()
  } catch (e: any) {
    err.value = e?.message || '读取选项失败'
  } finally {
    loading.value = false
  }
}

watch(
  () => dialogs.settings,
  (o) => {
    if (o) {
      tab.value = 'downloads'
      load()
    }
  },
  { immediate: true }
)

function close() {
  if (!busy.value) dialogs.settings = false
}

function validateField(f: Field): { ok: true; val: any } | { ok: false; msg: string } {
  const v = form.value[f.key]
  if (f.type === 'scan_dirs') return { ok: true, val: null }
  if (f.type === 'check') return { ok: true, val: !!v }
  if (f.type === 'kb') {
    const t = String(v).trim()
    if (!/^\d+$/.test(t)) return { ok: false, msg: `「${f.label}」请填非负整数（单位 KB/s，0 表示不限）` }
    return { ok: true, val: parseInt(t, 10) * 1024 }
  }
  if (f.type === 'number') {
    const t = String(v).trim()
    const re = f.allowFloat ? /^-?\d+(\.\d+)?$/ : /^-?\d+$/
    if (!re.test(t)) return { ok: false, msg: `「${f.label}」请填写数字` }
    const n = Number(t)
    // 随机端口开启时 qBittorrent 的 listen_port 返回 0，此时允许 0–65535；否则必须是 1–65535
    if (f.key === 'listen_port') {
      const lo = form.value.random_port ? 0 : 1
      if (n < lo || n > 65535) return { ok: false, msg: `「${f.label}」应为 ${lo}–65535` }
      return { ok: true, val: n }
    }
    if (f.min !== undefined && n < f.min) return { ok: false, msg: `「${f.label}」不能小于 ${f.min}` }
    if (f.max !== undefined && n > f.max) return { ok: false, msg: `「${f.label}」不能大于 ${f.max}` }
    return { ok: true, val: n }
  }
  if (f.type === 'select') {
    const t = String(v)
    return { ok: true, val: typeof raw.value[f.key] === 'number' ? Number(t) : t }
  }
  if (f.type === 'textarea') return { ok: true, val: String(v).replace(/\r/g, '') }
  if (f.type === 'json') {
    try {
      const parsed = JSON.parse(String(v || '{}'))
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, msg: `「${f.label}」需要是 JSON 对象` }
      return { ok: true, val: parsed }
    } catch {
      return { ok: false, msg: `「${f.label}」不是合法的 JSON` }
    }
  }
  return { ok: true, val: String(v).trim() }
}

async function save() {
  err.value = ''
  const patch: Record<string, any> = {}
  const vals: Record<string, any> = {}
  let bad: { msg: string; key: string } | null = null
  for (const f of allFields.value) {
    if (f.type === 'scan_dirs') continue
    if (!isSupported(f)) continue
    const r = validateField(f)
    if (!r.ok) {
      if (!bad) bad = { msg: r.msg, key: f.key }
      continue
    }
    vals[f.key] = r.val
    const origNorm = fmtForField(f, raw.value[f.key])
    const curNorm =
      f.type === 'check'
        ? !!r.val
        : f.type === 'kb'
          ? String(parseInt(String(form.value[f.key]).trim(), 10))
          : String(form.value[f.key]).trim()
    if (curNorm !== String(origNorm).trim()) patch[f.key] = r.val
  }
  if (bad) {
    err.value = bad.msg
    const owner = tabs.find((t) => t.sections.some((s) => s.fields.some((f) => f.key === bad!.key)))
    if (owner) tab.value = owner.key
    return
  }
  // ---- qBittorrent 5.1.2 的隐式依赖：开关与数值、时与分、随机端口与监听端口必须成组提交 ----
  const enabledPairs: [string, string][] = [
    ['max_ratio_enabled', 'max_ratio'],
    ['max_seeding_time_enabled', 'max_seeding_time'],
    ['max_inactive_seeding_time_enabled', 'max_inactive_seeding_time'],
  ]
  for (const [ek, vk] of enabledPairs) {
    if (ek in patch) patch[vk] = vals[vk]
  }
  const schedKeys = ['schedule_from_hour', 'schedule_from_min', 'schedule_to_hour', 'schedule_to_min']
  if (schedKeys.some((k) => k in patch)) {
    for (const k of schedKeys) patch[k] = vals[k]
  }
  if ('random_port' in patch) {
    if (patch.random_port === true) {
      // 开启随机端口：qBittorrent 会把 listen_port 置 0，一并提交避免旧端口残留
      patch.listen_port = 0
    } else {
      // 关闭随机端口时必须同时给出有效监听端口，否则后端无法恢复固定端口
      if (!vals.listen_port || vals.listen_port < 1) {
        err.value = '关闭随机端口时，请填写有效的监听端口（1–65535）后再保存'
        tab.value = 'connection'
        return
      }
      patch.listen_port = vals.listen_port
    }
  }
  // 监视文件夹：可视化编辑结果转成 qBittorrent 要求的对象（0=监视目录本身，1=默认保存路径，字符串=指定路径）
  const scanObj: Record<string, any> = {}
  for (const row of scanRows.value) {
    const dir = row.dir.trim()
    if (!dir) continue
    if (dir in scanObj) {
      err.value = `监视文件夹重复：${dir}`
      tab.value = 'downloads'
      return
    }
    if (row.mode === 'custom') {
      const p = row.path.trim()
      if (!p) {
        err.value = `监视文件夹「${dir}」选择了指定路径但未填写路径`
        tab.value = 'downloads'
        return
      }
      scanObj[dir] = p
    } else {
      scanObj[dir] = row.mode === 'same' ? 0 : 1
    }
  }
  const canonObj = (o: any) => JSON.stringify(Object.keys(o || {}).sort().map((k) => [k, (o || {})[k]]))
  if (canonObj(scanObj) !== canonObj(raw.value.scan_dirs || {})) patch.scan_dirs = scanObj
  if ('save_path' in patch && !String(patch.save_path).trim()) {
    err.value = '默认保存路径不能为空'
    tab.value = 'downloads'
    return
  }
  if ('temp_path_enabled' in patch || 'temp_path' in patch) {
    const enabled = 'temp_path_enabled' in patch ? patch.temp_path_enabled : !!raw.value.temp_path_enabled
    const tp = 'temp_path' in patch ? patch.temp_path : String(raw.value.temp_path || '')
    if (enabled && !String(tp).trim()) {
      err.value = '启用了临时目录后，临时目录不能为空'
      tab.value = 'downloads'
      return
    }
  }
  if ('proxy_auth_enabled' in patch && patch.proxy_auth_enabled && 'proxy_password' in patch === false) {
    // 不强制，qBittorrent 允许空密码
  }
  if (!Object.keys(patch).length) {
    toast('没有修改任何选项', 'info')
    dialogs.settings = false
    return
  }
  busy.value = true
  try {
    await api.setPreferences(patch)
    await loadPrefs()
    toast('选项已保存', 'ok')
    busy.value = false
    dialogs.settings = false
  } catch (e: any) {
    busy.value = false
    err.value = e?.message || '保存失败'
  }
}
</script>

<template>
  <div v-if="dialogs.settings" class="modal-scrim align-bottom" @click.self="close">
    <form class="modal settings-modal" role="dialog" aria-modal="true" aria-label="选项" @submit.prevent="save">
      <div class="sheet-grab"></div>
      <div class="info-head">
        <h3 style="margin: 0">选项</h3>
        <button type="button" class="icon-btn" aria-label="关闭" @click="close">
          <Icon name="close" :size="16" />
        </button>
      </div>
      <div class="d-tabs opt-tabs" role="tablist">
        <button v-for="t in tabs" :key="t.key" type="button" class="d-tab" :class="{ on: tab === t.key }" role="tab" @click="tab = t.key">{{ t.label }}</button>
      </div>

      <div v-if="loading" class="d-skel">正在读取选项…</div>
      <div v-else class="opt-body">
        <template v-for="sec in curTab.sections" :key="sec.title">
          <div class="speed-sec-title">{{ sec.title }}</div>
          <div class="opt-grid">
            <template v-for="f in sec.fields" :key="f.key">
              <label v-if="f.type === 'check'" class="check opt-check" :class="{ span2: f.span2, unsupported: !isSupported(f) }">
                <input v-model="form[f.key]" type="checkbox" :disabled="!isSupported(f)" />
                <span>{{ f.label }}<span v-if="!isSupported(f)" class="opt-na">当前版本不支持</span></span>
              </label>
              <div v-else class="field opt-field" :class="{ span2: f.span2, unsupported: !isSupported(f) }">
                <label :for="'st-' + f.key">{{ f.label }}<span v-if="!isSupported(f)" class="opt-na">当前版本不支持</span></label>
                <select v-if="f.type === 'select'" :id="'st-' + f.key" v-model="form[f.key]" class="inp" :disabled="!isSupported(f)">
                  <option v-for="o in f.options" :key="o.value" :value="String(o.value)">{{ o.label }}</option>
                </select>
                <div v-else-if="f.type === 'scan_dirs'" class="scan-list">
                  <template v-if="isSupported(f)">
                  <div v-if="!scanRows.length" class="d-skel" style="padding: 6px 0">未配置监视文件夹</div>
                  <div v-for="(r, i) in scanRows" :key="i" class="scan-row">
                    <input v-model="r.dir" class="inp" placeholder="监视目录（服务器绝对路径，如 D://Downloads//incoming）" spellcheck="false" />
                    <select v-model="r.mode" class="mini-select">
                      <option value="same">保存到监视目录</option>
                      <option value="default">保存到默认保存路径</option>
                      <option value="custom">保存到指定路径…</option>
                    </select>
                    <input v-if="r.mode === 'custom'" v-model="r.path" class="inp" placeholder="保存路径" spellcheck="false" />
                    <button type="button" class="pill-btn sm danger" @click="scanRows.splice(i, 1)">移除</button>
                  </div>
                  <button type="button" class="pill-btn sm" style="width: fit-content" @click="scanRows.push({ dir: '', mode: 'same', path: '' })">添加监视文件夹</button>
                  </template>
                </div>
                <textarea v-else-if="f.type === 'textarea' || f.type === 'json'" :id="'st-' + f.key" v-model="form[f.key]" class="inp" :rows="f.type === 'json' ? 5 : 3" spellcheck="false" :disabled="!isSupported(f)" />
                <div v-else-if="f.type === 'kb' || (f.type === 'number' && f.unit)" class="unit-inp">
                  <input :id="'st-' + f.key" v-model="form[f.key]" class="inp" inputmode="decimal" autocomplete="off" :disabled="!isSupported(f)" />
                  <span>{{ f.unit || 'KB/s' }}</span>
                </div>
                <input v-else-if="f.type === 'password'" :id="'st-' + f.key" v-model="form[f.key]" type="password" class="inp" autocomplete="new-password" :disabled="!isSupported(f)" />
                <input v-else :id="'st-' + f.key" v-model="form[f.key]" class="inp" :inputmode="f.type === 'number' ? 'numeric' : 'text'" spellcheck="false" autocomplete="off" :disabled="!isSupported(f)" />
              </div>
            </template>
          </div>
        </template>
      </div>

      <div class="settings-backup">
        <button type="button" class="pill-btn sm" :disabled="backupBusy || loading" @click="exportConfig">导出全部配置</button>
        <button type="button" class="pill-btn sm" :disabled="backupBusy || loading" @click="pickBackup">导入配置…</button>
        <input ref="backupInput" type="file" accept="application/json,.json" style="display: none" @change="onBackupFile" />
        <span class="muted small">包含全部 qBittorrent 偏好与界面外观（主题/密度/动效），导入会覆盖同名项</span>
      </div>
      <div v-if="err" class="login-err" role="alert">{{ err }}</div>
      <div class="modal-foot">
        <button type="button" class="btn ghost" :disabled="busy" @click="close">取消</button>
        <button type="submit" class="btn primary" :disabled="busy || loading">{{ busy ? '保存中…' : '保存' }}</button>
      </div>
    </form>
  </div>
</template>
