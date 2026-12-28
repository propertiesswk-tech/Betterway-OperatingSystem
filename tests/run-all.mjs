#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const auditOnly = process.argv.includes('--audit-only')

const SUITES = auditOnly
  ? ['tests/zero-swk-leak-audit.ts']
  : [
      'tests/brand-governance.ts',
      'tests/cbuae-mortgage-math.ts',
      'tests/studio-recalc.ts',
      'tests/amortization-sheet.ts',
      'tests/statement-analysis.ts',
      'tests/statement-layouts.ts',
      'tests/cto-and-bank-forms-api.ts',
      'tests/mortgage-workflow-consistency.ts',
      'tests/sidebar-pipeline.ts',
      'tests/dual-owner-isolation.ts',
      'tests/ecs-multitask-state.ts',
      'tests/website-compat.ts',
      'tests/dubai-news.ts',
      'tests/app-downloads.ts',
      'tests/legacy-migration-auth.ts',
      'tests/api-smoke-mortgage.ts',
      'tests/board-cases.ts',
      'tests/staff-day-desk.ts',
      'tests/day-sync.ts',
      'tests/daily-work-numbers.ts',
      'tests/team-positions.ts',
      'tests/team-activity-and-enquiries.ts',
      'tests/brand-kit.ts',
      'tests/button-guide.ts',
      'tests/hr-desk.ts',
      'tests/salaries.ts',
      'tests/money-records.ts',
      'tests/demo-account.ts',
      'tests/page-links.ts',
      'tests/web-updates.ts',
      'tests/app-updates.ts',
      'tests/staff-follow-up.ts',
      'tests/case-groups.ts',
      'tests/assign-work.ts',
      'tests/team-calls-scope.ts',
      'tests/app-os-sync.ts',
      'tests/academy-content.ts',
      'tests/record-files.ts',
      'tests/uploads-and-statement-files.ts',
      'tests/calling-lists.ts',
      'tests/co-applicants.ts',
      'tests/batch-c-ai-and-rates.ts',
      'tests/batch-d-social-and-apps.ts',
      'tests/strict-rbac-enforcement.ts',
      'tests/security-and-privacy.ts',
      'tests/uae-compliance-rules.ts',
      'tests/wave1-ref-coldcalling-academy.ts',
      'tests/company-vault-and-uae-standards.ts',
      'tests/inside-calling-e2e.ts',
      'tests/secure-check-in.ts',
      'tests/checkin-whatsapp-and-pipeline-e2e.ts',
      'tests/mortgage-desk-app.ts',
      'tests/mobile-native-parity.ts',
      'tests/mobile-inside-parity.ts',
      'tests/mobile-space-and-battery.ts',
      'tests/mobile-siren-ui-redesign.ts',
      'tests/infra-and-docs-hygiene.ts',
      'tests/zero-swk-leak-audit.ts',
    ]

const tsxCli = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs')

for (const suite of SUITES) {
  console.log(`\n>>> Running ${suite}`)
  const res = spawnSync(process.execPath, [tsxCli, path.join(ROOT, suite)], {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  })
  if (res.status !== 0) {
    process.exit(res.status ?? 1)
  }
}

if (!auditOnly && process.env.RUN_PLAYWRIGHT === '1') {
  for (const file of ['web-ui-playwright.mjs', 'statements-and-lists-playwright.mjs']) {
    console.log(`\n>>> Running tests/${file}`)
    const res = spawnSync(process.execPath, [path.join(ROOT, 'tests', file)], { cwd: ROOT, stdio: 'inherit', env: process.env })
    if (res.status !== 0) process.exit(res.status ?? 1)
  }
}

console.log(`\n=== ALL ${SUITES.length} BETTERWAY OS v5 SUITES PASSED ===`)
