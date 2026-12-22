import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.expo',
  '.gradle',
  'superpowers',
])

const SKIP_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
])

const BINARY_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.bmp',
  '.mp4',
  '.mov',
  '.webm',
  '.mp3',
  '.wav',
  '.ogg',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.pdf',
  '.pptx',
  '.docx',
  '.xlsx',
  '.zip',
  '.gz',
  '.tar',
  '.7z',
  '.apk',
  '.aab',
  '.keystore',
  '.jks',
  '.jar',
  '.db',
  '.sqlite',
  '.sqlite3',
  '.bin',
])

interface Violation {
  file: string
  line: number
  rule: string
  snippet: string
}

function toRel(absPath: string): string {
  return path.relative(ROOT, absPath).replace(/\\/g, '/')
}

function isTextCandidate(absPath: string): boolean {
  const base = path.basename(absPath)
  if (SKIP_FILES.has(base)) return false
  const ext = path.extname(base).toLowerCase()
  if (BINARY_EXTS.has(ext)) return false
  return true
}

function collectTextFilesFromDir(relDir: string): string[] {
  const start = path.join(ROOT, relDir)
  if (!fs.existsSync(start)) return []
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      const rel = toRel(full)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        if (rel === 'docs/superpowers' || rel.startsWith('docs/superpowers/')) continue
        if (rel === 'public/legal') continue // licence texts written by others: "form a larger program"
        if (rel.endsWith('/android/build') || rel.endsWith('/android/app/build') || rel.endsWith('/ios/build')) continue
        walk(full)
      } else if (entry.isFile() && isTextCandidate(full)) {
        out.push(rel)
      }
    }
  }
  walk(start)
  return out
}

const AUDIT_DIRS = [
  'src',
  'public',
  'mobile-native',
  'mobile-inside',
  'deploy',
  'infra',
  'scripts',
  'tools',
  '.github',
]

const AUDIT_ROOT_FILES = [
  'README.md',
  'SECURITY.md',
  'package.json',
  'tsconfig.json',
  'Dockerfile',
  'docker-compose.yml',
  '.dockerignore',
  '.env.example',
  'index.html',
  'start.sh',
  'vite.config.ts',
]

const docMarkdownFiles = fs.existsSync(path.join(ROOT, 'docs'))
  ? fs
      .readdirSync(path.join(ROOT, 'docs'), { withFileTypes: true })
      .filter(e => e.isFile() && e.name.toLowerCase().endsWith('.md'))
      .map(e => `docs/${e.name}`)
  : []

const allAuditFiles = Array.from(
  new Set([
    ...AUDIT_DIRS.flatMap(collectTextFilesFromDir),
    ...AUDIT_ROOT_FILES.filter(f => fs.existsSync(path.join(ROOT, f))),
    ...docMarkdownFiles,
  ]),
).sort()

const ALLOWED_GITHUB_SLUG_PREFIXES = ['infra/', '.github/workflows/']
const ALLOWED_GITHUB_SLUG_RE = /(?:https?:\/\/github\.com\/)?swkpropertiesuae\/BETTERWAYOS\b/g

function sanitizeAllowedSlug(rel: string, line: string): string {
  if (ALLOWED_GITHUB_SLUG_PREFIXES.some(p => rel.startsWith(p))) {
    return line.replace(ALLOWED_GITHUB_SLUG_RE, '<GITHUB_REPO_SLUG>')
  }
  return line
}

const FORBIDDEN_CONTENT_RULES: readonly { label: string; re: RegExp }[] = [
  { label: 'forbidden SWK brand token', re: /\bSWK\b/i },
  { label: 'forbidden swk.properties domain', re: /swk\.properties/i },
  { label: 'forbidden swkproperties reference outside GitHub repo slug', re: /swkproperties/i },
  { label: 'forbidden Al Saqr address leakage', re: /Al\s+Saqr/i },
  { label: 'forbidden RERA ORN 51517 leakage', re: /\b51517\b/ },
  { label: 'forbidden Ejari brokerage term', re: /\bEjari\b/i },
  { label: 'forbidden Form A brokerage term', re: /\bForm\s+A\b/i },
  { label: 'forbidden Trakheesi brokerage term', re: /\bTrakheesi\b/i },
  { label: 'retired squircle logo path (public/brand/kit|sovereign)', re: /public\/brand\/(?:kit|sovereign)\b/i },
  { label: 'retired Vercel preview host (betterwayos.vercel.app)', re: /betterwayos\.vercel\.app/i },
  {
    label: 'forbidden SWK staff name leakage',
    re: /\b(?:haseeb|talha|fareed|shahid|umar|saifullah|sanket|sanketh|meenakshi|samarth|areeba|hamza)\b/i,
  },
]

