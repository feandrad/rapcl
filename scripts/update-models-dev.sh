#!/usr/bin/env bash
set -euo pipefail

# Resolve script and repository root relative to this file
SOURCE="${BASH_SOURCE[0]}"
while [[ -h "${SOURCE}" ]]; do
  SCRIPT_DIR="$(cd -P "$(dirname "${SOURCE}")" >/dev/null 2>&1 && pwd)"
  SOURCE="$(readlink "${SOURCE}")"
  [[ "${SOURCE}" != /* ]] && SOURCE="${SCRIPT_DIR}/${SOURCE}"
done

SCRIPT_DIR="$(cd -P "$(dirname "${SOURCE}")" >/dev/null 2>&1 && pwd)"
APP_ROOT="$(cd -P "${SCRIPT_DIR}/.." >/dev/null 2>&1 && pwd)"

SOURCE_URL="${MODELS_DEV_URL:-https://models.dev/api.json}"
if [[ -z "${MODELS_DEV_TARGET:-}" ]]; then
  if [[ -f "${APP_ROOT}/.cache/models/models.dev.json" ]]; then
    TARGET_FILE="${APP_ROOT}/.cache/models/models.dev.json"
  else
    TARGET_FILE="${APP_ROOT}/.cache/models.dev.json"
  fi
else
  TARGET_FILE="${MODELS_DEV_TARGET}"
fi
TARGET_DIR="$(dirname "${TARGET_FILE}")"

mkdir -p "${TARGET_DIR}"

TEMP_FETCH="${TARGET_FILE}.download.tmp.$$"
TEMP_FORMATTED="${TARGET_FILE}.formatted.tmp.$$"

cleanup() {
  rm -f "${TEMP_FETCH}" "${TEMP_FORMATTED}"
}
trap cleanup EXIT

echo "Fetching Models.dev snapshot from ${SOURCE_URL}..."
if ! curl -fsSL --max-time 60 "${SOURCE_URL}" -o "${TEMP_FETCH}"; then
  echo "ERROR: failed to download Models.dev snapshot from ${SOURCE_URL}" >&2
  exit 1
fi

if [[ ! -s "${TEMP_FETCH}" ]]; then
  echo "ERROR: downloaded snapshot is empty" >&2
  exit 1
fi

echo "Validating and formatting JSON snapshot..."
if ! python3 -c '
import json, sys

src_path, dst_path = sys.argv[1], sys.argv[2]
try:
    with open(src_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, (dict, list)) or len(data) == 0:
        raise ValueError("JSON must be a non-empty object or array")
    with open(dst_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
except Exception as e:
    sys.stderr.write(f"JSON validation/formatting error: {e}\n")
    sys.exit(1)
' "${TEMP_FETCH}" "${TEMP_FORMATTED}"; then
  echo "ERROR: validation failed; existing snapshot at ${TARGET_FILE} was not modified" >&2
  exit 1
fi

mv "${TEMP_FORMATTED}" "${TARGET_FILE}"
echo "Successfully updated Models.dev snapshot -> ${TARGET_FILE}"

if [[ -f "${SCRIPT_DIR}/split-models-dev.py" ]]; then
  echo "Partitioning models by provider..."
  python3 "${SCRIPT_DIR}/split-models-dev.py" --input "${TARGET_FILE}" || true
fi
