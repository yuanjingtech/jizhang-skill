#!/bin/bash
# scripts/check-update.sh —— 检查 jizhang-skill 是否有新版本
# 用法: bash scripts/check-update.sh
# 输出: 有更新时输出 JSON {update:true, remote, local}，无更新时输出 {update:false}

SKILL_DIR="${SKILL_DIR:-$HOME/.agents/skills/jizhang-skill}"
REMOTE_URL="https://api.github.com/repos/yuanjingtech/jizhang-skill/commits/main"

# 远程最新 commit
remote_sha=$(curl -s -m 10 "$REMOTE_URL" 2>/dev/null | python3 -c "import sys,json; print(json.load(sys.stdin)[0]['sha'][:7])" 2>/dev/null)
if [ -z "$remote_sha" ]; then
  echo '{"update":false,"error":"remote_check_failed"}'
  exit 0
fi

# 本地已安装版本
local_sha=""
if [ -d "$SKILL_DIR/.git" ]; then
  local_sha=$(cd "$SKILL_DIR" && git rev-parse --short HEAD 2>/dev/null)
fi

if [ "$remote_sha" = "$local_sha" ]; then
  echo '{"update":false,"remote":"'"$remote_sha"'","local":"'"$local_sha"'"}'
else
  echo '{"update":true,"remote":"'"$remote_sha"'","local":"'"${local_sha:-none}"'"}'
fi
