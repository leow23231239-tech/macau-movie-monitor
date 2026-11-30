@echo off
chcp 65001 >nul
title 澳門戲院開賣監控（《少女與戰車》每 30 秒掃描中）
cd /d "%~dp0"
if not exist ".env" (
  echo [提示] 找不到 .env 檔案，請先複製 .env.example 為 .env 並填入 BARK_URL
  pause
  exit /b 1
)
set SCAN_DURATION_SECONDS=2592000
set SCAN_INTERVAL_SECONDS=30
echo 正在啟動《少女與戰車》澳門戲院每 30 秒本機即時監控...
echo （保持此視窗開啟即可持續監控，按 Ctrl+C 或關閉視窗可停止）
echo.
node src/index.mjs
pause
