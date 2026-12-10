#!/usr/bin/env bash
# Fetches the pinned Google Filament release artifacts consumed by the
# native NitroUI module.
#
# - iOS: headers + .xcframeworks are vendored into the package's
#   third-party/filament-ios (gitignored, published via `files`), because
#   SwiftPM binaryTargets must resolve to a local path.
# - Android: nothing is vendored; android/nitro-ui.cmake downloads and
#   extracts the android-native archive at Gradle configure time.
# - macOS host tools (matc) are NOT needed: the compiled .filamat packages
#   are committed under cpp/materials/ (built from materials/*.mat).
set -euo pipefail

FILAMENT_VERSION="${FILAMENT_VERSION:-1.81.1}"
BASE="https://github.com/google/filament/releases/download/v${FILAMENT_VERSION}"
# Directory of this package (works from a checkout or the published copy).
PKG_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="${FILAMENT_DEST:-$PKG_DIR/third-party}"

mkdir -p "$DEST"
cd "$DEST"

if [ ! -d "filament-ios" ]; then
  echo "Downloading filament iOS ${FILAMENT_VERSION} ..."
  curl -fL "$BASE/filament-v${FILAMENT_VERSION}-ios.tgz" -o "filament-ios.tgz"
  mkdir -p filament-ios
  tar -xzf filament-ios.tgz -C filament-ios
  rm filament-ios.tgz
  echo "iOS dist ready: $DEST/filament-ios (headers + .xcframeworks)"
else
  echo "iOS dist already present: $DEST/filament-ios"
fi

echo "Android is fetched at build time by android/nitro-ui.cmake (no vendoring)."
