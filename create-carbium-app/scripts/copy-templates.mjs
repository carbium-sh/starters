// prepack: copies the files git tracks in every starter (a top-level folder with a starter.json) into templates/, as
// npm will publish them. Each .gitignore is stored as _gitignore, since npm leaves a .gitignore out of a package;
// bin.mjs restores the name. It refuses a starter that takes a Carbium package from anywhere but its registry, an
// .env.example line with a value, a starter without a .gitignore or .env.example, a starter.json without the fields
// bin.mjs prints, and a symlink. When npm packs, it also refuses a starter with changes that are not committed, and a
// HEAD the leak check refuses: npm publishes the working tree, so it must be the commit that was checked.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const pkg = fileURLToPath(new URL('..', import.meta.url))
const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: pkg, encoding: 'utf8' }).trim()
const out = path.join(pkg, 'templates')
const files = execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8' }).split('\0').filter(Boolean)
const starters = files.filter((f) => /^[^/]+\/starter\.json$/.test(f)).map((f) => f.split('/')[0]).sort()
const problems = []
if (process.env.npm_lifecycle_event === 'prepack') {
  if (spawnSync('git', ['diff', '--quiet', 'HEAD', '--', ...starters.map((s) => `${s}/`)], { cwd: repo }).status !== 0) {
    problems.push('a starter has changes that are not committed; commit or stash them first')
  }
  if (spawnSync(path.join(repo, 'scripts', 'leak-check.sh'), ['HEAD'], { cwd: repo, stdio: ['ignore', 'ignore', 'inherit'] }).status !== 0) {
    problems.push('scripts/leak-check.sh HEAD refused the commit')
  }
}
const range = (spec) => /^[\d\s.xX*^~<>=|,!-]+$/.test(spec) && /\d/.test(spec) // a version range, never a path, URL or git
const lines = (body) => body.split(/\r?\n/).map((text, i) => ({ text: text.trim(), n: i + 1 }))

const checks = {
  'starter.json': (file, body) => {
    const json = JSON.parse(body)
    return ['title', 'summary', 'language', 'plan'].filter((k) => typeof json[k] !== 'string')
      .concat(['env', 'install', 'run', 'next'].filter((k) => !Array.isArray(json[k]))).map((k) => `${file} has no ${k}`)
  },
  '.env.example': (file, body) => lines(body).filter(({ text }) => /^(export\s+)?[A-Za-z_]\w*\s*=\s*\S/.test(text))
    .map(({ n }) => `${file}:${n} holds a value; leave every value empty`),
  'package.json': (file, body) => {
    const json = JSON.parse(body)
    return ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
      .filter((field) => json[field]?.['@carbium/sdk'] !== undefined && !range(json[field]['@carbium/sdk']))
      .map((field) => `${file}: ${field} takes @carbium/sdk from "${json[field]['@carbium/sdk']}", not a registry range`)
      .concat(/"@carbium\/sdk"/.test(JSON.stringify([json.overrides, json.resolutions, json.pnpm])) ? [`${file} overrides @carbium/sdk`] : [])
  },
  // Comments stripped; any URL, path, archive or index line refused, and carbium only with a version range.
  'requirements.txt': (file, body) => lines(body).map((l) => ({ ...l, text: l.text.replace(/(^|\s)#.*$/, '').trim() })).filter(({ text }) => text && (
    /^(-e|--editable|-f|--find-links|-i|--index-url|--extra-index-url)\b/.test(text)
    || /:\/\/|^(git\+|[./~\\]|[A-Za-z]:[\\/])|\.(whl|zip|tar\.gz|tgz|tar\.bz2)$/i.test(text)
    || (/^carbium(?![\w.-])/i.test(text) && !range(text.replace(/^carbium(\[[^\]]*\])?/i, '').split(';')[0]))))
    .map(({ n }) => `${file}:${n} takes carbium from somewhere other than PyPI`),
  'pyproject.toml': (file, body) => [...body.matchAll(/["']carbium(\[[^\]]*\])?(\s*[<>=!~@;][^"']*|)["']/gi)].filter((m) => !range(m[2].split(';')[0]))
    .map(() => `${file} takes carbium from somewhere other than PyPI`)
    .concat(/^\s*carbium\s*=\s*\{[^}]*\b(path|git|url|index)\s*=/m.test(body) ? [`${file} has a uv source for carbium`] : []),
  'Cargo.toml': (file, body) => (/^\s*carbium\s*=\s*\{[^}]*\b(path|git)\s*=/m.test(body) || /^\s*\[(patch|dependencies\.carbium)\b/m.test(body)
    || !/^\s*carbium\s*=\s*("|\{[^}]*\bversion\s*=)/m.test(body) && /^\s*carbium\s*=/m.test(body) ? [`${file} takes carbium from somewhere other than crates.io`] : []),
  'go.mod': (file, body) => (/^\s*replace\b/m.test(body) ? [`${file} has a replace`] : []),
}

if (fs.existsSync(out) && !fs.lstatSync(out).isDirectory()) throw new Error(`${out} is not a folder`)
fs.rmSync(out, { recursive: true, force: true }) // this script's own output, never anything else
fs.mkdirSync(out)
for (const starter of starters) {
  const own = files.filter((f) => f.startsWith(`${starter}/`))
  for (const need of ['.gitignore', '.env.example']) if (!own.includes(`${starter}/${need}`)) problems.push(`${starter} has no ${need}`)
  for (const file of own) {
    const base = path.basename(file)
    const source = path.join(repo, file)
    if (fs.lstatSync(source).isSymbolicLink()) { problems.push(`${file} is a symlink`); continue }
    if (['go.work', '.npmrc'].includes(base) || /(^|\/)\.cargo\/config(\.toml)?$/.test(file)) problems.push(`${file} redirects where packages come from`)
    const check = checks[/^requirements.*\.txt$/.test(base) ? 'requirements.txt' : base]
    if (check) problems.push(...check(file, fs.readFileSync(source, 'utf8')))
    const target = path.join(out, path.dirname(file), base === '.gitignore' ? '_gitignore' : base)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(source, target)
  }
}
if (problems.length > 0) {
  fs.rmSync(out, { recursive: true, force: true })
  console.error(`copy-templates: refused\n${problems.map((p) => `  ${p}`).join('\n')}`)
  process.exit(1)
}
console.log(`copy-templates: ${starters.join(', ') || 'no starters'}`)
