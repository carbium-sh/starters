// Offline: scaffolds every bundled template as a user would, and checks what lands on disk, what is printed, what
// the pack step refuses and what the tarball holds. Run with npm test, which bundles the templates first.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, execSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const pkg = fileURLToPath(new URL('..', import.meta.url))
const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: pkg, encoding: 'utf8' }).trim()
const bin = path.join(pkg, 'bin.mjs')
const names = fs.readdirSync(path.join(pkg, 'templates')).sort()
const spec = (name) => JSON.parse(fs.readFileSync(path.join(pkg, 'templates', name, 'starter.json'), 'utf8'))
const made = []
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cca-')); made.push(d); return d }
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
const run = (args, { cwd = tmp(), ua = '' } = {}) => spawnSync(process.execPath, [bin, ...args], {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '', npm_config_user_agent: ua },
})
// Only the project's own ignore rules count, never this machine's global ones.
const git = (cwd, ...args) => spawnSync('git', ['-c', `core.excludesFile=${path.join(cwd, '.none')}`, ...args], {
  cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(cwd, '.none'), GIT_CONFIG_NOSYSTEM: '1' },
})
const tree = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile())
  .map((f) => f.split(path.sep).join('/')).sort() // git speaks /, Windows paths speak \

test('the bundled templates are exactly the starters in the repo', () => {
  const starters = execFileSync('git', ['ls-files', '*/starter.json'], { cwd: repo, encoding: 'utf8' })
    .split('\n').filter((f) => /^[^/]+\/starter\.json$/.test(f)).map((f) => f.split('/')[0]).sort()
  assert.ok(names.length > 0, 'no templates')
  assert.deepEqual(names, starters)
})

for (const name of names) test(`${name}: the scaffold is the committed starter, and keeps .env out of git`, () => {
  const cwd = tmp()
  const r = run(['my-app', '--template', name], { cwd })
  assert.equal(r.status, 0, r.stderr)
  const app = path.join(cwd, 'my-app')
  const committed = execFileSync('git', ['ls-files'], { cwd: path.join(repo, name), encoding: 'utf8' }).split('\n')
    .filter((f) => f && f !== 'starter.json').sort()
  assert.deepEqual(tree(app), committed)
  for (const file of committed) {
    const [got, want] = [path.join(app, file), path.join(repo, name, file)].map((f) => fs.readFileSync(f, 'utf8'))
    if (file === 'package.json' && spec(name).language === 'node') {
      assert.equal(JSON.parse(got).name, 'my-app')
      assert.deepEqual({ ...JSON.parse(got), name: 0 }, { ...JSON.parse(want), name: 0 })
    } else assert.equal(got, want, file)
  }
  git(app, 'init', '-q')
  const ignored = (f) => git(app, 'check-ignore', '-q', f).status === 0
  assert.ok(ignored('.env'), '.env is not ignored')
  assert.ok(ignored('.env.local'), '.env.local is not ignored')
  assert.ok(!ignored('.env.example'), '.env.example is ignored')
})

test('a folder with anything in it, or a file, is refused and left as it was', () => {
  const cwd = tmp()
  fs.mkdirSync(path.join(cwd, 'app')); fs.writeFileSync(path.join(cwd, 'app', '.keep'), 'mine'); fs.writeFileSync(path.join(cwd, 'file'), 'mine')
  for (const target of ['app', 'file']) assert.equal(run([target, '-t', names[0]], { cwd }).status, 1)
  assert.deepEqual(tree(path.join(cwd, 'app')), ['.keep'])
  assert.equal(fs.readFileSync(path.join(cwd, 'file'), 'utf8'), 'mine')
})

