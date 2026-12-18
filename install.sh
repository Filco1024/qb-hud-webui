#!/usr/bin/env bash
# qb-hud-webui installer: deploy a static WebUI build from a GitHub repository
# onto an existing qBittorrent 5.x installation (bare-metal / systemd).
#
# Usage:
#   sudo bash install.sh <repo> [options]
#   sudo bash install.sh --rollback
#
# This script only touches:
#   <WebUI RootFolder>/public            (the alternative WebUI files)
#   WebUI\AlternativeUIEnabled / RootFolder keys in qBittorrent.conf
#   the qBittorrent systemd service       (stop/start to apply and verify)
# Everything else in qBittorrent is left unchanged.
set -euo pipefail

SCRIPT_VERSION="1.0.0"
STATE_DIR="${QB_WEBUI_STATE_DIR:-/var/lib/qb-webui-deploy}"
DEFAULT_ROOT="/opt/qbittorrent-webui"
API_PORT_FALLBACK="8080"

DRY_RUN=0
NO_RESTART=0
ROLLBACK=0
FORCE=0
ASSUME_YES=0
SRC=""
REPO_REF=""
REPO_PATH=""
OPT_USER=""
OPT_CONFIG=""
OPT_ROOT=""
OPT_PORT=""

die() { printf '错误：%s\n' "$*" >&2; exit 1; }
warn() { printf '警告：%s\n' "$*" >&2; }
info() { printf '==> %s\n' "$*"; }

usage() {
  cat <<'EOF'
用法：
  sudo bash install.sh <仓库地址> [选项]
  sudo bash install.sh --rollback

仓库地址支持：
  owner/repo
  owner/repo@<分支|tag|commit>
  https://github.com/owner/repo
  https://github.com/owner/repo/tree/<分支|tag>/<仓库内目录>
  https://.../xxx.tar.gz             （直接压缩包，必须 https）

选项：
  --ref <分支|tag|commit>   指定版本（默认自动尝试 main，再试 master）
  --path <仓库内目录>        静态文件所在目录；默认自动查找
                             release/public、public、dist、仓库根目录
  --user <qB 运行用户>       多个 qbittorrent-nox@<user> 实例时用于选择
  --config <路径>            直接指定 qBittorrent.conf（Docker/非 systemd 用）
  --root-folder <目录>       覆盖 WebUI\RootFolder（默认沿用配置里的值，
                             未设置则用 /opt/qbittorrent-webui）
  --port <端口>              覆盖验收用的 WebUI 端口（默认读配置，缺省 8080）
  --no-restart               不停止/启动 systemd 服务，也不做在线验收
  --dry-run                  只下载、校验并打印将做的改动，不写任何文件
  --yes                      跳过执行前的风险提示确认（非交互自动化用）
  --force                    跳过 qBittorrent 主版本检查（不推荐）
  -h, --help                 显示本帮助

示例：
  sudo bash install.sh Filco1024/qb-hud-webui
  sudo bash install.sh https://github.com/Filco1024/qb-hud-webui --dry-run
  sudo bash install.sh owner/repo@v1.2.0 --path dist
  sudo bash install.sh --rollback

说明：
  - 仅支持 qBittorrent 5.x 的替代 WebUI 目录规则（<RootFolder>/public/）。
  - Docker 内的 qBittorrent 无法通过本脚本自动改配置，请用 --config 和
    --root-folder 指定宿主机路径并加 --no-restart，再自行挂载/重启容器。
  - 脚本会联网下载指定仓库并安装其静态文件；请只使用你信任的仓库，优先用
    固定 tag 或 commit，避免直接跟随可变分支。
  - 正式安装前会打印风险提示并要求确认；--yes 可跳过，--dry-run 与 --rollback
    不打断。免责条款见仓库 LICENSE 与 README「项目性质与免责声明」。
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --dry-run) DRY_RUN=1 ;;
    --no-restart) NO_RESTART=1 ;;
    --rollback) ROLLBACK=1 ;;
    --force) FORCE=1 ;;
    --yes) ASSUME_YES=1 ;;
    --ref) [ "$#" -ge 2 ] || die "--ref 需要一个值"; REPO_REF="$2"; shift ;;
    --ref=*) REPO_REF="${1#*=}" ;;
    --path) [ "$#" -ge 2 ] || die "--path 需要一个值"; REPO_PATH="$2"; shift ;;
    --path=*) REPO_PATH="${1#*=}" ;;
    --user) [ "$#" -ge 2 ] || die "--user 需要一个值"; OPT_USER="$2"; shift ;;
    --user=*) OPT_USER="${1#*=}" ;;
    --config) [ "$#" -ge 2 ] || die "--config 需要一个值"; OPT_CONFIG="$2"; shift ;;
    --config=*) OPT_CONFIG="${1#*=}" ;;
    --root-folder) [ "$#" -ge 2 ] || die "--root-folder 需要一个值"; OPT_ROOT="$2"; shift ;;
    --root-folder=*) OPT_ROOT="${1#*=}" ;;
    --port) [ "$#" -ge 2 ] || die "--port 需要一个值"; OPT_PORT="$2"; shift ;;
    --port=*) OPT_PORT="${1#*=}" ;;
    -*) die "未知参数：$1（--help 查看用法）" ;;
    *) [ -z "$SRC" ] || die "多余参数：$1"; SRC="$1" ;;
  esac
  shift
