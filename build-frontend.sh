#!/usr/bin/env bash
#
# build-frontend.sh —— 前端(frontend/,uni-app x:Web 和安卓同一套代码)的构建入口
#
#   bash build-frontend.sh            # = web
#   bash build-frontend.sh web        # 生产构建 Web → backend/static(连同 PWA 文件)
#   bash build-frontend.sh dev        # 运行到浏览器:开发服务器,/api 代理到 127.0.0.1:8000
#   bash build-frontend.sh check      # 校验:Web 生产构建 + 安卓编译(不需要设备和 DCloud 账号)
#   bash build-frontend.sh install    # 仅 Linux:下载 HBuilderX CLI 到 $HBUILDERX_HOME
#
# 依赖 HBuilderX(自带 uni-app x 编译器和 node,不需要另装 Node)。用 HBUILDERX_HOME 指向安装目录
# (含 cli 的那一级):Windows 是 HBuilderX 安装目录,macOS 是 /Applications/HBuilderX.app/Contents/MacOS,
# 不设则默认 ~/.local/share/hbuilderx-cli/HBuilderX(install 子命令的安装位置)。
# 安卓 APK 走云打包,需要 DCloud 账号,见 docs/APK.md。
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND="$ROOT/frontend"
STATIC="$ROOT/backend/static"
HBUILDERX_HOME="${HBUILDERX_HOME:-$HOME/.local/share/hbuilderx-cli/HBuilderX}"
HBX_VERSION="5.34.2026102909" # 下面调用编译器的方式随这个版本验证过;升级 HBuilderX 后请重跑 check
HBX_URL="https://download1.dcloud.net.cn/download/HBuilderX.${HBX_VERSION}.linux_x64.full.tar.gz"

log()  { printf '\033[1;36m▶ %s\033[0m\n' "$*"; }
ok()   { printf '\033[1;32m✓ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m⚠ %s\033[0m\n' "$*" >&2; }
die()  { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# cli.exe / Windows 版 node 只认 C:/... 风格路径(Git Bash 下转换,其它环境原样返回)
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else echo "$1"; fi; }

CLI="" NODE="" COMPILER=""
find_hbuilderx() {
  CLI="$HBUILDERX_HOME/cli"
  [[ -f "$CLI" ]] || CLI="$HBUILDERX_HOME/cli.exe"
  NODE="$HBUILDERX_HOME/plugins/node/node"
  [[ -f "$NODE" ]] || NODE="$HBUILDERX_HOME/plugins/node/node.exe"
  COMPILER="$HBUILDERX_HOME/plugins/uniapp-cli-vite"
  if [[ ! -f "$CLI" || ! -f "$NODE" || ! -d "$COMPILER" ]]; then
    die "未找到 HBuilderX($HBUILDERX_HOME)。装好 HBuilderX 后把 HBUILDERX_HOME 指向安装目录;Linux 可执行: bash $0 install"
  fi
}

# 让 HBuilderX 后台进程就绪并导入工程(两者都可重复执行)
import_project() {
  "$CLI" open >/dev/null
  "$CLI" project open --path "$(native "$FRONTEND")" >/dev/null
}

build_web() {
  local out="$FRONTEND/unpackage/dist/build/web"
  log "构建 Web(生产)"
  rm -rf "$out"
  # 直接调用 HBuilderX 自带的 uni 编译器,等价于 HBuilderX「发行 → Web」(uni build -p h5)。
  # 不走 cli publish:那条命令要求登录 DCloud 账号。
  (
    cd "$COMPILER"
    NODE_ENV=production UNI_PLATFORM=h5 \
      UNI_INPUT_DIR="$(native "$FRONTEND")" UNI_OUTPUT_DIR="$(native "$out")" \
      "$NODE" node_modules/@dcloudio/vite-plugin-uni/bin/uni.js build -p h5
  )
  [[ -f "$out/index.html" ]] || die "Web 构建没有产出 index.html"

  log "发布到 backend/static"
  rm -rf "$STATIC"
  mkdir -p "$STATIC"
  cp -a "$out"/. "$STATIC"/
  # PWA 的 manifest 和 Service Worker 必须在站点根目录,编译器不认 public/,构建后补进去
  cp -a "$FRONTEND/pwa"/. "$STATIC"/
  ok "前端静态: $STATIC"
}

# 只编译安卓(蒸汽模式),不打包、不需要设备和账号。产物在 frontend/unpackage/dist/dev/app-android
build_android() {
  local out="$FRONTEND/unpackage/dist/dev/app-android"
  log "编译安卓(只编译,不打包)"
  import_project
  rm -rf "$out"
  # cli 在编译失败时也返回 0,所以以产物为准:失败时只会留下 manifest.json
  "$CLI" launch app-android --project "$(native "$FRONTEND")" --compile true
  [[ -f "$out/app-service.js" && -f "$out/app-config.js" ]] || die "安卓编译失败,见上方日志"
  ok "安卓编译通过: $out"
}

install_hbuilderx() {
  [[ "$(uname -s)" == Linux ]] || die "install 只用于 Linux;Windows / macOS 请从 https://www.dcloud.io/hbuilderx.html 下载安装 HBuilderX"
  if [[ -f "$HBUILDERX_HOME/cli" ]]; then
    ok "已安装: $HBUILDERX_HOME"
  else
    log "下载 HBuilderX ${HBX_VERSION}(约 1.4GB)到 $HBUILDERX_HOME"
    mkdir -p "$(dirname "$HBUILDERX_HOME")"
    local tarball="$HBUILDERX_HOME.tar.gz"
    curl -fsSL --retry 3 -o "$tarball" "$HBX_URL" || die "下载失败: $HBX_URL"
    tar -xzf "$tarball" -C "$(dirname "$HBUILDERX_HOME")" && rm -f "$tarball"
  fi
  # HBuilderX 是 Qt 程序,无桌面环境的服务器缺几个运行库
  local missing
  missing="$(ldd "$HBUILDERX_HOME/HBuilderX" "$HBUILDERX_HOME/platforms/libqoffscreen.so" 2>/dev/null | grep 'not found' | awk '{print $1}' | sort -u | tr '\n' ' ')"
  if [[ -n "$missing" ]]; then
    warn "缺少系统库: $missing"
    die "Ubuntu / Debian 执行: sudo apt install -y libglvnd0 libglx0 libharfbuzz0b libgraphite2-3 libfontconfig1"
  fi
  find_hbuilderx
  import_project
  ok "HBuilderX 就绪: $HBUILDERX_HOME"
}

case "${1:-web}" in
  web)
    find_hbuilderx
    build_web
    ;;
  dev)
    find_hbuilderx
    if [[ "$(uname -s)" == Linux ]]; then
      # Linux 版 CLI 只支持编译阶段,起不了常驻的开发服务器
      die "Linux 版 HBuilderX CLI 不支持 dev:请用 web 构建后由 Go 服务 / nginx 托管,或在 Windows / macOS 上运行 dev"
    fi
    import_project
    exec "$CLI" launch web --project "$(native "$FRONTEND")"
    ;;
  check)
    find_hbuilderx
    build_android
    build_web
    ;;
  install)
    install_hbuilderx
    ;;
  *)
    die "用法: bash $0 [web|dev|check|install]"
    ;;
esac
