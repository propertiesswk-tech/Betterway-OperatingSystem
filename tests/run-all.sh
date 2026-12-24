#!/usr/bin/env sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
ROOT_DIR="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

echo "=== Betterway OS v5 Verification Suite ==="

npx tsx tests/brand-governance.ts
npx tsx tests/social-meta-previews.ts
npx tsx tests/cbuae-mortgage-math.ts
npx tsx tests/amortization-sheet.ts
npx tsx tests/dual-owner-isolation.ts
npx tsx tests/ecs-multitask-state.ts
npx tsx tests/website-compat.ts
npx tsx tests/legacy-migration-auth.ts
npx tsx tests/api-smoke-mortgage.ts
npx tsx tests/statement-layouts.ts
npx tsx tests/uploads-and-statement-files.ts
npx tsx tests/calling-lists.ts
npx tsx tests/mobile-native-parity.ts
npx tsx tests/mobile-inside-parity.ts
npx tsx tests/infra-and-docs-hygiene.ts
npx tsx tests/team-activity-and-enquiries.ts
npx tsx tests/brand-kit.ts
npx tsx tests/button-guide.ts
npx tsx tests/zero-swk-leak-audit.ts

if [ "${RUN_PLAYWRIGHT:-0}" = "1" ]; then
  node tests/web-ui-playwright.mjs
  node tests/statements-and-lists-playwright.mjs
fi

echo "=== ALL BETTERWAY OS v5 SUITES PASSED ==="