done

# ---------- helpers ----------
get_conf() { # get_conf <file> <key>
  local file="$1" key="$2"
  KEY="$key" awk '
    BEGIN { k = ENVIRON["KEY"]; sec = "" }
    {
      line = $0
      sub(/\r$/, "", line)
      if (line ~ /^[ \t]*\[/) { sec = line; gsub(/^[ \t]+|[ \t]+$/, "", sec); next }
      if (sec == "[Preferences]" && index(line, k) == 1) {
        rest = substr(line, length(k) + 1)
        if (rest ~ /^[ \t]*=/) {
          v = substr(rest, index(rest, "=") + 1)
          gsub(/^[ \t]+|[ \t]+$/, "", v)
          gsub(/^"|"$/, "", v)
          print v
          exit
        }
      }
    }
  ' "$file"
}

set_conf() { # set_conf <file> <key> <value>  (preserves owner & mode)
  local file="$1" key="$2" val="$3" tmp
  tmp="$(mktemp "${TMPDIR:-/tmp}/qbconf.XXXXXX")"
  KEY="$key" VAL="$val" awk '
    BEGIN { k = ENVIRON["KEY"]; v = ENVIRON["VAL"]; done = 0; sec = ""; haspref = 0 }
    {
      line = $0
      sub(/\r$/, "", line)
      if (line ~ /^[ \t]*\[/) {
        if (sec == "[Preferences]" && !done) { print k "=" v; done = 1 }
        sec = line; gsub(/^[ \t]+|[ \t]+$/, "", sec)
        if (sec == "[Preferences]") haspref = 1
        print line
        next
      }
      if (sec == "[Preferences]" && index(line, k) == 1) {
        rest = substr(line, length(k) + 1)
        if (rest ~ /^[ \t]*=/) {
          if (!done) { print k "=" v; done = 1 }
          next
        }
      }
      print line
    }
    END {
      if (sec == "[Preferences]" && !done) { print k "=" v; done = 1 }
      if (!haspref) { print ""; print "[Preferences]"; print k "=" v }
    }
  ' "$file" > "$tmp" || { rm -f "$tmp"; return 1; }
  if [ -e "$file" ]; then
    chown --reference="$file" "$tmp" 2>/dev/null || true
    chmod --reference="$file" "$tmp" 2>/dev/null || true
  fi
  mv "$tmp" "$file"
}

svc_is_active() { [ -n "${SERVICE:-}" ] && systemctl is-active --quiet "$SERVICE" 2>/dev/null; }

verify_http() { # uses JS_REF / CSS_REF / PORT / WORK
  local i code
  for i in $(seq 1 25); do
    code="$(curl -s -o "$WORK/page.html" -w '%{http_code}' --max-time 3 -H 'Cache-Control: no-cache' "http://127.0.0.1:${PORT}/" 2>/dev/null || true)"
    if [ "$code" = "200" ] && grep -qF "$JS_BASE" "$WORK/page.html" 2>/dev/null && grep -qF "$CSS_BASE" "$WORK/page.html" 2>/dev/null; then
      local cj cc
      cj="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:${PORT}/${JS_REF}" 2>/dev/null || true)"
      cc="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:${PORT}/${CSS_REF}" 2>/dev/null || true)"
      [ "$cj" = "200" ] && [ "$cc" = "200" ] && return 0
    fi
    sleep 1
  done
  return 1
}

