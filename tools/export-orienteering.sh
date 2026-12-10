#!/bin/sh
# 把前端匯出到大地遊戲 repo（規格 §9：鎖定 commit，記錄產物雜湊）。
#   tools/export-orienteering.sh <Qracon_Orienteering 目錄>
# 產出：
#   public/games/logic-gates/{js,css,assets}   靜態檔
#   src/pages/games/logic-gates/_qgate.html     頁面 HTML（index.astro 會注入 API 位址）
#   src/pages/games/logic-gates/_admin.html     後台頁 HTML（admin/index.astro 會注入 API 位址）
#   public/games/logic-gates/SOURCE.json        來源 commit 與每個檔案的 SHA-256
set -eu
dest=${1:?usage: export-orienteering.sh <orienteering dir>}
here=$(cd "$(dirname "$0")/.." && pwd)
cd "$here"
if [ -n "$(git status --porcelain -- public)" ]; then
  echo "public/ has uncommitted changes; commit first so the export is pinned" >&2
  exit 1
fi
sha=$(git rev-parse HEAD)
out="$dest/public/games/logic-gates"
rm -rf "$out"
mkdir -p "$out" "$dest/src/pages/games/logic-gates"
git archive "$sha" public/js public/css public/assets | tar -x -C "$out" --strip-components=1
git show "$sha:public/index.html" > "$dest/src/pages/games/logic-gates/_qgate.html"
git show "$sha:public/admin/index.html" > "$dest/src/pages/games/logic-gates/_admin.html"
{
  printf '{\n  "repository": "QRACON-tw/Qracon2026_QuantumGate",\n  "commit": "%s",\n  "files": {\n' "$sha"
  (cd "$out" && find js css assets -type f | sort | while read -r f; do printf '    "%s": "%s",\n' "$f" "$(sha256sum "$f" | cut -d' ' -f1)"; done)
  printf '    "_qgate.html": "%s",\n' "$(sha256sum "$dest/src/pages/games/logic-gates/_qgate.html" | cut -d' ' -f1)"
  printf '    "_admin.html": "%s"\n  }\n}\n' "$(sha256sum "$dest/src/pages/games/logic-gates/_admin.html" | cut -d' ' -f1)"
} > "$out/SOURCE.json"
echo "exported $sha to $dest"
