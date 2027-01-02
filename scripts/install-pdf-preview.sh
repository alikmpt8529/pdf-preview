#!/usr/bin/env bash
# PDF Preview プラグインを Obsidian vault にインストールする
#
# 役割:
#   開発中の vault へプラグインを配置し、コミュニティプラグインとして有効化する。
#   対象は手元の vault。公開配布は GitHub Release の 3 ファイルで行う。
#
# 処理内容:
#   1. プラグインファイルを <vault>/.obsidian/plugins/pdf-preview へコピー
#      - 通常: extensions/pdf-preview の分割 JS と vendor/
#      - --bundle: dist/ の公開用 main.js / styles.css
#   2. community-plugins.json に id を追加（または --disable で削除）
#   3. 旧 ID `rnote-pdf-preview` があれば設定を引き継ぎ、旧ディレクトリを削除
#   4. data.json が無ければ既定値で作り、欠けたキーだけ補う
#
# 使い方:
#   ./scripts/install-pdf-preview.sh
#   ./scripts/install-pdf-preview.sh /path/to/vault
#   ./scripts/install-pdf-preview.sh --bundle /path/to/vault
#   ./scripts/install-pdf-preview.sh --disable /path/to/vault
#
# --bundle の前に node scripts/build-plugin.js が必要。

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# リポジトリルート（scripts/ の親）。引数なし時のデフォルト vault にも使う
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
EXTENSION_SRC="${REPO_ROOT}/extensions/pdf-preview"
PLUGIN_ID="pdf-preview"

VAULT_ROOT="${REPO_ROOT}"
DISABLE=false
USE_BUNDLE=false

# 標準出力へ用法を出す
usage() {
  cat <<'EOF'
PDF Preview インストーラー

使い方:
  ./scripts/install-pdf-preview.sh [オプション] [vaultパス]

オプション:
  --disable    プラグインを無効化する
  --bundle     dist/ の公開用ファイルを入れる
  --help       ヘルプを表示

例:
  ./scripts/install-pdf-preview.sh
  ./scripts/install-pdf-preview.sh ../self-study
  ./scripts/install-pdf-preview.sh --bundle ../self-study
  ./scripts/install-pdf-preview.sh --disable ../self-study
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --disable)
      DISABLE=true
      shift
      ;;
    --bundle)
      USE_BUNDLE=true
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
# 公開用 manifest はリポジトリルートが正。拡張側はビルド時に同期する
if [[ -f "${REPO_ROOT}/manifest.json" ]]; then
  cp "${REPO_ROOT}/manifest.json" "${PLUGIN_DEST}/manifest.json"
else
  cp "${EXTENSION_SRC}/manifest.json" "${PLUGIN_DEST}/manifest.json"
fi
cp "${EXTENSION_SRC}/styles.css" "${PLUGIN_DEST}/styles.css"
# 前回の分割モジュールやバンドルが残らないようにする
find "${PLUGIN_DEST}" -maxdepth 1 -name '*.js' -delete
rm -rf "${PLUGIN_DEST}/vendor"
if [[ "${USE_BUNDLE}" == "true" ]]; then
  if [[ ! -f "${REPO_ROOT}/dist/main.js" ]]; then
    echo "dist/main.js がありません。先に node scripts/build-plugin.js を実行してください。" >&2
    exit 1
  fi
  cp "${REPO_ROOT}/dist/main.js" "${PLUGIN_DEST}/main.js"
  cp "${REPO_ROOT}/dist/styles.css" "${PLUGIN_DEST}/styles.css"
else
  # 開発中は分割 JS と面付け用 vendor をコピーする。Community 配布は dist/main.js を使う
  cp "${EXTENSION_SRC}"/*.js "${PLUGIN_DEST}/"
  if [[ -d "${EXTENSION_SRC}/vendor" ]]; then
    cp -R "${EXTENSION_SRC}/vendor" "${PLUGIN_DEST}/vendor"
  fi
fi

# community-plugins.json の有効化・無効化と、data.json の欠キー補完
# default_data の margin は constants.js の DEFAULT_SETTINGS と同じ "0" にする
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
    "language": "auto",
    "pageSize": "A4",
    "landscape": False,
    "margin": "0",
    "includeName": False,
    "downscalePercent": 100,
    "syncFromObsidian": True,
    "pagesPerSheet": 1,
    "nupMarginMm": 5,
    "nupGapMm": 3,
    "nupBorder": True,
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
  echo "  3. ノートを開き、コマンド「PDF Preview: Open preview」（日本語表示では「PDF Preview: プレビューを開く」）を実行"
fi