# ---------- rollback mode ----------
if [ "$ROLLBACK" -eq 1 ]; then
  [ "$(id -u)" -eq 0 ] || die "--rollback 需要 root 权限（请用 sudo）"
  [ -f "$STATE_DIR/last.env" ] || die "没有找到安装记录（$STATE_DIR/last.env），无法回滚"
  # shellcheck disable=SC1090
  . "$STATE_DIR/last.env"
  [ -n "${ROOT_FOLDER:-}" ] && [ -n "${CONFIG:-}" ] || die "安装记录不完整：$STATE_DIR/last.env"
  [ -f "${BACKUP_DIR:-}/qBittorrent.conf" ] || die "找不到配置备份：${BACKUP_DIR:-?}/qBittorrent.conf"
  WAS_ACTIVE=0
  if [ -n "${SERVICE:-}" ] && systemctl is-active --quiet "$SERVICE" 2>/dev/null; then WAS_ACTIVE=1; fi
  if [ "$WAS_ACTIVE" -eq 1 ] && [ "$NO_RESTART" -eq 0 ]; then systemctl stop "$SERVICE"; fi
  if [ -d "$ROOT_FOLDER/public-prev" ]; then
    rm -rf "$ROOT_FOLDER/public-failed"
    [ -d "$ROOT_FOLDER/public" ] && mv "$ROOT_FOLDER/public" "$ROOT_FOLDER/public-failed"
    mv "$ROOT_FOLDER/public-prev" "$ROOT_FOLDER/public"
    info "已恢复上一版 public（当前版本移至 public-failed）"
  else
    rm -rf "$ROOT_FOLDER/public"
    info "首次安装时没有旧版 public，已移除当前 public"
  fi
  cp -a "$BACKUP_DIR/qBittorrent.conf" "$CONFIG"
  info "已恢复安装前的 qBittorrent.conf"
  if [ "$WAS_ACTIVE" -eq 1 ] && [ "$NO_RESTART" -eq 0 ]; then
    systemctl start "$SERVICE"
    info "已重启服务：$SERVICE"
  elif [ "$WAS_ACTIVE" -eq 1 ]; then
    warn "已加 --no-restart：请手动重启 $SERVICE 使回滚生效"
  fi
  rm -f "$STATE_DIR/last.env"
  info "回滚完成"
  exit 0
fi

[ -n "$SRC" ] || { usage >&2; die "缺少仓库地址"; }
if [ "$DRY_RUN" -eq 0 ] && [ "$ROLLBACK" -eq 0 ] && [ "$(id -u)" -ne 0 ]; then die "安装需要 root 权限，请使用 sudo 运行（仅 --dry-run 可不加）"; fi
if [ -n "$OPT_PORT" ] && ! [[ "$OPT_PORT" =~ ^[0-9]+$ ]]; then die "--port 必须是数字"; fi