test('exit codes: usage errors 2, help and version 0', () => {
  const none = run(['app'])
  assert.equal(none.status, 2) // no terminal and no template: never waits for an answer
  for (const name of names) assert.ok(none.stderr.includes(name), name)
  assert.equal(run(['app', '-t', 'no-such-starter']).status, 2)
  assert.equal(run(['app', '--force']).status, 2)
  assert.equal(run(['-h']).status, 0)
  const v = run(['-v'])
  assert.equal(v.status, 0); assert.equal(v.stdout.trim(), JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version)
  const hint = run(['app', names[0]]) // what npm passes on when -- is left out
  assert.equal(hint.status, 2); assert.match(hint.stderr, /-- --template/)
})

// The Next lines after the scaffold, as printed.
const next = (out) => out.split('\n').slice(out.split('\n').indexOf('Next:') + 1).filter(Boolean).map((l) => l.replace(/^  /, ''))

test("the next steps are the starter's own, for the package manager that ran it", () => {
  const forPm = (c, pm) => pm === 'npm' || !/^npm( |$)/.test(c) ? c : pm === 'yarn' && c === 'npm install' ? 'yarn' : c.replace(/^npm/, pm)
  for (const name of names) {
    const { language, next: steps, env, sidecars = [] } = spec(name)
    for (const [ua, pm] of [['', 'npm'], ['pnpm/11.10.0 npm/? node/v24', 'pnpm'], ['yarn/4.19.0 npm/? node/v24', 'yarn'], ['bun/1.4.5 npm/? node/v24', 'bun']]) {
      const got = next(run(['app', '-t', name], { ua }).stdout)
      const forWindows = (c) => process.platform !== 'win32' ? c : c.replace(/^cp /, 'copy ').replace('python3 -m venv', 'py -m venv')
        .replace('. .venv/bin/activate', '.venv\\Scripts\\activate')
      assert.deepEqual(got, ['cd app', ...steps.map((c) => forWindows(language === 'node' ? forPm(c, pm) : c))], `${name} ${pm}`)
    }
    const text = steps.join('\n')
    const venv = steps.findIndex((c) => /-m venv \.venv/.test(c))
    if (language === 'python') assert.ok(venv >= 0 && venv < steps.findIndex((c) => /pip install/.test(c)), `${name}: no venv before pip`)
    for (const sidecar of sidecars) assert.match(text, new RegExp(sidecar, 'i'), `${name}: says nothing of ${sidecar}`)
    if (!env.some((v) => v.endsWith('_KEY'))) assert.doesNotMatch(text, /\bkey\b/i, `${name} takes no key, yet its steps ask for one`)
  }
})

test('the pack step refuses a starter that would ship a key or a package from elsewhere', () => {
  const root = tmp()
  fs.cpSync(path.join(pkg, 'scripts'), path.join(root, 'create-carbium-app', 'scripts'), { recursive: true })
  const put = (file, body) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), body) }
  const starter = (name, files) => {
    put(`${name}/starter.json`, '{"title":"t","summary":"s","language":"node","plan":"FREE","env":[],"install":[],"run":[],"next":[]}'); put(`${name}/.env.example`, '# names only\nCARBIUM_KEY=\n'); put(`${name}/.gitignore`, '.env\n')
    for (const [file, body] of Object.entries(files)) body === null ? fs.rmSync(path.join(root, name, file)) : put(`${name}/${file}`, body)
  }
  starter('good', { 'package.json': '{"dependencies":{"@carbium/sdk":"^0.1.0"}}', 'requirements.txt': 'carbium[stream]>=0.1,<0.2\n' })
  starter('value', { '.env.example': 'CARBIUM_KEY=abc\n' })
  starter('link', { 'package.json': '{"dependencies":{"@carbium/sdk":"link:../../carbium-js/packages/sdk"}}' })
  starter('nogitignore', { '.gitignore': null })
  starter('pyfile', { 'requirements.txt': 'carbium @ file:///wheels/carbium.whl\n' })
  starter('pygit', { 'requirements.txt': 'git+https://github.com/carbium-sh/carbium-py@main\n' })
  starter('pypath', { 'requirements.txt': '# a local copy\n./carbium-py\n' })
  starter('rspath', { 'Cargo.toml': '[dependencies]\ncarbium = { path = "../carbium-rs", features = ["stream"] }\n' })
  starter('nofields', { 'starter.json': '{"title":"t"}' })
  starter('goreplace', { 'go.mod': 'module x\n\nrequire github.com/carbium-sh/carbium-go v0.1.0\n\nreplace github.com/carbium-sh/carbium-go => ../carbium-go\n' })
  git(root, 'init', '-q'); git(root, 'add', '-A')
  const r = spawnSync(process.execPath, [path.join(root, 'create-carbium-app', 'scripts', 'copy-templates.mjs')], { cwd: root, encoding: 'utf8' })
  assert.equal(r.status, 1)
  for (const want of ['value/.env.example:1 holds a value', 'link/package.json: dependencies takes @carbium/sdk', 'nogitignore has no .gitignore',
    'pyfile/requirements.txt:1', 'pygit/requirements.txt:1', 'pypath/requirements.txt:2', 'rspath/Cargo.toml', 'goreplace/go.mod', 'nofields/starter.json has no summary']) assert.ok(r.stderr.includes(want), `${want}\n${r.stderr}`)
  assert.ok(!r.stderr.includes('good'), r.stderr)
  assert.ok(!fs.existsSync(path.join(root, 'create-carbium-app', 'templates')), 'a refused pack leaves templates behind')
})

