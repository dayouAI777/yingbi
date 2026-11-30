#!/bin/bash
# 把当前版本发布到 Gitee（推送代码 + 建 Release + 上传 APK + 校验）
# 用法：bash tools/publish_gitee.sh <GITEE_TOKEN>
# Token: Gitee「设置 → 私人令牌」，勾选 projects 权限
set -u

TOKEN="${1:-}"
if [ -z "$TOKEN" ]; then echo "用法: bash tools/publish_gitee.sh <GITEE_TOKEN>"; exit 1; fi

OWNER=dayouAI777
REPO=toss-a-coin
BRANCH=master
API="https://gitee.com/api/v5/repos/$OWNER/$REPO"
APK_URL_PATH="https://gitee.com/$OWNER/$REPO/releases/download"

VER=$(python -c "import json;print(json.load(open('version.json'))['versionName'])")
TAG="v$VER"
APK="投硬币_v$VER.apk"
[ -f "$APK" ] || { echo "找不到 $APK，请先构建"; exit 1; }
SIZE=$(stat -c%s "$APK")
echo "== 发布 v$VER （$APK, $SIZE bytes）=="

# 1) 推送代码到 Gitee（token 放 URL 里，不写入 git config）
echo "== [1/4] 推送代码到 gitee:$OWNER/$REPO ($BRANCH) =="
for i in 1 2 3; do
  git push "https://$OWNER:$TOKEN@gitee.com/$OWNER/$REPO.git" "HEAD:$BRANCH" 2>&1 | tail -3
  if git ls-remote "https://$OWNER:$TOKEN@gitee.com/$OWNER/$REPO.git" "$BRANCH" 2>/dev/null | grep -q "$(git rev-parse HEAD)"; then
    echo "推送成功"; break
  fi
  [ $i -eq 3 ] && { echo "推送失败"; exit 1; }; sleep 3
done

# 2) 建 Release（已存在则复用）
echo "== [2/4] 创建 Release $TAG =="
REL_ID=""
for i in 1 2 3 4; do
  code=$(curl -s -o rel.json -w "%{http_code}" --max-time 30 -X POST "$API/releases" \
    -H "Content-Type: application/json; charset=utf-8" \
    -d "$(python - <<PY
import json
print(json.dumps({
  "access_token": "$TOKEN",
  "tag_name": "$TAG",
  "target_commitish": "$BRANCH",
  "name": "投硬币 $TAG",
  "body": "更新服务迁到 Gitee；自定义硬币；刮刮乐开奖；应用内下载安装。",
  "prerelease": False
}, ensure_ascii=False))
PY
)")
  echo "  create -> HTTP $code"
  if [ "$code" = "201" ] || [ "$code" = "200" ]; then
    REL_ID=$(python -c "import json;print(json.load(open('rel.json',encoding='utf-8')).get('id',''))" 2>/dev/null)
    break
  fi
  if [ "$code" = "400" ]; then
    # 可能已存在，查一下
    curl -s --max-time 30 "$API/releases/tags/$TAG?access_token=$TOKEN" -o rel.json
    REL_ID=$(python -c "import json;print(json.load(open('rel.json',encoding='utf-8')).get('id',''))" 2>/dev/null)
    [ -n "$REL_ID" ] && { echo "  已存在 release id=$REL_ID"; break; }
  fi
  sleep 3
done
[ -z "$REL_ID" ] && { echo "创建 Release 失败"; cat rel.json | head -c 300; exit 1; }
echo "  release id=$REL_ID"

# 3) 上传 APK 附件，强制命名为 coinflip.apk
#    （Gitee 会沿用上传文件的原名，中文名会把下载地址变成一长串 %E6%8A%95...，
#      所以必须用 curl 的 ;filename= 覆盖，version.json 里的 apkUrl 才能稳定）
echo "== [3/4] 上传 $APK -> coinflip.apk =="
curl -s -o atts.json --max-time 60 "$API/releases/$REL_ID/attach_files?access_token=$TOKEN"
python - <<'PY' > del_ids.txt
import json
try:
    for a in json.load(open('atts.json', encoding='utf-8')):
        if (a.get('name') or a.get('title')) == 'coinflip.apk':
            print(a.get('id'))
except Exception:
    pass
PY
while read -r aid; do
  [ -z "$aid" ] && continue
  echo "  删除旧同名附件 id=$aid"
  curl -s -o /dev/null -w "    delete HTTP %{http_code}\n" -X DELETE --max-time 30 \
    "$API/releases/$REL_ID/attach_files/$aid?access_token=$TOKEN"
done < del_ids.txt
rm -f del_ids.txt

for i in 1 2 3 4; do
  code=$(curl -s -o att.json -w "%{http_code}" --max-time 300 -X POST "$API/releases/$REL_ID/attach_files" \
    -F "access_token=$TOKEN" -F "file=@$APK;filename=coinflip.apk" 2>/dev/null)
  echo "  attach -> HTTP $code"
  [ "$code" = "201" ] && break
  sleep 4
done
python -c "
import json
try:
    d=json.load(open('att.json',encoding='utf-8'))
    print('  name:', d.get('name') or d.get('title'))
    print('  size:', d.get('size'))
    print('  url :', d.get('browser_download_url'))
except Exception as e:
    print('  解析失败:', e)
" 2>/dev/null

# 4) 校验线上可读
echo "== [4/4] 校验 =="
echo "-- version.json --"
curl -s -A "Mozilla/5.0" -L --max-time 30 "https://gitee.com/$OWNER/$REPO/raw/$BRANCH/version.json" | head -c 300
echo
echo "-- APK 下载（range 0-2047）--"
for i in 1 2 3 4; do
  out=$(curl -s -o /dev/null -w "%{http_code}|%{size_download}" -A "Mozilla/5.0" -L --max-time 60 -r 0-2047 "$APK_URL_PATH/$TAG/coinflip.apk" 2>/dev/null)
  echo "  try $i -> $out"
  case "$out" in 206*|200*) break;; esac
  sleep 4
done
echo "期望 APK 大小: $SIZE"