# ---------- parse repository source ----------
OWNER=""; REPO=""; TARBALL_URL=""
URL_PATH=""
case "$SRC" in
  http://*|https://*)
    u="${SRC/http:\/\//https://}"
    if [[ "$u" =~ ^https://github\.com/([^/]+)/([^/]+)/tree/([^/]+)(/(.*))?$ ]]; then
      OWNER="${BASH_REMATCH[1]}"; REPO="${BASH_REMATCH[2]}"
      [ -n "$REPO_REF" ] || REPO_REF="${BASH_REMATCH[3]}"
      URL_PATH="${BASH_REMATCH[5]:-}"
    elif [[ "$u" =~ ^https://github\.com/([^/]+)/([^/]+?)(\.git)?/?$ ]]; then
      OWNER="${BASH_REMATCH[1]}"; REPO="${BASH_REMATCH[2]}"
    elif [[ "$u" =~ ^https://.+\.(tar\.gz|tgz)$ ]]; then
      TARBALL_URL="$u"
    else
      die "无法识别的仓库地址：$SRC"
    fi
    ;;
  *)
    if [[ "$SRC" =~ ^([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)@(.+)$ ]]; then
      OWNER="${BASH_REMATCH[1]}"; REPO="${BASH_REMATCH[2]}"
      [ -n "$REPO_REF" ] || REPO_REF="${BASH_REMATCH[3]}"
    elif [[ "$SRC" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]; then
      OWNER="${SRC%%/*}"; REPO="${SRC#*/}"
    else
      die "无法识别的仓库地址：$SRC（示例：owner/repo 或 https://github.com/owner/repo）"
    fi
    ;;
esac
if [ -z "$TARBALL_URL" ] && { [ -z "$OWNER" ] || [ -z "$REPO" ]; }; then die "无法解析仓库：$SRC"; fi
if [ -n "$URL_PATH" ] && [ -z "$REPO_PATH" ]; then REPO_PATH="$URL_PATH"; fi
REPO_PATH="${REPO_PATH#./}"; REPO_PATH="${REPO_PATH%/}"
case "/$REPO_PATH/" in
  */../*|*/./*) die "--path 不能包含 . 或 .." ;;
esac

# ---------- detect qBittorrent instance ----------
SERVICE=""; SERVICE_USER=""; CONFIG=""
if [ -n "$OPT_CONFIG" ]; then
  [ -f "$OPT_CONFIG" ] || die "配置文件不存在：$OPT_CONFIG"
  CONFIG="$OPT_CONFIG"
  if [ -n "$OPT_USER" ]; then SERVICE_USER="$OPT_USER"; fi
else
  command -v systemctl >/dev/null 2>&1 || die "未找到 systemctl，无法自动发现 qBittorrent；请用 --config <路径> 指定 qBittorrent.conf，Docker 场景再加 --root-folder 与 --no-restart"
  mapfile -t UNITS < <(
    {
      systemctl list-units --type=service --all --no-legend 'qbittorrent*' 2>/dev/null | awk '{print $1}'
      systemctl list-unit-files --type=service --no-legend 'qbittorrent*' 2>/dev/null | awk '{print $1}'
    } | grep -E '^qbittorrent(-nox)?(@[^/]+)?\.service$' | grep -v '@\.service$' | sort -u || true
  )
  if [ "${#UNITS[@]}" -eq 0 ]; then
    die "未发现 qbittorrent systemd 服务（qbittorrent-nox@<user>.service 或 qbittorrent-nox.service）。Docker 或非 systemd 安装请用 --config <qBittorrent.conf> --root-folder <目录> --no-restart，再自行重启 qB。"
  fi
  C_UNIT=(); C_USER=(); C_CONF=()
  for u in "${UNITS[@]}"; do
    if [[ "$u" =~ ^qbittorrent-nox@(.+)\.service$ ]]; then
      usr="${BASH_REMATCH[1]}"
    else
      usr="$(systemctl show -p User --value "$u" 2>/dev/null || true)"
      if [ -z "$usr" ] && systemctl is-active --quiet "$u" 2>/dev/null; then
        pid="$(systemctl show -p MainPID --value "$u" 2>/dev/null || true)"
        [ -n "$pid" ] && usr="$(ps -o user= -p "$pid" 2>/dev/null | tr -d ' ' || true)"
      fi
    fi
    [ -n "$usr" ] || continue
    if [ -n "$OPT_USER" ] && [ "$usr" != "$OPT_USER" ]; then continue; fi
    home="$(getent passwd "$usr" 2>/dev/null | cut -d: -f6 || true)"
    [ -n "$home" ] || { [ "$usr" = "root" ] && home="/root"; }
    [ -n "$home" ] || continue
    conf="$home/.config/qBittorrent/qBittorrent.conf"
    [ -f "$conf" ] || continue
    C_UNIT+=("$u"); C_USER+=("$usr"); C_CONF+=("$conf")
  done
  if [ "${#C_UNIT[@]}" -eq 0 ]; then
    die "找到了 qBittorrent 服务，但没找到对应的配置文件（~/.config/qBittorrent/qBittorrent.conf）。请用 --config <路径> 指定。"
  fi
  # 去重（同一配置只对应一个服务）
  if [ "${#C_UNIT[@]}" -gt 1 ]; then
    # 多个不同用户但同一配置文件不存在；若配置全都相同才继续
    first="${C_CONF[0]}"; same=1
    for cf in "${C_CONF[@]}"; do [ "$cf" = "$first" ] || same=0; done
    if [ "$same" -ne 1 ]; then
      printf '发现多个 qBittorrent 实例：\n' >&2
      for i in "${!C_UNIT[@]}"; do printf '  - %s  (用户 %s, 配置 %s)\n' "${C_UNIT[$i]}" "${C_USER[$i]}" "${C_CONF[$i]}" >&2; done
      die "请用 --user <用户> 或 --config <路径> 指定要部署的实例"
    fi
  fi
  SERVICE="${C_UNIT[0]}"; SERVICE_USER="${C_USER[0]}"; CONFIG="${C_CONF[0]}"
fi

# qBittorrent major version check (best effort: only if the binary is visible)
QB_VER=""; QB_MAJOR=""
for bin in "$(command -v qbittorrent-nox 2>/dev/null || true)" /usr/bin/qbittorrent-nox /usr/local/bin/qbittorrent-nox; do
  if [ -n "$bin" ] && [ -x "$bin" ]; then
    QB_VER="$("$bin" --version 2>/dev/null | head -n 1 || true)"
    [ -n "$QB_VER" ] && break
  fi
done
if [ -n "$QB_VER" ]; then
  QB_MAJOR="$(printf '%s' "$QB_VER" | sed -nE 's/.*[vV]([0-9]+)\..*/\1/p')"
  if [ -n "$QB_MAJOR" ] && [ "$QB_MAJOR" -lt 5 ] 2>/dev/null; then
    if [ "$FORCE" -eq 1 ]; then
      warn "检测到 qBittorrent $QB_VER（低于 5.x），替代 WebUI 的 public/ 目录规则可能不适用；因指定了 --force 继续"
    else
      die "检测到 qBittorrent $QB_VER，低于 5.x。替代 WebUI 目录规则不保证适用，已停止（确要继续可加 --force）"
    fi
  fi
fi

# Root folder & port
CFG_ROOT="$(get_conf "$CONFIG" 'WebUI\RootFolder' || true)"
ROOT_FOLDER="${OPT_ROOT:-${CFG_ROOT:-$DEFAULT_ROOT}}"
ROOT_FOLDER="${ROOT_FOLDER%/}"
[[ "$ROOT_FOLDER" == /* ]] || die "RootFolder 必须是绝对路径：$ROOT_FOLDER"
case "$ROOT_FOLDER" in
  ""|"/"|"/home"|"/usr"|"/etc"|"/var"|"/opt"|"/root") die "RootFolder 过于宽泛或危险，已拒绝：$ROOT_FOLDER" ;;
esac
PORT="$(get_conf "$CONFIG" 'WebUI\Port' || true)"; PORT="${PORT:-$API_PORT_FALLBACK}"
[ -n "$OPT_PORT" ] && PORT="$OPT_PORT"
[[ "$PORT" =~ ^[0-9]+$ ]] || die "端口无效：$PORT"
PUBDIR="$ROOT_FOLDER/public"

# ---------- download repository ----------
WORK="$(mktemp -d "${TMPDIR:-/tmp}/qb-webui-install.XXXXXX")"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

TGZ="$WORK/src.tgz"
fetch() { # fetch <url> <out>
  if [ -n "${GITHUB_TOKEN:-}" ]; then
    curl -fsSL --retry 2 --connect-timeout 15 --max-time 180 -H "Authorization: Bearer ${GITHUB_TOKEN}" -o "$2" "$1"
  else
    curl -fsSL --retry 2 --connect-timeout 15 --max-time 180 -o "$2" "$1"
  fi
}

if [ -n "$TARBALL_URL" ]; then
  info "下载压缩包：$TARBALL_URL"
  fetch "$TARBALL_URL" "$TGZ" || die "压缩包下载失败"
  SOURCE_LABEL="$TARBALL_URL"
else
  if [ -n "$REPO_REF" ]; then
    info "从 GitHub 下载：$OWNER/$REPO @ $REPO_REF"
    fetch "https://codeload.github.com/$OWNER/$REPO/tar.gz/$REPO_REF" "$TGZ" || die "下载失败：$OWNER/$REPO @ $REPO_REF（检查仓库地址、分支/tag、网络；私有仓库请设置 GITHUB_TOKEN）"
  else
    info "从 GitHub 下载：$OWNER/$REPO（自动尝试 main / master）"
    for cand in main master; do
      if fetch "https://codeload.github.com/$OWNER/$REPO/tar.gz/$cand" "$TGZ" 2>/dev/null; then REPO_REF="$cand"; break; fi
      rm -f "$TGZ"
    done
    [ -n "$REPO_REF" ] || die "下载失败：$OWNER/$REPO（main、master 均不可用；请用 --ref 指定分支/tag/commit）"
  fi
  SOURCE_LABEL="https://github.com/$OWNER/$REPO @ $REPO_REF"
fi

# ---------- validate archive ----------
gzip -t "$TGZ" 2>/dev/null || die "下载内容不是有效的 tar.gz 压缩包"
if tar -tvzf "$TGZ" | awk '{print substr($1,1,1)}' | grep -qvE '^[-d]$'; then
  die "压缩包内含符号链接、硬链接或设备文件，已拒绝安装"
fi
if tar -tzf "$TGZ" | grep -qE '(^/|(^|/)\.\.(/|$))'; then
  die "压缩包内含绝对路径或 .. 路径，已拒绝安装"
fi
mkdir -p "$WORK/src"
tar -xzf "$TGZ" -C "$WORK/src" --no-same-owner --no-same-permissions || die "压缩包解压失败"
SZ_MB="$(du -sm "$WORK/src" | awk '{print $1}')"
[ "${SZ_MB:-0}" -le 512 ] || die "压缩包解压后超过 512MB（${SZ_MB}MB），已拒绝安装"
if find "$WORK/src" -type l | grep -q .; then die "解压后发现符号链接，已拒绝安装"; fi

mapfile -t TOP < <(find "$WORK/src" -mindepth 1 -maxdepth 1 -type d)
if [ "${#TOP[@]}" -eq 1 ] && [ -z "$(find "$WORK/src" -mindepth 1 -maxdepth 1 -type f | head -n 1)" ]; then
  BASE="${TOP[0]}"
else
  BASE="$WORK/src"
fi

# ---------- locate static build inside repository ----------
PUB=""
if [ -n "$REPO_PATH" ]; then
  [ -d "$BASE/$REPO_PATH" ] || die "仓库内不存在目录：$REPO_PATH"
  PUB="$BASE/$REPO_PATH"
else
  for rel in "release/public" "public" "dist" ""; do
    d="$BASE${rel:+/$rel}"
    if [ -f "$d/index.html" ]; then PUB="$d"; break; fi
  done
  [ -n "$PUB" ] || die "仓库里没有找到含 index.html 的目录（尝试了 release/public、public、dist、根目录）；可用 --path 指定"
fi
[ -f "$PUB/index.html" ] || die "静态目录缺少 index.html：$PUB"
if find "$PUB" -type l | grep -q .; then die "静态目录内含符号链接，已拒绝安装"; fi

# referenced local files in index.html must exist; require at least one local JS and CSS
JS_REF="$(grep -oE 'src="\./[^"]+\.js"' "$PUB/index.html" | head -n 1 | sed -E 's/^src="\.\/(.*)"$/\1/' || true)"
CSS_REF="$(grep -oE 'href="\./[^"]+\.css"' "$PUB/index.html" | head -n 1 | sed -E 's/^href="\.\/(.*)"$/\1/' || true)"
[ -n "$JS_REF" ] || die "index.html 未引用本地 ./...js（不像静态构建产物）；可用 --path 指向正确的构建目录（如 dist 或 release/public）"
[ -n "$CSS_REF" ] || die "index.html 未引用本地 ./...css；可用 --path 指定构建目录"
[ -f "$PUB/$JS_REF" ] || die "index.html 引用的 JS 不存在：$JS_REF"
[ -f "$PUB/$CSS_REF" ] || die "index.html 引用的 CSS 不存在：$CSS_REF"
while IFS= read -r ref; do
  [ -n "$ref" ] || continue
  case "$ref" in *"://"*|"#"*|"data:"*|"mailto:"*) continue ;; esac
  [ -f "$PUB/$ref" ] || die "index.html 引用的本地文件不存在：$ref"
done < <(grep -oE '(src|href)="\./[^"]+"' "$PUB/index.html" | sed -E 's/^[^=]+="\.\/(.*)"$/\1/' | sort -u)
if grep -qE '(src|href)="https?://' "$PUB/index.html"; then
  warn "index.html 引用了外部 http(s) 资源，页面会请求第三方；请确认来源可信"
fi
JS_BASE="$(basename "$JS_REF")"; CSS_BASE="$(basename "$CSS_REF")"
IDX_SHA="$(sha256sum "$PUB/index.html" | awk '{print $1}')"
FILE_COUNT="$(find "$PUB" -type f | wc -l | tr -d ' ')"

# ---------- summary / dry-run ----------
info "安装脚本版本：$SCRIPT_VERSION"
info "来源：$SOURCE_LABEL"
info "静态目录：${PUB#"$WORK/src"/}（$FILE_COUNT 个文件）"
info "index.html sha256：$IDX_SHA"
info "入口资源：$JS_REF / $CSS_REF"
[ -n "$QB_VER" ] && info "检测到 qBittorrent：$QB_VER"
info "qB 配置：$CONFIG"
if [ -n "$SERVICE" ]; then info "qB 服务：$SERVICE（用户 ${SERVICE_USER:-?}）"; else info "qB 服务：未托管（使用 --config 指定，需手动重启使其生效）"; fi
info "RootFolder：$ROOT_FOLDER → 安装到 $PUBDIR"
info "WebUI 端口：$PORT"
info "将设置：WebUI\\AlternativeUIEnabled=true、WebUI\\RootFolder=$ROOT_FOLDER"
if [ "$DRY_RUN" -eq 1 ]; then
  info "dry-run：以上只是检查结果，未写入任何文件、未改配置、未重启服务"
  exit 0
fi

# ---------- risk acknowledgement ----------
if [ "$ASSUME_YES" -eq 0 ]; then
  cat >&2 <<'EOF'
风险提示：本次安装将以 root 权限改动本机配置与服务。
  - 会修改 qBittorrent.conf 的 WebUI\AlternativeUIEnabled 与 RootFolder，
    替换 <RootFolder>/public/，并停止/启动 qBittorrent 服务。
  - 可能造成服务中断、配置或任务数据损坏；请先运行 --dry-run，自行备份
    qBittorrent.conf、现有 WebUI 目录与重要数据，并确认 --rollback 可用。
  - 替代 WebUI 与 qBittorrent 同源并持有登录会话，页面内操作直接作用于真实任务。
  - 本项目按“现状”提供，不作任何明示或默示担保，作者不对使用后果承担责任；
    详见 LICENSE 与 README「项目性质与免责声明」。
  - 本提示不排除依法不得以约定免除的责任。
EOF
  if [ -t 0 ]; then
    printf '已阅读并接受以上内容请输入 yes：' >&2
    read -r ACK || ACK=""
  elif [ -r /dev/tty ] && [ -w /dev/tty ] && ( : > /dev/tty ) 2>/dev/null; then
    printf '已阅读并接受以上内容请输入 yes：' > /dev/tty
    read -r ACK < /dev/tty 2>/dev/null || ACK=""
  else
    die "非交互环境需显式加 --yes 表示已阅读并接受风险提示（未写入任何文件）"
  fi
  [ "$ACK" = "yes" ] || die "未确认，已中止（未写入任何文件）；加 --yes 可跳过确认"
fi

# ---------- deploy ----------
mkdir -p "$STATE_DIR"; chmod 700 "$STATE_DIR" 2>/dev/null || true
STAMP="$(date +%Y%m%d-%H%M%S)"
BK="$STATE_DIR/backup-$STAMP"
mkdir -p "$BK"
chmod 700 "$BK" 2>/dev/null || true
cp -a "$CONFIG" "$BK/qBittorrent.conf"

mkdir -p "$ROOT_FOLDER"
NEW="$ROOT_FOLDER/public-new"
PREV="$ROOT_FOLDER/public-prev"
rm -rf "$NEW"
mkdir -p "$NEW"
cp -a "$PUB/." "$NEW/"
chown -R root:root "$NEW"
chmod -R u=rwX,go=rX "$NEW"

WAS_ACTIVE=0
STOPPED=0
if svc_is_active; then WAS_ACTIVE=1; fi

rollback_restore() {
  rm -rf "$PUBDIR" 2>/dev/null || true
  if [ -d "$PREV" ]; then mv "$PREV" "$PUBDIR" 2>/dev/null || true; fi
  cp -a "$BK/qBittorrent.conf" "$CONFIG" 2>/dev/null || true
  if [ "$STOPPED" -eq 1 ] && [ -n "$SERVICE" ]; then systemctl start "$SERVICE" 2>/dev/null || true; fi
  rm -rf "$NEW" 2>/dev/null || true
}

if [ "$WAS_ACTIVE" -eq 1 ] && [ "$NO_RESTART" -eq 1 ]; then
  warn "服务 $SERVICE 正在运行且指定了 --no-restart：若不停掉它，qBittorrent 退出时可能覆盖新写的配置；建议先 systemctl stop $SERVICE 再安装"
fi
if [ "$WAS_ACTIVE" -eq 1 ] && [ "$NO_RESTART" -eq 0 ]; then
  info "停止服务：$SERVICE"
  if ! systemctl stop "$SERVICE"; then rollback_restore; die "停止服务失败，已放弃安装"; fi
  STOPPED=1
fi

PREV_EXISTED=0
if [ -d "$PUBDIR" ]; then
  rm -rf "$PREV"
  if ! mv "$PUBDIR" "$PREV"; then rollback_restore; die "备份现有 public 失败，已放弃安装"; fi
  PREV_EXISTED=1
fi
if ! mv "$NEW" "$PUBDIR"; then rollback_restore; die "替换 public 失败，已恢复原版本"; fi
info "已安装静态文件到 $PUBDIR"

if ! set_conf "$CONFIG" 'WebUI\AlternativeUIEnabled' 'true'; then rollback_restore; die "写入配置失败（AlternativeUIEnabled），已恢复原版本"; fi
if ! set_conf "$CONFIG" 'WebUI\RootFolder' "$ROOT_FOLDER"; then rollback_restore; die "写入配置失败（RootFolder），已恢复原版本"; fi
if ! { get_conf "$CONFIG" 'WebUI\AlternativeUIEnabled' | grep -qx 'true' && [ "$(get_conf "$CONFIG" 'WebUI\RootFolder')" = "$ROOT_FOLDER" ]; }; then
  rollback_restore; die "配置写回后校验不一致，已恢复原版本"
fi
info "已更新配置：WebUI\\AlternativeUIEnabled=true、WebUI\\RootFolder=$ROOT_FOLDER"

if [ "$WAS_ACTIVE" -eq 1 ] && [ "$NO_RESTART" -eq 0 ]; then
  info "启动服务：$SERVICE"
  if ! systemctl start "$SERVICE"; then rollback_restore; die "启动服务失败，已恢复原版本"; fi
  info "验收页面（最多约 25 秒）..."
  if ! verify_http; then
    rollback_restore
    die "在线验收失败（首页不是新构建或 JS/CSS 取不到），已自动恢复原版本并重启服务。请检查端口 $PORT 的 qBittorrent 日志"
  fi
  info "验收通过：首页已引用 $JS_BASE 与 $CSS_BASE，静态资源均 200"
else
  if [ "$NO_RESTART" -eq 1 ]; then
    warn "已加 --no-restart：未重启服务，也未做在线验收；请自行重启 qBittorrent 后再打开页面确认"
  elif [ "$WAS_ACTIVE" -ne 1 ]; then
    warn "服务 $SERVICE 当前未运行：未启动服务，也未做在线验收；请启动 qBittorrent 后再打开页面确认"
  fi
fi

{
  printf 'STAMP=%q\n' "$STAMP"
  printf 'SOURCE=%q\n' "$SOURCE_LABEL"
  printf 'ROOT_FOLDER=%q\n' "$ROOT_FOLDER"
  printf 'CONFIG=%q\n' "$CONFIG"
  printf 'SERVICE=%q\n' "$SERVICE"
  printf 'PORT=%q\n' "$PORT"
  printf 'PREV_EXISTED=%q\n' "$PREV_EXISTED"
  printf 'BACKUP_DIR=%q\n' "$BK"
  printf 'JS_BASE=%q\n' "$JS_BASE"
  printf 'CSS_BASE=%q\n' "$CSS_BASE"
} > "$STATE_DIR/last.env"
chmod 600 "$STATE_DIR/last.env"
info "安装完成。回滚命令：sudo bash install.sh --rollback"
info "备份：配置 $BK/qBittorrent.conf；旧页面 ${PREV}（如存在）"
