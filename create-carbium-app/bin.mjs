#!/usr/bin/env node
// Copies one Carbium starter, bundled in this package, into a new empty folder. It never installs, never runs git,
// never overwrites a file and never asks for a key.
import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const TEMPLATES = fileURLToPath(new URL('./templates/', import.meta.url))
const { version } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const templates = fs.readdirSync(TEMPLATES).sort().map((name) => ({
  name, ...JSON.parse(fs.readFileSync(path.join(TEMPLATES, name, 'starter.json'), 'utf8')),
}))
const list = templates.map((t) => `  ${t.name.padEnd(18)} ${t.summary} (${t.plan} plan)`).join('\n')
const usage = `Usage: create-carbium-app [folder] [--template <name>]

Copies a Carbium starter into a new, empty folder. In a terminal it asks for what is missing.

Options:
  -t, --template <name>  the starter to copy
  -h, --help             print this help
  -v, --version          print the version

Templates:
${list}
`
const stop = (code, message) => { process.stderr.write(`${message}\n`); process.exit(code) }

let values, positionals
try {
  ;({ values, positionals } = parseArgs({ allowPositionals: true, options: {
    template: { type: 'string', short: 't' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
  } }))
} catch (error) { stop(2, `${error.message}\n\n${usage}`) }
if (values.help) { process.stdout.write(usage); process.exit(0) }
if (values.version) { process.stdout.write(`${version}\n`); process.exit(0) }
if (positionals.length > 1) {
  // Without --, npm create keeps --template for itself and passes the name on as a second folder.
  stop(2, templates.some((t) => positionals.includes(t.name))
    ? `npm reads --template itself. Put -- before it: npm create carbium-app@latest ${positionals[0]} -- --template <name>`
    : `Give one folder, not ${positionals.length}.\n\n${usage}`)
}
if (values.template !== undefined && !templates.some((t) => t.name === values.template)) {
  stop(2, `No template named "${values.template}". Templates:\n${list}`)
}

let folder = positionals[0]
let name = values.template
console.log(`create-carbium-app ${version}`)
if (process.stdin.isTTY && process.stdout.isTTY && !process.env.CI && (!folder || !name)) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  let asking = true
  rl.on('SIGINT', () => { process.stdout.write('\n'); process.exit(130) })
  rl.on('close', () => { if (asking) process.exit(130) }) // Ctrl-D
  folder ||= (await rl.question('Project folder (carbium-app): ')).trim() || 'carbium-app'
  while (!name) {
    console.log(templates.map((t, i) => `  ${i + 1}. ${t.name.padEnd(18)} ${t.summary} (${t.plan} plan)`).join('\n'))
    const answer = (await rl.question(`Template, 1 to ${templates.length}: `)).trim()
    name = (templates[Number(answer) - 1] ?? templates.find((t) => t.name === answer))?.name
  }
  asking = false
  rl.close()
}
if (!name) stop(2, `Pick a template with --template <name>:\n${list}`)
folder ||= 'carbium-app'
const template = templates.find((t) => t.name === name)

const root = path.resolve(folder)
try {
  if (fs.readdirSync(root).length > 0) stop(1, `${folder} is not empty. Pick a new folder; nothing was written.`)
} catch (error) {
  if (error.code === 'ENOTDIR') stop(1, `${folder} is a file. Pick a new folder; nothing was written.`)
  if (error.code !== 'ENOENT') stop(1, `Cannot read ${folder}: ${error.message}`)
}

const packageName = path.basename(root).trim().toLowerCase().replace(/\s+/g, '-').replace(/^[._]+/, '')
  .replace(/[^a-z\d\-~]+/g, '-') || 'carbium-app'
const from = path.join(TEMPLATES, name)
const copy = (dir) => {
  fs.mkdirSync(path.join(root, dir), { recursive: true })
  for (const entry of fs.readdirSync(path.join(from, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name)
    const target = path.join(root, dir, entry.name === '_gitignore' ? '.gitignore' : entry.name)
    if (rel === 'starter.json') continue
    if (entry.isDirectory()) copy(rel)
    else if (rel === 'package.json' && template.language === 'node') {
      const text = fs.readFileSync(path.join(from, rel), 'utf8').replace(/"name"\s*:\s*"[^"]*"/, `"name": ${JSON.stringify(packageName)}`)
      fs.writeFileSync(target, text, { flag: 'wx' })
    } else fs.copyFileSync(path.join(from, rel), target, fs.constants.COPYFILE_EXCL)
  }
}
try { copy('') } catch (error) { stop(1, `Stopped: ${error.message}. What was written is left as it is.`) }

// The starter's own next steps (its README's), with npm swapped for the package manager that ran this.
const agent = (process.env.npm_config_user_agent ?? '').split('/')[0]
const pm = ['pnpm', 'yarn', 'bun'].includes(agent) ? agent : 'npm'
const forPm = (command) => template.language !== 'node' || pm === 'npm' || !/^npm( |$)/.test(command) ? command
  : pm === 'yarn' && command === 'npm install' ? 'yarn' : `${pm}${command.slice(3)}`
const forWindows = (command) => process.platform !== 'win32' ? command : command.replace(/^cp /, 'copy ')
  .replace('python3 -m venv', 'py -m venv').replace('. .venv/bin/activate', '.venv\\Scripts\\activate')
const relative = path.relative(process.cwd(), root)
const lines = [relative && `cd ${/\s/.test(relative) ? `"${relative}"` : relative}`, ...template.next.map((c) => forWindows(forPm(c)))]
  .filter(Boolean)
console.log(`Created ${relative || '.'} from the ${name} starter.\n\nNext:\n${lines.map((l) => `  ${l}`).join('\n')}`)
