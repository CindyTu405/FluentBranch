#!/usr/bin/env bash
# 依序跑完所有 harness；本機與 CI 共用。一支失敗不中斷，任一失敗則結束碼 1。
# 每支逾時由 HARNESS_TIMEOUT 控制（秒，預設 300）。
# 只用臨時資料庫，不要指向 chat_db：cd backend && POSTGRES_DB=g2_tmp ./dev/run_harnesses.sh
set -u

cd "$(dirname "$0")/.."

HARNESSES=(auth quota regenerate branch_entries model_options pool limits guest openrouter_connect settings)

leftover="$(pgrep -f 'dev/[a-z_]+_harness\.py' | tr '\n' ',' | sed 's/,$//')"
if [ -n "$leftover" ]; then
    echo "leftover harness processes:"
    ps -o pid,etime,args -p "$leftover"
    exit 2
fi

passed=0
failed=0
log="$(mktemp)"
trap 'rm -f "$log"' EXIT

for name in "${HARNESSES[@]}"; do
    SQL_ECHO=false timeout --kill-after=10 "${HARNESS_TIMEOUT:-300}" \
        uv run python "dev/${name}_harness.py" >"$log" 2>&1
    rc=$?
    if [ "$rc" -eq 0 ]; then
        echo "PASS ${name}"
        passed=$((passed + 1))
    else
        if [ "$rc" -eq 124 ] || [ "$rc" -eq 137 ]; then
            echo "TIMEOUT ${name} (${HARNESS_TIMEOUT:-300}s)"
        else
            echo "FAIL ${name}"
        fi
        grep -v sqlalchemy "$log" | tail -n 40 | sed 's/^/    /'
        failed=$((failed + 1))
    fi
done

echo "${passed} passed, ${failed} failed"
[ "$failed" -eq 0 ]
