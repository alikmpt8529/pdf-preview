#!/usr/bin/env bash
# Obsidian 向けの互換ラッパー
#
# 役割:
#   以前のスクリプト名 `obsidian-pdf-preview.sh` を残し、
#   実処理は install-pdf-preview.sh に任せる。
#   `--disable` と vault パスだけを解釈し、それ以外のオプションは扱わない。
#   `--bundle` を使う場合は install-pdf-preview.sh を直接実行する。
#
# 使い方:
#   ./scripts/obsidian-pdf-preview.sh
#   ./scripts/obsidian-pdf-preview.sh /path/to/vault
#   ./scripts/obsidian-pdf-preview.sh --disable
#   ./scripts/obsidian-pdf-preview.sh --disable /path/to/vault

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALLER="${SCRIPT_DIR}/install-pdf-preview.sh"

DISABLE=false
VAULT_ARGS=()

# このラッパーが解釈するオプションだけを表示する
usage() {
  cat <<'EOF'
Obsidian PDF プレビュー インストールスクリプト

使い方:
  ./scripts/obsidian-pdf-preview.sh [オプション] [vaultパス]

オプション:
  --disable    プラグインを無効化
  --help       ヘルプを表示

--bundle など追加オプションは ./scripts/install-pdf-preview.sh を使う。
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
      VAULT_ARGS+=("$1")
      shift
      ;;
  esac
done

INSTALL_ARGS=()
if [[ "${DISABLE}" == "true" ]]; then
  INSTALL_ARGS+=(--disable)
fi
INSTALL_ARGS+=("${VAULT_ARGS[@]}")

exec "${INSTALLER}" "${INSTALL_ARGS[@]}"
