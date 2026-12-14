#!/bin/bash
# scripts/verify-p1-deploy.sh —— 部署完成后验证 P1 三件事
# 输出 JSON 结果，cron prompt 据此判断

HOST='https://api.yuanjingtech.com'
HDR_JSON='content-type: application/json'
HDR_ROUTE='x-override-host: jizhang2.yuanjingtech.com'
OPENID='oh_4k0Tn4AEywD09kQJJSmJOy9D8'

result() { echo "$1"; exit 0; }

# 1. /auth/token 端点
token_resp=$(curl -s -m 15 -X POST "$HOST/auth/token" -H "$HDR_JSON" -H "$HDR_ROUTE" \
  -d "{\"openid\":\"$OPENID\",\"scope\":\"read_write\"}" 2>/dev/null)
token=$(echo "$token_resp" | python3 -c "import sys,json; print(json.load(sys.stdin).get('token',''))" 2>/dev/null)
if [ -z "$token" ]; then
  echo "{\"ready\":false,\"step\":\"auth_token\",\"detail\":\"$(echo "$token_resp" | head -c 120)\"}"
  exit 0
fi

# 2. 老路径：无 header + openid query 仍返回数据
old_resp=$(curl -s -m 15 -X POST "$HOST/graphql" -H "$HDR_JSON" -H "$HDR_ROUTE" \
  -d '{"query":"{ viewer { date(date: \"2026-12-14\") { jizhangs(opneid: \"'$OPENID'\", unionid: \"\") { id comment } } } }"}' 2>/dev/null)
if echo "$old_resp" | grep -q '"errors"'; then
  echo "{\"ready\":false,\"step\":\"legacy_path\",\"detail\":\"$(echo "$old_resp" | head -c 120)\"}"
  exit 0
fi

# 3. JWT 覆盖验证（只读，不写库）：query 里故意填 fake openid，
#    服务端若用 JWT openid 覆盖，应能查到真实数据
jwt_resp=$(curl -s -m 15 -X POST "$HOST/graphql" -H "$HDR_JSON" -H "$HDR_ROUTE" -H "authorization: Bearer $token" \
  -d '{"query":"{ viewer { dates(start: \"2026-12-14\", end: \"2026-12-14\") { jizhangs(openid: \"fake_openid\", unionid: \"\") { id comment amount } } } }"}' 2>/dev/null)
if echo "$jwt_resp" | grep -q '"errors"'; then
  echo "{\"ready\":false,\"step\":\"jwt_query\",\"detail\":\"$(echo "$jwt_resp" | head -c 200)\"}"
  exit 0
fi
# JWT 生效判据：query 填 fake 却查到了午饭记录（说明 openid 被 JWT 覆盖成真实值）
if ! echo "$jwt_resp" | grep -q '午饭'; then
  echo "{\"ready\":false,\"step\":\"jwt_override\",\"detail\":\"query 填 fake 未查到真实数据，JWT 覆盖可能未生效：$(echo "$jwt_resp" | head -c 200)\"}"
  exit 0
fi

echo "{\"ready\":true,\"token_prefix\":\"${token:0:12}\",\"checks\":\"token+legacy+jwt_override\"}"