test('when npm packs, a starter change not committed, or a commit the leak check refuses, is refused', (t) => {
  if (process.platform === 'win32') return t.skip('the leak check is a bash script') // a Windows pack is refused outright
  const root = tmp()
  fs.cpSync(path.join(pkg, 'scripts'), path.join(root, 'create-carbium-app', 'scripts'), { recursive: true })
  fs.cpSync(path.join(repo, 'scripts', 'leak-check.sh'), path.join(root, 'scripts', 'leak-check.sh'))
  const put = (file, body) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), body) }
  put('one/starter.json', '{"title":"t","summary":"s","language":"node","plan":"FREE","env":[],"install":[],"run":[],"next":[]}')
  put('one/.env.example', 'CARBIUM_KEY=\n'); put('one/.gitignore', '.env\n'); put('one/README.md', '# one\n')
  const commit = () => { git(root, 'add', '-A'); git(root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'c') }
  git(root, 'init', '-q'); commit()
  const pack = () => spawnSync(process.execPath, [path.join(root, 'create-carbium-app', 'scripts', 'copy-templates.mjs')],
    { cwd: root, encoding: 'utf8', env: { ...process.env, npm_lifecycle_event: 'prepack' } })
  assert.equal(pack().status, 0, 'a clean commit packs')
  put('one/README.md', '# one, edited\n')
  const edited = pack()
  assert.equal(edited.status, 1); assert.match(edited.stderr, /not committed/)
  put('one/README.md', `# one\nCARBIUM_KEY=${'c_serv_'}PLANTED${'0'.repeat(8)}\n`); commit()
  const leaked = pack()
  assert.equal(leaked.status, 1); assert.match(leaked.stderr, /leak-check\.sh HEAD refused/)
})

test('the published tarball carries every committed starter file, each .gitignore as _gitignore, and no .env or node_modules', () => {
  // Through a shell: npm is npm.cmd on Windows.
  const [{ files }] = JSON.parse(execSync('npm pack --dry-run --json --ignore-scripts', { cwd: pkg, encoding: 'utf8' }))
  const paths = files.map((f) => f.path)
  const committed = execFileSync('git', ['ls-files', ...names.map((n) => `${n}/`)], { cwd: repo, encoding: 'utf8' }).split('\n').filter(Boolean)
  for (const file of committed) assert.ok(paths.includes(`templates/${file.replace(/(^|\/)\.gitignore$/, '$1_gitignore')}`), file)
  assert.ok(!paths.some((p) => /(^|\/)(\.env|node_modules|\.gitignore)(\/|$)/.test(p)), paths.join('\n'))
})
