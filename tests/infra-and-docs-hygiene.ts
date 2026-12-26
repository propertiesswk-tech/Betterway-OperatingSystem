import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')

function readRel(rel: string): string {
  const full = path.join(ROOT, rel)
  assert.ok(fs.existsSync(full), `Missing required file: ${rel}`)
  return fs.readFileSync(full, 'utf8')
}

// ---------------------------------------------------------------------------
// 1. Root Container, .dockerignore, docker-compose, .env.example & Entrypoints
// ---------------------------------------------------------------------------
const dockerfile = readRel('Dockerfile')
assert.match(dockerfile, /FROM\s+node:22-bookworm-slim\b/, 'Dockerfile must use node:22-bookworm-slim')
assert.match(dockerfile, /\bchromium\b/, 'Dockerfile must install chromium for PDF rendering')
assert.match(dockerfile, /\bfonts-noto-core\b/, 'Dockerfile must install fonts-noto-core')
assert.match(dockerfile, /\bfonts-liberation\b/, 'Dockerfile must install fonts-liberation')
assert.match(dockerfile, /\bpoppler-utils\b/, 'Dockerfile must install poppler-utils')
assert.match(dockerfile, /\bcurl\b/, 'Dockerfile must install curl for healthcheck')
assert.match(dockerfile, /CHROME_PATH=\/usr\/bin\/chromium/, 'Dockerfile must set CHROME_PATH=/usr/bin/chromium')
assert.match(dockerfile, /PORT=8080/, 'Dockerfile must set PORT=8080')
assert.match(dockerfile, /USER\s+node\b/, 'Dockerfile must run as non-root USER node')
assert.match(dockerfile, /EXPOSE\s+8080\b/, 'Dockerfile must expose port 8080')
assert.match(dockerfile, /HEALTHCHECK[\s\S]*\/api\/health/, 'Dockerfile HEALTHCHECK must probe /api/health')
assert.match(dockerfile, /CMD\s+\[\s*"node"\s*,\s*"scripts\/start-server\.mjs"\s*\]/, 'Dockerfile CMD must run scripts/start-server.mjs')
assert.doesNotMatch(dockerfile, /3001|\.next\/standalone/, 'Dockerfile must not reference legacy Next.js port 3001 or .next/standalone')

const dockerignore = readRel('.dockerignore')
for (const entry of ['.git', '.superpowers', 'node_modules', 'dist', 'data', 'mobile-native', 'mobile-inside', '.env*', 'print-kits', 'tests']) {
  assert.ok(dockerignore.split(/\r?\n/).some(line => line.trim() === entry), `.dockerignore must exclude "${entry}"`)
}

const rootCompose = readRel('docker-compose.yml')
assert.match(rootCompose, /127\.0\.0\.1:8080:8080/, 'Root docker-compose.yml must bind 127.0.0.1:8080:8080')
assert.match(rootCompose, /no-new-privileges:true/, 'Root docker-compose.yml must enforce no-new-privileges:true')
assert.match(rootCompose, /:\/data\b/, 'Root docker-compose.yml must mount persistent /data volume')
assert.match(rootCompose, /\/api\/health/, 'Root docker-compose.yml healthcheck must check /api/health')

const envExample = readRel('.env.example')
for (const envKey of [
  'PUBLIC_URL',
  'PORT',
  'DATA_DIR',
  'DATABASE_URL',
  'PG_SCHEMA=betterway',
  'PG_CA_CERT',
  'APP_SECRET',
  'BW_SESSION_SECRET',
  'BW_CLOUDFLARE_EDGE_SECRET',
  'TUNNEL_TOKEN',
  'SCHEDULER_ENABLED',
  'TRUST_PROXY',
  'BEHIND_CLOUDFLARE',
  'COOKIE_SECURE',
  'BW_DEFAULT_STAFF_PASSWORD',
  'BW_INTAKE_HMAC_SECRET',
  'BW_CLIENT_PORTAL_SECRET',
  'BW_PARTNER_PORTAL_SECRET',
  'BW_HIKVISION_HMAC_SECRET',
  'BW_BANK_MAIL_WEBHOOK_SECRET',
  'CRON_SECRET',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'R2_ACCOUNT_ID',
  'LIVEKIT_URL',
  'ZADARMA_API_KEY',
  'WHATSAPP_APP_SECRET',
  'FCM_SERVICE_ACCOUNT_JSON',
  'VAPID_PUBLIC_KEY',
  'RESEND_API_KEY',
  'GEMINI_API_KEY',
  'BW_MOHRE_EMPLOYER_ID',
  'BW_WEBSITE_URL',
]) {
  assert.ok(envExample.includes(envKey), `.env.example must document ${envKey}`)
}