const violations: Violation[] = []

for (const rel of allAuditFiles) {
  const abs = path.join(ROOT, rel)
  const buf = fs.readFileSync(abs)
  // Skip binary files that lack a known binary extension (contains NUL byte)
  if (buf.includes(0)) continue
  const text = buf.toString('utf8')
  const lines = text.split(/\r?\n/)

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx]
    const scrubbed = sanitizeAllowedSlug(rel, rawLine)
    for (const rule of FORBIDDEN_CONTENT_RULES) {
      if (rule.re.test(scrubbed)) {
        violations.push({
          file: rel,
          line: idx + 1,
          rule: rule.label,
          snippet: rawLine.trim().slice(0, 140),
        })
      }
    }
  }
}

// Dead path audit across .github/, package.json, scripts/, docs/*.md, README.md, SECURITY.md, tsconfig.json
const DEAD_PATH_FILES = Array.from(
  new Set([
    ...collectTextFilesFromDir('.github'),
    ...collectTextFilesFromDir('scripts'),
    ...docMarkdownFiles,
    ...['package.json', 'tsconfig.json', 'README.md', 'SECURITY.md'].filter(f => fs.existsSync(path.join(ROOT, f))),
  ]),
).sort()

// Matches dead inside-android directory / workflow references without false-matching APK artifact name "Betterway-Inside-Android-v..."
const DEAD_INSIDE_ANDROID_RE = /(?<!Betterway-)\binside-android(?:\/|-apk\.yml|["'\s,\]]|$)/i
// Matches legacy `mobile/` directory references while ignoring valid `/api/v1/mobile/` URLs and `mobile-native/` / `mobile-inside/`
const DEAD_LEGACY_MOBILE_DIR_RE = /(?:^|[\s"'`(\[])(?:\.\/)?mobile\/|["']mobile["']/

for (const rel of DEAD_PATH_FILES) {
  const lines = fs.readFileSync(path.join(ROOT, rel), 'utf8').split(/\r?\n/)
  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx]
    if (DEAD_INSIDE_ANDROID_RE.test(rawLine)) {
      violations.push({
        file: rel,
        line: idx + 1,
        rule: 'dead inside-android/ path reference',
        snippet: rawLine.trim().slice(0, 140),
      })
    }
    if (DEAD_LEGACY_MOBILE_DIR_RE.test(rawLine)) {
      violations.push({
        file: rel,
        line: idx + 1,
        rule: 'dead legacy mobile/ path reference',
        snippet: rawLine.trim().slice(0, 140),
      })
    }
  }
}

// Structural hygiene checks on disk
for (const retiredDir of [
  'inside-android',
  'mobile',
  'public/brand/kit',
  'public/brand/sovereign',
  'supabase',
]) {
  if (fs.existsSync(path.join(ROOT, retiredDir))) {
    violations.push({
      file: retiredDir,
      line: 0,
      rule: `retired legacy directory still exists on disk (${retiredDir})`,
      snippet: retiredDir,
    })
  }
}

// tests/ must hold ONLY live Betterway OS v5 test suites (zero stale legacy Next.js *.test.ts or setup.ts)
const testEntries = fs.readdirSync(path.join(ROOT, 'tests'))
for (const name of testEntries) {
  if (name.endsWith('.test.ts') || name === 'setup.ts') {
    violations.push({
      file: `tests/${name}`,
      line: 0,
      rule: 'stale legacy Next.js v3 test file remains in tests/',
      snippet: name,
    })
  }
}

if (violations.length > 0) {
  console.error(`FAIL: zero-swk-leak-audit detected ${violations.length} violation(s):`)
  for (const v of violations.slice(0, 60)) {
    console.error(`  - ${v.file}${v.line ? `:${v.line}` : ''} [${v.rule}] :: ${v.snippet}`)
  }
  if (violations.length > 60) {
    console.error(`  ... and ${violations.length - 60} more violation(s).`)
  }
  assert.equal(violations.length, 0, `zero-swk-leak-audit failed with ${violations.length} violation(s)`)
}

console.log(
  `PASS: zero-swk-leak-audit verified (${allAuditFiles.length} text files audited across src/public/mobile-native/mobile-inside/deploy/infra/scripts/tools/.github/docs/root, ${DEAD_PATH_FILES.length} dead-path files verified, 0 legacy tests, 0 retired dirs, 0 violations).`,
)
