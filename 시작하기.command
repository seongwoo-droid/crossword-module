#!/bin/bash
# Crossword Module — Local Server Launcher

PORT=8080

# Use script's own directory (works on any machine)
GAME_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$GAME_DIR"

echo "📂 폴더: $GAME_DIR"
echo ""

# Kill any existing server on this port
EXISTING_PID=$(lsof -ti :$PORT 2>/dev/null)
if [ -n "$EXISTING_PID" ]; then
  echo "🔄 기존 서버 종료 중..."
  kill $EXISTING_PID 2>/dev/null
  sleep 1
fi

echo "🚀 서버 시작: http://localhost:$PORT"
echo "🔴 이 창을 닫으면 게임이 종료됩니다."
echo ""

# Open browser with a default stage after 2 seconds
(sleep 2 && open "http://localhost:$PORT?stage=L1-U01-S1") &

# Start server (blocks until window is closed)
if command -v python3 >/dev/null 2>&1; then
  python3 -m http.server $PORT
elif command -v python >/dev/null 2>&1; then
  python -m SimpleHTTPServer $PORT
else
  echo "❌ Python이 설치되지 않았습니다."
  echo "https://python.org 에서 설치 후 다시 시도하세요."
  read -n 1 -p "아무 키나 눌러 닫기..."
fi
