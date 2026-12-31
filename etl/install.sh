#!/bin/sh
# Installe l’exécutable autonome otto sans droits administrateur (Linux / macOS).
# curl -fsSL https://github.com/charnould/pierre/releases/download/channels/otto-install.sh | sh
set -eu

TAG=__TAG__
DEST=${OTTO_DEST:-"${HOME}/.local/bin/otto"}

detect_asset() {
  os=$(uname -s)
  arch=$(uname -m)
  case "${os}:${arch}" in
    Linux:x86_64 | Linux:amd64)
      echo "otto-linux-x64"
      ;;
    Linux:aarch64 | Linux:arm64)
      echo "otto-linux-arm64"
      ;;
    Darwin:arm64 | Darwin:aarch64)
      echo "otto-macos-arm64"
      ;;
    *)
      echo "Plateforme non prise en charge (${os}/${arch}). Cibles disponibles : Linux x64/arm64, macOS Apple Silicon (arm64), Windows x64." >&2
      exit 1
      ;;
  esac
}

resolve_latest_tag() {
  curl -fsSL --retry 3 --retry-delay 1 \
    "https://github.com/charnould/pierre/releases/download/channels/otto.json" \
    | sed -n 's/.*"tag"[[:space:]]*:[[:space:]]*"\(otto-[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)".*/\1/p' \
    | head -n 1
}

ASSET=$(detect_asset)

is_otto_tag() {
  printf '%s\n' "$1" | grep -Eq '^otto-[0-9]+\.[0-9]+\.[0-9]+$'
}

if [ -n "${OTTO_TAG:-}" ]; then
  TAG="${OTTO_TAG}"
elif ! is_otto_tag "$TAG"; then
  TAG=$(resolve_latest_tag)
fi

if ! is_otto_tag "$TAG"; then
  echo "Impossible de déterminer la dernière version publiée de otto." >&2
  exit 1
fi

REPO="https://github.com/charnould/pierre/releases/download/${TAG}"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [ -n "${OTTO_ASSET_DIR:-}" ]; then
  cp "${OTTO_ASSET_DIR}/${ASSET}" "$work/$ASSET"
  cp "${OTTO_ASSET_DIR}/checksums.txt" "$work/checksums.txt"
else
  curl -fsSL --retry 3 --retry-delay 1 -o "$work/$ASSET" "$REPO/$ASSET"
  curl -fsSL --retry 3 --retry-delay 1 -o "$work/checksums.txt" "$REPO/checksums.txt"
fi

expected=$(awk -v name="$ASSET" '$2 == name || $2 == "*" name { print tolower($1); exit }' "$work/checksums.txt")
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$work/$ASSET" | awk '{ print tolower($1) }')
elif command -v shasum >/dev/null 2>&1; then
  actual=$(shasum -a 256 "$work/$ASSET" | awk '{ print tolower($1) }')
else
  echo "Aucun outil SHA-256 disponible (sha256sum ou shasum requis)." >&2
  exit 1
fi

if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
  echo "Empreinte SHA-256 invalide pour ${ASSET}." >&2
  exit 1
fi

dest_dir=$(dirname "$DEST")
mkdir -p "$dest_dir"
staging="${dest_dir}/.otto.tmp.$$"
cp "$work/$ASSET" "$staging"
chmod 755 "$staging"
mv "$staging" "$DEST"
trap - EXIT
rm -rf "$work"

installed_version=$("$DEST" --version)
echo "Installé : ${installed_version} → ${DEST}"

case ":${PATH}:" in
  *":${dest_dir}:"*) ;;
  *)
    echo ""
    echo "Ajoutez ${dest_dir} à votre PATH :"
    echo "  export PATH=\"${dest_dir}:\$PATH\""
    ;;
esac
