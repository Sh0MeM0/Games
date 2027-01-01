#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p ../../scratch
profile=$(mktemp -d "$(realpath ../../scratch)/perf-XXXXXXXX")
export profile
export ELECTRON_BIN="${ELECTRON_BIN:-electron}"
for ORBIT_PROBE in fresh host host host; do
  export ORBIT_PROBE
  timeout 30 xvfb-run -a -s '-screen 0 1600x1000x24 -nolisten tcp' dbus-run-session -- bash -c '
    export ORBIT_CLOCK=$(date +%s%3N)
    exec "$ELECTRON_BIN" --disable-gpu --user-data-dir="$profile" test/perf.cjs
  '
done
