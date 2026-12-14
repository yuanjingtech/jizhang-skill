#!/bin/bash
# scripts/check-update.sh —— 检查 jizhang-skill 是否有新版本
# 用法: bash scripts/check-update.sh
# 输出: 有更新时输出 {update:true, remote, local}，无更新时输出 {update:false}

SKILL_DIR="${SKILL_DIR:-$HOME/.agents/skills/jizhang-skill}"
REPO="yuanjingtech/jizhang-skill"

# 远程最新 commit（git ls-remote 比 GitHub API 更可靠，不依赖 HTTP）
remote_sha=$(git ls-remote https://github.com/$REPO.git HEAD 2>/dev/null | cut -c1-7)
if [ -z "$remote_sha" ]; then
  echo '{"update":false,"error":"remote_check_failed"}'
  exit 0
fi

# 本地已知版本（.last-known-sha 文件，首次运行记录远程 SHA）
KNOWN_FILE="$SKILL_DIR/.last-known-sha"
local_sha=""
if [ -f "$KNOWN_FILE" ]; then
  local_sha=$(cat "$KNOWN_FILE" 2>/dev/null)
fi

if [ "$remote_sha" = "$local_sha" ]; then
  echo '{"update":false,"remote":"'"$remote_sha"'","local":"'"$local_sha"'"}'
else
  echo '{"update":true,"remote":"'"$remote_sha"'","local":"'"${local_sha:-none}"'"}'
  # 记录新版本 SHA
  echo "$remote_sha" > "$KNOWN_FILE"
fi
