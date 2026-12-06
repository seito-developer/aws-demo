#!/usr/bin/env bash
# Checks the local tools needed for `aws amplifygen3 local run`.
set -u
fail=0

if command -v docker >/dev/null 2>&1; then
  echo "OK: docker found"
  if docker info >/dev/null 2>&1; then
    echo "OK: Docker daemon is running"
  else
    echo "NG: Docker daemon is not running. Start Docker Desktop." >&2
    fail=1
  fi
elif command -v finch >/dev/null 2>&1; then
  echo "OK: finch found"
  if finch vm status 2>/dev/null | grep -qi running; then
    echo "OK: Finch VM is running"
  else
    echo "NG: Finch VM is not running. Run: finch vm start" >&2
    fail=1
  fi
else
  echo "NG: neither docker nor finch found" >&2
  fail=1
fi

for tool in node pnpm; do
  if command -v "$tool" >/dev/null 2>&1; then
    echo "OK: $tool $("$tool" --version)"
  else
    echo "NG: $tool not found" >&2
    fail=1
  fi
done

exit "$fail"
