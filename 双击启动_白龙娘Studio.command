#!/bin/zsh
export PATH="/usr/local/bin:/opt/homebrew/bin:$HOME/.local/bin:$PATH"
cd "$(dirname "$0")"

echo "=========================================="
echo "  正在启动 白龙娘 Live2D Studio ..."
echo "  启动后将自动打开 http://localhost:5173/"
echo "  关闭请直接按 Ctrl + C 或关闭本窗口"
echo "=========================================="

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "❌ 未检测到 Node.js，请先访问 https://nodejs.org/ 安装 LTS 版本后再双击启动。"
  read -k 1 "?按任意键退出..."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "首次启动，正在安装依赖..."
  npm install
fi

(sleep 2 && open "http://localhost:5173/") &
npm run dev -- --port 5173