// ---------------------------------------------------------------------------
// 2. scripts/start-server.mjs & scripts/daily-backup.ts
// ---------------------------------------------------------------------------
const startServerSrc = readRel('scripts/start-server.mjs')
assert.match(startServerSrc, /\.\.\/dist\/server\/index\.mjs/, 'scripts/start-server.mjs must dynamically import ../dist/server/index.mjs')
assert.doesNotMatch(startServerSrc, /\.\/server\.js/, 'scripts/start-server.mjs must not reference legacy Next.js ./server.js')

const startServerMod = (await import(pathToFileURL(path.join(ROOT, 'scripts/start-server.mjs')).href)) as {
  hydrateSecretsFromJson?: (raw: string | undefined, targetEnv?: Record<string, string | undefined>) => Record<string, string | undefined>
}
assert.equal(typeof startServerMod.hydrateSecretsFromJson, 'function', 'scripts/start-server.mjs must export hydrateSecretsFromJson')

const mockEnv: Record<string, string | undefined> = { EXISTING_KEY: 'explicit-wins' }
startServerMod.hydrateSecretsFromJson!(
  JSON.stringify({
    EXISTING_KEY: 'should-not-overwrite',
    BW_SESSION_SECRET: 'hydrated-secret-value',
    PORT_NUM: 8080,
    EMPTY_KEY: '',
    NULL_KEY: null,
  }),
  mockEnv,
)
assert.equal(mockEnv.EXISTING_KEY, 'explicit-wins', 'hydrateSecretsFromJson must not overwrite existing env vars')
assert.equal(mockEnv.BW_SESSION_SECRET, 'hydrated-secret-value', 'hydrateSecretsFromJson must hydrate missing string secrets')
assert.equal(mockEnv.PORT_NUM, '8080', 'hydrateSecretsFromJson must coerce scalar values to string')
assert.equal(mockEnv.EMPTY_KEY, undefined, 'hydrateSecretsFromJson must skip empty strings')
assert.equal(mockEnv.NULL_KEY, undefined, 'hydrateSecretsFromJson must skip null values')

// Dry-run CLI execution of scripts/start-server.mjs
const dryOut = execFileSync(process.execPath, [path.join(ROOT, 'scripts/start-server.mjs')], {
  env: {
    ...process.env,
    BW_START_DRY_RUN: '1',
    BW_SECRETS_JSON: JSON.stringify({ BW_DRY_RUN_TOKEN: 'ok-123' }),
  },
  encoding: 'utf8',
})
assert.match(dryOut, /BW_DRY_RUN_TOKEN|dry-run|hydrated/i, 'scripts/start-server.mjs dry-run must report hydration cleanly')

// Invalid BW_SECRETS_JSON must fail closed with non-zero exit
let invalidFailed = false
try {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/start-server.mjs')], {
    env: { ...process.env, BW_START_DRY_RUN: '1', BW_SECRETS_JSON: '{bad-json' },
    stdio: 'pipe',
  })
} catch {
  invalidFailed = true
}
assert.equal(invalidFailed, true, 'scripts/start-server.mjs must exit non-zero on invalid BW_SECRETS_JSON')

