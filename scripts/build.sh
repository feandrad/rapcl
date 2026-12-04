#!/usr/bin/env bash
set -euo pipefail

SOURCE="${BASH_SOURCE[0]}"
while [[ -h "${SOURCE}" ]]; do
  SCRIPT_DIR="$(cd -P "$(dirname "${SOURCE}")" >/dev/null 2>&1 && pwd)"
  SOURCE="$(readlink "${SOURCE}")"
  [[ "${SOURCE}" != /* ]] && SOURCE="${SCRIPT_DIR}/${SOURCE}"
done

APP_ROOT="$(cd -P "$(dirname "${SOURCE}")/.." >/dev/null 2>&1 && pwd)"
OUT_BASE="${RAPCL_BUILD_DIR:-${APP_ROOT}/build/bin}"
INSTALL_DIR="${RAPCL_INSTALL_DIR:-/usr/local/bin}"

build_target() {
  local goos="$1"
  local goarch="$2"
  local output_dir="${OUT_BASE}/${goos}"

  mkdir -p "${output_dir}"
  echo "Building rapcl (${goos}/${goarch})..."
  (
    cd "${APP_ROOT}"
    CGO_ENABLED=0 GOOS="${goos}" GOARCH="${goarch}" \
      go build -trimpath -o "${output_dir}/rapcl" ./cmd/rapcl
  )
}

build_target darwin arm64
build_target linux amd64

mkdir -p "${INSTALL_DIR}"
cp "${OUT_BASE}/darwin/rapcl" "${INSTALL_DIR}/rapcl"

if [[ "$(uname)" == "Darwin" ]]; then
  codesign -s - "${INSTALL_DIR}/rapcl"
fi

echo "Installed -> ${INSTALL_DIR}/rapcl"
echo "Done -> ${OUT_BASE}"
