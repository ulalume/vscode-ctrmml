#!/bin/bash
#
# Fills vendor/ with what the views take from other repositories, all under the
# MIT and BSD-3-Clause licenses:
#   vendor/shared  the shared/ folder of megamml
#   vendor/wasm    the wasm modules
#
# MEGAMML_DIR and CTRMML_CMD_DIR name checkouts to use instead of the tags.
# Needs Emscripten, CMake and wasm-pack.
set -euo pipefail

MEGAMML_TAG="shared-v0.1.0"
CTRMML_CMD_TAG="v0.0.76"

VENDOR="$(cd "$(dirname "$0")/.." && pwd)/vendor"

# checkout NAME TAG: prints the folder of a repository at a tag.
checkout() {
  local dir="$VENDOR/$1-$2"
  if [[ ! -d "$dir" ]]; then
    git clone --quiet --depth 1 --branch "$2" "https://github.com/ulalume/$1.git" "$dir"
  fi
  echo "$dir"
}

megamml="${MEGAMML_DIR:-$(checkout megamml "$MEGAMML_TAG")}"
ctrmml_cmd="${CTRMML_CMD_DIR:-$(checkout ctrmml-cmd "$CTRMML_CMD_TAG")}"

rm -rf "$VENDOR/shared" "$VENDOR/wasm"
mkdir -p "$VENDOR/wasm"

bash "$megamml/shared/build-wasm.sh" "$VENDOR/wasm"
tar -C "$megamml" --exclude build -cf - shared | tar -C "$VENDOR" -xf -
cp "$VENDOR/shared/wasm/lang-core-pkg/ctrmml_lang_wasm_bg.wasm" "$VENDOR/wasm/"

build="$VENDOR/build-ctrmml-preview"
emcmake cmake -S "$ctrmml_cmd" -B "$build" -DCMAKE_BUILD_TYPE=Release -Wno-dev
cmake --build "$build" --target ctrmml-preview --parallel 4
cp "$build/ctrmml_preview.wasm" "$VENDOR/wasm/"