const dailyBackupSrc = readRel('scripts/daily-backup.ts')
assert.match(dailyBackupSrc, /runDailyBackup\('github-actions'\)/, 'scripts/daily-backup.ts must use the same backup as the server')
const serverIndexSrc = readRel('src/server/index.ts')
assert.match(serverIndexSrc, /if \(config\.isProd\) registerScheduledJob\('nightly-backup'/, 'the live server must save a backup every night')
assert.match(serverIndexSrc, /registerScheduledJob\('rates-update'/, 'the server must look for new rates every hour')
assert.doesNotMatch(dailyBackupSrc, /src\/lib\/supabase|src\/lib\/backup|from 'dotenv'/, 'scripts/daily-backup.ts must not import legacy Next.js v3 modules or dotenv')

// ---------------------------------------------------------------------------
// 3. Stack A — AWS Lightsail / UAE EC2 + Cloudflare Tunnel & LiveKit
// ---------------------------------------------------------------------------
const lightsailCompose = readRel('deploy/lightsail/docker-compose.yml')
assert.match(lightsailCompose, /^\s*betterwayos:/m, 'deploy/lightsail/docker-compose.yml must define betterwayos service')
assert.match(lightsailCompose, /^\s*cloudflared:/m, 'deploy/lightsail/docker-compose.yml must define cloudflared service')
assert.match(lightsailCompose, /^\s*backup:/m, 'deploy/lightsail/docker-compose.yml must define backup service')
assert.match(lightsailCompose, /SCHEDULER_ENABLED:\s*["']?true["']?/, 'Lightsail compose must set SCHEDULER_ENABLED=true')
assert.match(lightsailCompose, /no-new-privileges:true/, 'Lightsail compose must set no-new-privileges:true')
assert.match(lightsailCompose, /json-file/, 'Lightsail compose must configure capped json-file logging')
assert.match(lightsailCompose, /max-size:\s*["']?10m["']?/, 'Lightsail compose must cap log max-size at 10m')
assert.match(lightsailCompose, /TUNNEL_TOKEN/, 'Lightsail compose must configure cloudflared TUNNEL_TOKEN')
assert.doesNotMatch(lightsailCompose, /betterway-data:\/data:ro/, 'Lightsail backup container must mount betterway-data:/data writable for SQLite WAL coordination')

for (const envVar of ['BW_APP_VERSION', 'BW_APP_BUILD', 'BW_INSIDE_VERSION', 'BW_INSIDE_BUILD']) {
  assert.match(
    envExample,
    new RegExp(`^#\\s*${envVar}=`, 'm'),
    `.env.example must keep ${envVar} commented out so webhook releases govern versions`,
  )
}

for (const lkFile of [
  'deploy/livekit/README.md',
  'deploy/livekit/setup.sh',
  'deploy/livekit/docker-compose.yml',
  'deploy/livekit/livekit.yaml.template',
  'deploy/livekit/caddy.yaml.template',
]) {
  const txt = readRel(lkFile)
  assert.doesNotMatch(txt, /swk|amplify/i, `${lkFile} must not contain SWK or Amplify references`)
}
assert.match(readRel('deploy/livekit/README.md'), /calls\.betterwaymortgages\.ae/)
assert.match(readRel('deploy/livekit/README.md'), /turn\.betterwaymortgages\.ae/)
assert.match(readRel('deploy/livekit/setup.sh'), /calls\.betterwaymortgages\.ae/)
assert.match(readRel('deploy/livekit/setup.sh'), /turn\.betterwaymortgages\.ae/)

// ---------------------------------------------------------------------------
// 4. Stack B — Enterprise AWS ECS Fargate UAE me-central-1 (infra/aws/)
// ---------------------------------------------------------------------------
const ecsYaml = readRel('infra/aws/betterway-os-ecs.yaml')
assert.match(ecsYaml, /me-central-1/, 'ECS template must target UAE region me-central-1')
assert.match(ecsYaml, /os\.betterwaymortgages\.ae/, 'ECS template must target os.betterwaymortgages.ae')
assert.match(ecsYaml, /ContainerPort:\s*8080/, 'ECS TaskDefinition must map ContainerPort 8080')
assert.match(ecsYaml, /Port:\s*8080/, 'ECS TargetGroup must target Port 8080')
assert.match(ecsYaml, /FromPort:\s*8080/, 'ECS TaskSecurityGroup must allow port 8080 from ALB')
assert.match(ecsYaml, /Cpu:\s*['"]?1024['"]?/, 'ECS TaskDefinition must allocate Cpu 1024')
assert.match(ecsYaml, /Memory:\s*['"]?2048['"]?/, 'ECS TaskDefinition must allocate Memory 2048')
assert.match(ecsYaml, /Name:\s*SCHEDULER_ENABLED,\s*Value:\s*'false'/, 'ECS TaskDefinition must set SCHEDULER_ENABLED=false')
assert.match(ecsYaml, /Name:\s*PG_SCHEMA,\s*Value:\s*betterway/, 'ECS TaskDefinition must set PG_SCHEMA=betterway')
assert.match(ecsYaml, /173\.245\.48\.0\/20[\s\S]*131\.0\.72\.0\/22/, 'ECS ALB security group must restrict ingress to Cloudflare IPv4 CIDRs')
assert.match(ecsYaml, /HealthCheckPath:\s*\/api\/health/, 'ECS TargetGroup must healthcheck /api/health')
assert.match(ecsYaml, /BW_SECRETS_JSON/, 'ECS TaskDefinition must inject BW_SECRETS_JSON from Secrets Manager')
assert.match(ecsYaml, /swkpropertiesuae\/BETTERWAYOS/, 'ECS GitHub OIDC role must scope to swkpropertiesuae/BETTERWAYOS')
assert.match(ecsYaml, /ServiceName:\s*\r?\n\s*Value:\s*!GetAtt\s+Service\.Name/, 'ECS Outputs ServiceName must use !GetAtt Service.Name')
assert.doesNotMatch(ecsYaml, /!Ref\s+Service\.Name/, 'ECS template must never use invalid !Ref Service.Name syntax')
assert.doesNotMatch(ecsYaml, /3001|NEXT_PUBLIC_|NEXT_TELEMETRY_DISABLED/, 'ECS template must not retain legacy Next.js port 3001 or NEXT_* env vars')

const awsCompose = readRel('infra/aws/docker-compose.aws.yml')
assert.match(awsCompose, /8080/, 'infra/aws/docker-compose.aws.yml must target port 8080')
assert.doesNotMatch(awsCompose, /3001|\.next\/cache|NEXT_PUBLIC_/, 'infra/aws/docker-compose.aws.yml must remove port 3001 and Next.js vars')

const nginxConf = readRel('infra/aws/nginx-cloudflare.conf')
assert.match(nginxConf, /server\s+betterway-os:8080;/, 'nginx-cloudflare.conf must upstream to betterway-os:8080')
assert.doesNotMatch(nginxConf, /3001|_next\/static/, 'nginx-cloudflare.conf must remove legacy port 3001 and _next/static')

// ---------------------------------------------------------------------------
// 5. GitHub Actions CI/CD (Exact 7 Workflows, Legacy inside-android-apk.yml Removed)
// ---------------------------------------------------------------------------
assert.equal(
  fs.existsSync(path.join(ROOT, '.github/workflows/inside-android-apk.yml')),
  false,
  'Legacy .github/workflows/inside-android-apk.yml must be removed',
)

const expectedWorkflows = [
  '.github/workflows/ci.yml',
  '.github/workflows/mobile-android.yml',
  '.github/workflows/inside-native-build.yml',
  '.github/workflows/deploy-ecs.yml',
  '.github/workflows/deploy-cloudrun.yml',
  '.github/workflows/scheduled-jobs.yml',
  '.github/workflows/daily-backup.yml',
]
for (const wf of expectedWorkflows) {
  assert.ok(fs.existsSync(path.join(ROOT, wf)), `Missing workflow: ${wf}`)
}

const actualWorkflowFiles = fs
  .readdirSync(path.join(ROOT, '.github/workflows'))
  .filter(f => f.endsWith('.yml') || f.endsWith('.yaml'))
  .sort()
assert.deepEqual(
  actualWorkflowFiles,
  ['ci.yml', 'daily-backup.yml', 'deploy-cloudrun.yml', 'deploy-ecs.yml', 'inside-native-build.yml', 'mobile-android.yml', 'scheduled-jobs.yml'],
  'Exact 7 workflows must exist in .github/workflows/',
)

const ciYml = readRel('.github/workflows/ci.yml')
assert.match(ciYml, /poppler-utils/, 'ci.yml must install poppler-utils')
assert.match(ciYml, /tesseract-ocr/, 'ci.yml must install tesseract-ocr')
assert.match(ciYml, /npm run typecheck/, 'ci.yml must run typecheck')
assert.match(ciYml, /npm run build/, 'ci.yml must run build')
assert.match(ciYml, /web-ui-playwright\.mjs/, 'ci.yml must run Playwright UI verification')
assert.match(ciYml, /verify-postgres:/, 'ci.yml must include verify-postgres job')
assert.match(ciYml, /image:\s*(?:public\.ecr\.aws\/docker\/library\/)?postgres:16\b/, 'ci.yml verify-postgres job must use postgres:16 service container')

const mobileAndroidYml = readRel('.github/workflows/mobile-android.yml')
assert.match(mobileAndroidYml, /mobile-native/, 'mobile-android.yml must build mobile-native/')
assert.match(mobileAndroidYml, /APP_VERSION:\s*['"]4\.16\.0['"]/, 'mobile-android.yml must match v4.16.0')
assert.match(mobileAndroidYml, /APP_BUILD:\s*['"]69['"]/, 'mobile-android.yml must match build 69')
assert.match(mobileAndroidYml, /mobile-latest/, 'mobile-android.yml must publish mobile-latest GitHub Release')
assert.match(mobileAndroidYml, /\/api\/v1\/public\/mobile-release/, 'mobile-android.yml must notify /api/v1/public/mobile-release')
assert.match(mobileAndroidYml, /IS_MAIN=/, 'mobile-android.yml must gate BW_REQUIRE_RELEASE_SIGNING to main branch')
for (const [file, yml, channel] of [['mobile-android.yml', mobileAndroidYml, 'mobile'], ['inside-native-build.yml', readRel('.github/workflows/inside-native-build.yml'), 'inside']] as const) {
  assert.match(yml, /grep -qF "native parts \$RUNTIME"/, `${file} must build a new app file only when the native parts changed`)
  assert.match(yml, /needs\.verify\.outputs\.apk == 'true'/, `${file} must skip the app file otherwise`)
  assert.match(yml, /Made for the native parts \$\{RUNTIME\}/, `${file} must write the native parts into the release, or every merge builds an app file`)
  assert.match(yml, /runtimeVersion: process\.env\.RUNTIME/, `${file} must tell the server which native parts the app file has`)
  assert.match(yml, new RegExp(`publish-app-update\\.mjs ${channel} update`), `${file} must send the small update to the phones`)
}
assert.ok(fs.existsSync(path.join(ROOT, 'mobile-native/package-lock.json')), 'mobile-native/package-lock.json must exist for CI npm ci & Gradle/node cache')

const insideNativeYml = readRel('.github/workflows/inside-native-build.yml')
assert.match(insideNativeYml, /mobile-inside/, 'inside-native-build.yml must build mobile-inside/')
assert.match(insideNativeYml, /APP_VERSION:\s*['"]1\.4\.0['"]/, 'inside-native-build.yml must match v1.4.0')
assert.match(insideNativeYml, /APP_BUILD:\s*['"]16['"]/, 'inside-native-build.yml must match build 16')
assert.match(insideNativeYml, /inside-latest/, 'inside-native-build.yml must publish inside-latest GitHub Release')
assert.match(insideNativeYml, /\/api\/v1\/public\/inside-release/, 'inside-native-build.yml must notify /api/v1/public/inside-release')
assert.match(insideNativeYml, /IS_MAIN=/, 'inside-native-build.yml must gate BW_REQUIRE_RELEASE_SIGNING to main branch')
assert.ok(fs.existsSync(path.join(ROOT, 'mobile-inside/package-lock.json')), 'mobile-inside/package-lock.json must exist for CI npm ci & Gradle/node cache')

const deployEcsYml = readRel('.github/workflows/deploy-ecs.yml')
assert.match(deployEcsYml, /workflow_dispatch/, 'deploy-ecs.yml must support workflow_dispatch')
assert.match(deployEcsYml, /AWS_ROLE_TO_ASSUME/, 'deploy-ecs.yml must authenticate via GitHub OIDC AWS_ROLE_TO_ASSUME')
assert.match(deployEcsYml, /me-central-1/, 'deploy-ecs.yml must target me-central-1')
assert.match(deployEcsYml, /betterway-os/, 'deploy-ecs.yml must update betterway-os ECS service')

const scheduledJobsYml = readRel('.github/workflows/scheduled-jobs.yml')
assert.match(scheduledJobsYml, /30 8 \* \* 1-5/, 'scheduled-jobs.yml must schedule 12:30 PM GST sync')
assert.match(scheduledJobsYml, /0 10 \* \* 1-5/, 'scheduled-jobs.yml must schedule 2:00 PM GST sync')
assert.match(scheduledJobsYml, /if:\s*env\.CRON_SECRET\s*==\s*''[\s\S]*exit 1/, 'scheduled-jobs.yml must fail loud when CRON_SECRET is empty')
assert.match(scheduledJobsYml, /\/api\/v1\/rates\/cron-sync/, 'scheduled-jobs.yml must hit /api/v1/rates/cron-sync')

const dailyBackupYml = readRel('.github/workflows/daily-backup.yml')
assert.match(dailyBackupYml, /0 20 \* \* \*/, 'daily-backup.yml must schedule daily 00:00 GST (20:00 UTC)')
assert.match(dailyBackupYml, /npx tsx scripts\/daily-backup\.ts/, 'daily-backup.yml must run scripts/daily-backup.ts')
assert.doesNotMatch(dailyBackupYml, /upload-artifact/i, 'daily-backup.yml must NEVER upload backup PII as GitHub Actions artifacts')

// ---------------------------------------------------------------------------
// 6. Task 8 Follow-up Sweep: Canonical Package IDs & Webhooks in app-download.ts
// ---------------------------------------------------------------------------
const appDownloadSrc = readRel('src/server/routes/app-download.ts')
assert.match(appDownloadSrc, /com\.betterwaymortgages\.os/, 'app-download.ts must advertise com.betterwaymortgages.os')
assert.match(appDownloadSrc, /com\.betterwaymortgages\.inside/, 'app-download.ts must advertise com.betterwaymortgages.inside')
assert.match(appDownloadSrc, /4\.16\.0/, 'app-download.ts must advertise OS version 4.16.0')
assert.match(appDownloadSrc, /1\.4\.0/, 'app-download.ts must advertise Inside version 1.4.0')
assert.doesNotMatch(appDownloadSrc, /ae\.betterwaymortgages\./, 'app-download.ts must not advertise retired ae.betterwaymortgages.* IDs')

// Live Fastify inject check for /api/public/app/info, /api/v1/public/*-release, /api/inside/update-status
{
  const tmpAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-app-dl-'))
  const prevCwd = process.cwd()
  const prevCmsSecret = process.env.BW_CMS_REVALIDATE_SECRET
  const prevIntakeSecret = process.env.BW_INTAKE_HMAC_SECRET
  const prevDataDir = process.env.DATA_DIR
  process.env.BW_CMS_REVALIDATE_SECRET = ''
  process.env.BW_INTAKE_HMAC_SECRET = 'bw-infra-test-webhook-secret-2026'
  process.env.DATA_DIR = tmpAppDir
  try {
    const { mainDb, openDatabase, runInDb } = await import('../src/server/db')
    const { syncSchema } = await import('../src/server/schema')
    const { seedReference } = await import('../src/server/seed')
    const { createSession } = await import('../src/server/auth')
    const { buildApp, COOKIE } = await import('../src/server/app')
    const db = openDatabase(path.join(tmpAppDir, 'app-dl.db'))
    try {
      await runInDb(db, async () => {
        syncSchema()
        await seedReference()
        const app = await buildApp(db)

        // -------------------------------------------------------------------
        // Nightly backup: private storage only, once a day, tried again after a failure
        // -------------------------------------------------------------------
        {
          const { q } = await import('../src/server/db')
          const { setSettings } = await import('../src/server/settings')
          const { runNightlyBackupJob, lastDailyBackupAt } = await import('../src/server/domain/daily-backup')
          assert.equal(await runNightlyBackupJob(), 'no-storage', 'without private storage nothing is written anywhere')

          const calls: { method: string; url: string; bytes: number }[] = []
          let uploadStatus = 200
          let bucketIsPublic = false
          const store = http.createServer((req, res) => {
            const chunks: Buffer[] = []
            req.on('data', c => chunks.push(c))
            req.on('end', () => {
              calls.push({ method: req.method!, url: req.url!, bytes: Buffer.concat(chunks).length })
              const send = (code: number, json: unknown) => {
                res.writeHead(code, { 'content-type': 'application/json' })
                res.end(JSON.stringify(json))
              }
              if (req.method === 'POST' && req.url === '/storage/v1/bucket') {
                return send(409, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' })
              }
              if (req.method === 'GET') return send(200, { id: 'daily-backups', name: 'daily-backups', public: bucketIsPublic })
              if (uploadStatus !== 200) return send(uploadStatus, { statusCode: String(uploadStatus), error: 'x', message: 'storage is down' })
              return send(200, { Key: 'ok', Id: '1' })
            })
          })
          await new Promise<void>(r => store.listen(0, '127.0.0.1', r))
          setSettings({ supabase_url: `http://127.0.0.1:${(store.address() as AddressInfo).port}`, supabase_service_key: 'test-key' })
          try {
            bucketIsPublic = true
            await assert.rejects(runNightlyBackupJob(), /is public/, 'client data must never go to a public folder')
            assert.ok(!calls.some(c => c.url.startsWith('/storage/v1/object/')), 'nothing may be uploaded to a public folder')
            bucketIsPublic = false

            uploadStatus = 500
            await assert.rejects(runNightlyBackupJob(), /storage is down/)
            assert.equal(lastDailyBackupAt(), null, 'a failed backup must not be recorded as done')

            uploadStatus = 200
            calls.length = 0
            assert.equal(await runNightlyBackupJob(), 'saved', 'the next hour must try again')
            const up = calls.find(c => c.url.startsWith('/storage/v1/object/daily-backups/Betterway-Master-Backup-'))
            assert.ok(up && up.bytes > 5000, 'the workbook must reach the private daily-backups folder')
            assert.ok(lastDailyBackupAt())

            calls.length = 0
            assert.equal(await runNightlyBackupJob(), 'done-before', 'one backup a day')
            assert.equal(calls.length, 0)
          } finally {
            store.close()
            setSettings({ supabase_url: '', supabase_service_key: '' })
            q.run(`DELETE FROM scheduled_runs WHERE job = 'nightly-backup'`)
          }
        }

        const infoRes = await app.inject({ method: 'GET', url: '/api/public/app/info' })
        assert.equal(infoRes.statusCode, 200)
        assert.equal(infoRes.json().packageId, 'com.betterwaymortgages.os')
        assert.equal(infoRes.json().version, '4.16.0')
        assert.equal(infoRes.json().build, 69)

        const mobRes = await app.inject({ method: 'GET', url: '/api/v1/public/mobile-release' })
        assert.equal(mobRes.statusCode, 200)
        assert.equal(mobRes.json().packageId, 'com.betterwaymortgages.os')
        assert.equal(mobRes.json().build, 69)

        const insideRes = await app.inject({ method: 'GET', url: '/api/v1/public/inside-release' })
        assert.equal(insideRes.statusCode, 200)
        assert.equal(insideRes.json().packageId, 'com.betterwaymortgages.inside')
        assert.equal(insideRes.json().version, '1.4.0')
        assert.equal(insideRes.json().build, 16)

        // Unsigned POST to mobile-release must be rejected
        const badPost = await app.inject({
          method: 'POST',
          url: '/api/v1/public/mobile-release',
          payload: { version: '4.2.0', buildNumber: 51 },
        })
        assert.equal(badPost.statusCode, 401)

        // Blank BW_CMS_REVALIDATE_SECRET="" must fall through to BW_INTAKE_HMAC_SECRET
        const mobPayload = JSON.stringify({
          packageId: 'com.betterwaymortgages.os',
          version: '4.2.0',
          buildNumber: 51,
          tag: 'mobile-latest',
          assets: {
            androidApk: {
              name: 'Betterway-Mortgages-Android-v4.2.0.apk',
              url: 'https://github.com/swkpropertiesuae/BETTERWAYOS/releases/download/mobile-latest/Betterway-Mortgages-Android-v4.2.0.apk',
            },
          },
        })
        const mobSig = `sha256=${crypto.createHmac('sha256', process.env.BW_INTAKE_HMAC_SECRET!).update(mobPayload).digest('hex')}`
        const mobPost = await app.inject({
          method: 'POST',
          url: '/api/v1/public/mobile-release',
          headers: { 'content-type': 'application/json', 'x-betterway-signature': mobSig },
          payload: mobPayload,
        })
        assert.equal(mobPost.statusCode, 200, 'Empty BW_CMS_REVALIDATE_SECRET must fall back to BW_INTAKE_HMAC_SECRET')
        assert.equal(mobPost.json().release.build, 51)

        // Owner cookie fallback must enforce X-BW-Client CSRF header
        const ownerRow = db.prepare(`SELECT id FROM users WHERE lower(email) = 'warda@betterwaymortgages.ae'`).get() as { id: number }
        const ownerSess = createSession(ownerRow.id, '127.0.0.1', 'infra-test')
        const noCsrfPost = await app.inject({
          method: 'POST',
          url: '/api/v1/public/mobile-release',
          headers: { cookie: `${COOKIE}=${ownerSess.token}` },
          payload: { version: '4.3.2', buildNumber: 56 },
        })
        assert.equal(noCsrfPost.statusCode, 403, 'Owner cookie release update without X-BW-Client must fail CSRF check')

        const csrfPost = await app.inject({
          method: 'POST',
          url: '/api/v1/public/mobile-release',
          headers: { cookie: `${COOKIE}=${ownerSess.token}`, 'x-bw-client': 'web' },
          payload: { version: '4.3.2', buildNumber: 56 },
        })
        assert.equal(csrfPost.statusCode, 200)
        assert.equal(csrfPost.json().release.build, 56)

        // Signed POST to inside-release must persist and /api/inside/update-status must expose trusted /api/public/inside/apk URL
        const insidePayload = JSON.stringify({
          packageId: 'com.betterwaymortgages.inside',
          version: '1.2.1',
          buildNumber: 6,
          tag: 'inside-latest',
          assets: {
            androidApk: {
              name: 'Betterway-Inside-Android-v1.2.1.apk',
              url: 'https://github.com/swkpropertiesuae/BETTERWAYOS/releases/download/inside-latest/Betterway-Inside-Android-v1.2.1.apk',
            },
          },
        })
        const sig = `sha256=${crypto.createHmac('sha256', process.env.BW_INTAKE_HMAC_SECRET!).update(insidePayload).digest('hex')}`
        const goodPost = await app.inject({
          method: 'POST',
          url: '/api/v1/public/inside-release',
          headers: { 'content-type': 'application/json', 'x-betterway-signature': sig },
          payload: insidePayload,
        })
        assert.equal(goodPost.statusCode, 200)
        assert.equal(goodPost.json().release.build, 6)

        const updatedInside = await app.inject({ method: 'GET', url: '/api/v1/public/inside-release' })
        assert.equal(updatedInside.json().build, 6)
        assert.match(updatedInside.json().androidApkUrl, /\/api\/public\/inside\/apk$/, 'the download link is always our own address')

        const insideStatus = await app.inject({ method: 'GET', url: '/api/inside/update-status' })
        assert.equal(insideStatus.statusCode, 200)
        assert.equal(insideStatus.json().packageId, 'com.betterwaymortgages.inside')
        assert.equal(insideStatus.json().latestVersion, '1.2.1')
        assert.equal(insideStatus.json().latestBuild, 6)
        assert.match(
          insideStatus.json().downloadUrl,
          /^https:\/\/os\.betterwaymortgages\.ae\/api\/public\/inside\/apk$/,
          'inside update-status downloadUrl must point to trusted server /api/public/inside/apk endpoint',
        )
        for (const text of [updatedInside.body, insideStatus.body, goodPost.body, mobPost.body]) assert.doesNotMatch(text, /github|commit|releaseUrl|"tag"/i)

        await app.close()
      })
    } finally {
      db.close()
      mainDb.close()
    }
  } finally {
    process.chdir(prevCwd)
    if (prevCmsSecret === undefined) delete process.env.BW_CMS_REVALIDATE_SECRET
    else process.env.BW_CMS_REVALIDATE_SECRET = prevCmsSecret
    if (prevIntakeSecret === undefined) delete process.env.BW_INTAKE_HMAC_SECRET
    else process.env.BW_INTAKE_HMAC_SECRET = prevIntakeSecret
    if (prevDataDir === undefined) delete process.env.DATA_DIR
    else process.env.DATA_DIR = prevDataDir
    fs.rmSync(tmpAppDir, { recursive: true, force: true })
  }
}

// Verify scripts/daily-backup.ts compiles cleanly and fails loud when cloud storage is absent
{
  const tmpBkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-bk-check-'))
  let failedLoud = false
  try {
    execFileSync(process.execPath, [...process.execArgv, path.join(ROOT, 'scripts', 'daily-backup.ts')], {
      cwd: ROOT,
      env: {
        ...process.env,
        DATA_DIR: tmpBkDir,
        DATABASE_URL: '',
        SUPABASE_URL: '',
        NEXT_PUBLIC_SUPABASE_URL: '',
        SUPABASE_SERVICE_ROLE_KEY: '',
        R2_ACCOUNT_ID: '',
        R2_ACCESS_KEY_ID: '',
        R2_SECRET_ACCESS_KEY: '',
        R2_BUCKET: '',
        R2_ENDPOINT: '',
      },
      stdio: 'pipe',
    })
  } catch (err: any) {
    failedLoud = true
    const stderr = String(err?.stderr ?? '')
    assert.match(stderr, /No private cloud backup storage target configured/i)
  } finally {
    fs.rmSync(tmpBkDir, { recursive: true, force: true })
  }
  assert.equal(failedLoud, true, 'scripts/daily-backup.ts must fail loud when cloud storage secrets are missing')
}

// ---------------------------------------------------------------------------
// 7. Strict Role-Only Documentation Hygiene Across README, SECURITY & docs/*.md
// ---------------------------------------------------------------------------
const REQUIRED_DOCS = [
  'README.md',
  'SECURITY.md',
  'docs/DEPLOY-LIGHTSAIL.md',
  'docs/AWS_CLOUDFLARE_DEPLOYMENT.md',
  'docs/OPERATIONS-RUNBOOK.md',
  'docs/MOBILE-APP.md',
  'docs/WEBSITE_INTEGRATION.md',
  'docs/POSTGRES.md',
  'docs/HISTORY.md',
  'docs/BETTERWAY_OS_LOCKED_BASELINE_RECORD.md',
]

const docFiles = [
  'README.md',
  'SECURITY.md',
  '.env.example',
  ...fs
    .readdirSync(path.join(ROOT, 'docs'))
    .filter(f => f.endsWith('.md'))
    .map(f => `docs/${f}`),
]

for (const reqDoc of REQUIRED_DOCS) {
  assert.ok(docFiles.includes(reqDoc), `Missing required operational doc: ${reqDoc}`)
}

const FORBIDDEN_DOC_PATTERNS: readonly { label: string; re: RegExp }[] = [
  {
    label: 'personal staff name',
    re: /\b(?:warda|shabib|daniel|elton|rahaba|nusrik|asif|reshma|haseeb|talha|fareed|shahid|umar|saifullah|sanket|sanketh|samarth|meenakshi|kapadia|siraj|xavier|azeez|rajan|areeba|hamza)\b/i,
  },
  {
    label: 'personal local path',
    re: /[A-Z]:[\\/]Users[\\/]|\/home\/[a-z0-9_-]+\/|\/Users\/[a-z0-9_-]+\//i,
  },
  {
    label: 'SWK or real-estate brokerage leakage',
    re: /swk|swkproperties|swk\.properties|al\s*saqr|\b51517\b|\bejari\b|\bform\s*a\b|\btrakheesi\b/i,
  },
  {
    label: 'retired Next.js / Amplify references in v5 docs',
    re: /\bNext\.js\s*15\b|AWS Amplify|amplify\.jsonc|\.next\/standalone/i,
  },
]

for (const rel of docFiles) {
  const txt = readRel(rel)
  for (const { label, re } of FORBIDDEN_DOC_PATTERNS) {
    assert.ok(!re.test(txt), `Forbidden ${label} (${re}) found in ${rel}`)
  }
}

assert.match(readRel('SECURITY.md'), /opaque.*session token/i, 'SECURITY.md must describe bw_sid as an opaque DB-backed token')
assert.doesNotMatch(readRel('SECURITY.md'), /HMAC Session Cookies.*bw_sid/i, 'SECURITY.md must not misdescribe bw_sid as HMAC-signed')

console.log(
  `PASS: Task 9 infra-and-docs-hygiene verified (Docker/Compose, start-server.mjs, daily-backup.ts, Lightsail + ECS Fargate UAE stacks, 7 GitHub workflows, app-download package IDs, and ${docFiles.length} role-only docs).`,
)
