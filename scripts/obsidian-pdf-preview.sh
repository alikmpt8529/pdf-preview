#!/usr/bin/env bash
# install-pdf-preview.sh への互換ラッパー（引数をそのまま転送する）
#
# 使い方:
#   ./scripts/obsidian-pdf-preview.sh
#   ./scripts/obsidian-pdf-preview.sh /path/to/vault
#   ./scripts/obsidian-pdf-preview.sh --disable

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALLER="${SCRIPT_DIR}/install-pdf-preview.sh"

DISABLE=false
VAULT_ARGS=()

usage() {
  cat <<'EOF'
Obsidian PDF プレビュー インストールスクリプト

使い方:
  ./scripts/obsidian-pdf-preview.sh [オプション] [vaultパス]

オプション:
  --disable    プラグインを無効化
  --help       ヘルプを表示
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
