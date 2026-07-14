#!/usr/bin/env bash
# PDF Preview プラグインを Obsidian vault にインストールする
#
# 使い方:
#   ./scripts/install-pdf-preview.sh
#   ./scripts/install-pdf-preview.sh /path/to/vault
#   ./scripts/install-pdf-preview.sh --disable /path/to/vault

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RNOTE_CONFIG_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
EXTENSION_SRC="${RNOTE_CONFIG_ROOT}/extensions/pdf-preview"
PLUGIN_ID="pdf-preview"

VAULT_ROOT="${RNOTE_CONFIG_ROOT}"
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
OLD_PLUGIN_ID="rnote-pdf-preview"
OLD_PLUGIN_DEST="${VAULT_ROOT}/.obsidian/plugins/${OLD_PLUGIN_ID}"
COMMUNITY_PLUGINS="${VAULT_ROOT}/.obsidian/community-plugins.json"

mkdir -p "${PLUGIN_DEST}"
if [[ -f "${OLD_PLUGIN_DEST}/data.json" && ! -f "${PLUGIN_DEST}/data.json" ]]; then
  cp "${OLD_PLUGIN_DEST}/data.json" "${PLUGIN_DEST}/data.json"
fi
cp "${EXTENSION_SRC}/manifest.json" "${PLUGIN_DEST}/manifest.json"
cp "${EXTENSION_SRC}/main.js" "${PLUGIN_DEST}/main.js"
cp "${EXTENSION_SRC}/styles.css" "${PLUGIN_DEST}/styles.css"

python3 - "${COMMUNITY_PLUGINS}" "${PLUGIN_ID}" "rnote-pdf-preview" "${DISABLE}" "${PLUGIN_DEST}/data.json" <<'PY'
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
    "margin": "1",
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
