#!/usr/bin/env bash
# PDF Preview プラグインを Obsidian vault にインストールする
#
# 処理内容:
#   1. extensions/pdf-preview を <vault>/.obsidian/plugins/pdf-preview へコピー
#   2. community-plugins.json に id を追加（または --disable で削除）
#   3. 旧 ID `rnote-pdf-preview` があれば設定を引き継ぎ、旧ディレクトリを削除
#
# 使い方:
#   ./scripts/install-pdf-preview.sh
#   ./scripts/install-pdf-preview.sh /path/to/vault
#   ./scripts/install-pdf-preview.sh --disable /path/to/vault

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# リポジトリルート（scripts/ の親）。引数なし時のデフォルト vault にも使う
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
EXTENSION_SRC="${REPO_ROOT}/extensions/pdf-preview"
PLUGIN_ID="pdf-preview"

VAULT_ROOT="${REPO_ROOT}"
DISABLE=false

usage() {
  cat <<'EOF'
PDF Preview インストーラー

使い方:
  ./scripts/install-pdf-preview.sh [オプション] [vaultパス]

オプション:
  --disable    プラグインを無効化する
  --help       ヘルプを表示

例:
  ./scripts/install-pdf-preview.sh
  ./scripts/install-pdf-preview.sh ../self-study
  ./scripts/install-pdf-preview.sh --disable ../self-study
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --disable)
      DISABLE=true
      shift
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    -*)
      echo "不明なオプション: $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      VAULT_ROOT="$(cd "$1" && pwd)"
      shift
      ;;
  esac
done

if [[ ! -d "${EXTENSION_SRC}" ]]; then
  echo "拡張機能ソースが見つかりません: ${EXTENSION_SRC}" >&2
  exit 1
fi

PLUGIN_DEST="${VAULT_ROOT}/.obsidian/plugins/${PLUGIN_ID}"
# 旧プラグイン ID からの移行用（設定引き継ぎ後に削除）
OLD_PLUGIN_ID="rnote-pdf-preview"
OLD_PLUGIN_DEST="${VAULT_ROOT}/.obsidian/plugins/${OLD_PLUGIN_ID}"
COMMUNITY_PLUGINS="${VAULT_ROOT}/.obsidian/community-plugins.json"

mkdir -p "${PLUGIN_DEST}"
if [[ -f "${OLD_PLUGIN_DEST}/data.json" && ! -f "${PLUGIN_DEST}/data.json" ]]; then
  cp "${OLD_PLUGIN_DEST}/data.json" "${PLUGIN_DEST}/data.json"
fi
cp "${EXTENSION_SRC}/manifest.json" "${PLUGIN_DEST}/manifest.json"
cp "${EXTENSION_SRC}/styles.css" "${PLUGIN_DEST}/styles.css"
# 機能分割した JS モジュールをすべてコピー（main.js が require する）
cp "${EXTENSION_SRC}"/*.js "${PLUGIN_DEST}/"

# community-plugins.json の更新と data.json のデフォルト補完
python3 - "${COMMUNITY_PLUGINS}" "${PLUGIN_ID}" "${OLD_PLUGIN_ID}" "${DISABLE}" "${PLUGIN_DEST}/data.json" <<'PY'
import json
import sys
from pathlib import Path

community_path = Path(sys.argv[1])
plugin_id = sys.argv[2]
old_plugin_id = sys.argv[3]
disable = sys.argv[4].lower() == "true"
data_path = Path(sys.argv[5])

default_data = {
    "pageSize": "A4",
    "landscape": False,
    "margin": "0",
    "includeName": False,
    "downscalePercent": 100,
    "syncFromObsidian": True,
}

if community_path.exists():
    plugins = json.loads(community_path.read_text(encoding="utf-8"))
else:
    plugins = []

if not isinstance(plugins, list):
    plugins = []

if disable:
    plugins = [pid for pid in plugins if pid not in (plugin_id, old_plugin_id)]
else:
    plugins = [pid for pid in plugins if pid != old_plugin_id]
    if plugin_id not in plugins:
        plugins.append(plugin_id)
    if data_path.exists():
        data = json.loads(data_path.read_text(encoding="utf-8"))
        for key, value in default_data.items():
            data.setdefault(key, value)
    else:
        data = default_data
    data_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

community_path.parent.mkdir(parents=True, exist_ok=True)
community_path.write_text(json.dumps(plugins, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
PY

if [[ "${DISABLE}" != "true" && -d "${OLD_PLUGIN_DEST}" ]]; then
  rm -rf "${OLD_PLUGIN_DEST}"
fi

echo "vault: ${VAULT_ROOT}"
echo "plugin: ${PLUGIN_DEST}"

if [[ "${DISABLE}" == "true" ]]; then
  echo "プラグイン '${PLUGIN_ID}' を無効化しました。"
else
  echo "プラグイン '${PLUGIN_ID}' をインストールし、有効化しました。"
  echo
  echo "反映手順:"
  echo "  1. Obsidian で対象 vault を開く"
  echo "  2. 設定 > コミュニティプラグイン で '${PLUGIN_ID}' が ON か確認"
  echo "  3. ノートを開き、コマンド「PDF 出力プレビューを開く」を実行"
fi
