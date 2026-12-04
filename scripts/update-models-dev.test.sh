#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
UPDATER="${SCRIPT_DIR}/update-models-dev.sh"

echo "=== Running update-models-dev.sh test suite ==="

TEST_TMP="$(mktemp -d)"
cleanup() {
  rm -rf "${TEST_TMP}"
}
trap cleanup EXIT

# Record hash/mtime of real repository snapshot to ensure tests NEVER touch it
REAL_SNAPSHOT="${SCRIPT_DIR}/../.cache/models.dev.json"
REAL_SNAPSHOT_HASH=""
if [[ -f "${REAL_SNAPSHOT}" ]]; then
  REAL_SNAPSHOT_HASH="$(shasum -a 256 "${REAL_SNAPSHOT}" | awk '{print $1}')"
fi

# Start a lightweight local python HTTP mock server for isolated failure/edge case tests
SERVER_PORT=18942
python3 -c "
import http.server, socketserver, sys

class MockHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass
    def do_GET(self):
        if self.path == '/valid.json':
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'{\"test_provider\": {\"name\": \"Test\", \"models\": [\"m1\"]}}')
        elif self.path == '/invalid.json':
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'{\"malformed\": [invalid json')
        elif self.path == '/empty.json':
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'')
        else:
            self.send_response(404)
            self.end_headers()

with socketserver.TCPServer(('127.0.0.1', $SERVER_PORT), MockHandler) as httpd:
    httpd.serve_forever()
" &
SERVER_PID=$!
sleep 0.5

kill_server() {
  kill "${SERVER_PID}" 2>/dev/null || true
  cleanup
}
trap kill_server EXIT

# Test 1: Successful valid JSON refresh into isolated target
echo "[Test 1] Valid JSON refresh creates formatted snapshot in isolated target..."
TARGET_1="${TEST_TMP}/target1.json"
MODELS_DEV_URL="http://127.0.0.1:${SERVER_PORT}/valid.json" MODELS_DEV_TARGET="${TARGET_1}" "${UPDATER}" >/dev/null
if [[ ! -s "${TARGET_1}" ]]; then
  echo "FAIL: target file was not created or is empty" >&2
  exit 1
fi
python3 -c "import json; data = json.load(open('${TARGET_1}')); assert data['test_provider']['name'] == 'Test'"
echo "PASS: valid refresh succeeded."

# Test 2: Invalid JSON does not overwrite existing snapshot
echo "[Test 2] Invalid JSON does not overwrite existing snapshot..."
BEFORE_CONTENT="$(cat "${TARGET_1}")"
if MODELS_DEV_URL="http://127.0.0.1:${SERVER_PORT}/invalid.json" MODELS_DEV_TARGET="${TARGET_1}" "${UPDATER}" >/dev/null 2>&1; then
  echo "FAIL: updater should have exited non-zero on invalid JSON" >&2
  exit 1
fi
AFTER_CONTENT="$(cat "${TARGET_1}")"
if [[ "${BEFORE_CONTENT}" != "${AFTER_CONTENT}" ]]; then
  echo "FAIL: invalid JSON modified target file" >&2
  exit 1
fi
echo "PASS: invalid JSON left target unchanged."

# Test 3: Failed download (HTTP 404 or connection refused) does not overwrite existing snapshot
echo "[Test 3] Failed download does not overwrite existing snapshot..."
if MODELS_DEV_URL="http://127.0.0.1:${SERVER_PORT}/notfound.json" MODELS_DEV_TARGET="${TARGET_1}" "${UPDATER}" >/dev/null 2>&1; then
  echo "FAIL: updater should have exited non-zero on 404" >&2
  exit 1
fi
AFTER_404="$(cat "${TARGET_1}")"
if [[ "${BEFORE_CONTENT}" != "${AFTER_404}" ]]; then
  echo "FAIL: failed download modified target file" >&2
  exit 1
fi
echo "PASS: failed download left target unchanged."

# Test 4: Path resolution works in isolated sandbox layout without touching real repo
echo "[Test 4] Default path resolution in mock layout without touching real files..."
MOCK_APP="${TEST_TMP}/mock_rapcl"
mkdir -p "${MOCK_APP}/scripts" "${MOCK_APP}/.cache"
cp "${UPDATER}" "${MOCK_APP}/scripts/update-models-dev.sh"
echo "Original MD" > "${MOCK_APP}/.cache/README.md"

(
  cd /tmp
  MODELS_DEV_URL="http://127.0.0.1:${SERVER_PORT}/valid.json" "${MOCK_APP}/scripts/update-models-dev.sh" >/dev/null
)

if [[ ! -s "${MOCK_APP}/.cache/models.dev.json" ]]; then
  echo "FAIL: mock models.dev.json was not created" >&2
  exit 1
fi
if [[ "$(cat "${MOCK_APP}/.cache/README.md")" != "Original MD" ]]; then
  echo "FAIL: mock README.md was modified" >&2
  exit 1
fi
echo "PASS: mock layout resolution succeeded without touching real repo."

# Final safety assertion: Real repository snapshot must be 100% untouched
if [[ -n "${REAL_SNAPSHOT_HASH}" ]]; then
  CURRENT_REAL_HASH="$(shasum -a 256 "${REAL_SNAPSHOT}" | awk '{print $1}')"
  if [[ "${REAL_SNAPSHOT_HASH}" != "${CURRENT_REAL_HASH}" ]]; then
    echo "CRITICAL FAIL: Test suite mutated real repository snapshot ${REAL_SNAPSHOT}" >&2
    exit 1
  fi
fi

echo "=== All updater tests passed safely and in complete isolation! ==="
