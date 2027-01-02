#!/bin/bash
# Все проверки подряд, минут 40: tests/all.sh <папка>. Живой сайт не трогает
cd "$(dirname "$0")/.."; . build/env.sh; O="$1"; mkdir -p "$O"
run() { local n=$1; shift; "$@" > "$O/$n.log" 2>&1; echo "$n: код $? $(grep -E "ИТОГ|ОШИБОК|ошибок нет|НЕТ|autotest|совпад" "$O/$n.log" | cut -c1-160 | tr '\n' ' ')"; }
run parity tests/parity.sh
run journal tests/journal.sh "$O/journal"
run rollback node --no-warnings tests/rollback.js "$O/rollback"
run visits node --no-warnings tests/visits.js "$O/visits"
run abuse bash -c '. tests/local.sh "$0"; node tests/abuse.js 8197; R=$?; stop; exit $R' "$O"
for t in first enter sound line mod two crowd; do run $t tests/run_e2e.sh "$O" $t; done
for t in phone low wide; do run $t tests/run_e2e.sh "$O" $t '?noscale'; done
