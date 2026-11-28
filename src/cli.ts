#!/usr/bin/env bun
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { check } from './check'
import { loadPages } from './content'
import { checkExternalLinks } from './links'
import { CONFIG_FILE, ENGINES, loadConfig, parseConfig } from './config'
import { engineFor } from './engines'
import { importDocusaurus } from './import'
import { type Result, eject } from './managed'
import { syncAll } from './site'
import { watchSite } from './watch'

const HELP = `notarius: one documentation setup for many sites, with the engine of your choice.

Usage: notarius <command> [options]

Commands
  init     Create notarius.json and a starter site.   --engine ${ENGINES.join('|')}  --name  --accent  --locales en,it
                                                       --repo owner/name  --tagline  --url  --dir  --mermaid  --no-search  --no-social
  sync     Generate the engine's pages and config from the content, and plant the starter files that are missing.   --dry-run  --force
  check    Report content problems, broken links, pages missing or not translated, out-of-date files and missing dependencies.   --strict  --links (also ask every external address)
  watch    Keep the site in step: sync now, and again whenever the content or notarius.json changes.
  dev      watch, and start the engine's own development server (npm run start / dev) in the site folder.
  import   Bring an existing Docusaurus site's pages into the content model (docs/content/<language>/).   --from docusaurus  --source <folder>  --force
  eject    Stop managing the files: the site stays as it is, Notarius leaves it alone.

Options for every command: --root <folder> (default: the current folder), --help`

const MARK: Record<Result['status'], string> = { created: '+', updated: '~', unchanged: '=', yours: '!', seeded: '+', kept: '.', removed: '-' }
const NOTE: Partial<Record<Result['status'], string>> = { created: 'created', updated: 'updated', yours: 'not managed, left alone (use --force to take it over)', seeded: 'starter file', removed: 'no longer comes from any page' }

function show(results: Result[], verbose: boolean) {
  for (const r of results) {
    if (!verbose && (r.status === 'unchanged' || r.status === 'kept')) continue
    console.log(`  ${MARK[r.status]} ${r.path}${NOTE[r.status] ? `  (${NOTE[r.status]})` : ''}`)
  }
  const n = (s: Result['status']) => results.filter((r) => r.status === s).length
  console.log(`${n('created') + n('seeded')} created, ${n('updated')} updated, ${n('unchanged') + n('kept')} unchanged${n('removed') ? `, ${n('removed')} removed` : ''}${n('yours') ? `, ${n('yours')} left alone` : ''}`)
}

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      root: { type: 'string' }, help: { type: 'boolean', short: 'h' }, verbose: { type: 'boolean', short: 'v' },
      'dry-run': { type: 'boolean' }, force: { type: 'boolean' }, strict: { type: 'boolean' }, links: { type: 'boolean' },
      engine: { type: 'string' }, from: { type: 'string' }, source: { type: 'string' }, name: { type: 'string' }, accent: { type: 'string' }, locales: { type: 'string' }, repo: { type: 'string' },
      tagline: { type: 'string' }, url: { type: 'string' }, dir: { type: 'string' }, mermaid: { type: 'boolean' }, 'no-search': { type: 'boolean' }, 'no-social': { type: 'boolean' },
    },
  })
  const cmd = positionals[0]
  if (!cmd || values.help || cmd === 'help') { console.log(HELP); return cmd || values.help ? 0 : 1 }
  const root = resolve(values.root ?? process.cwd())

  try {
    if (cmd === 'init') {
      if (existsSync(join(root, CONFIG_FILE))) throw new Error(`${CONFIG_FILE} already exists here. Edit it, then run "notarius sync".`)
      const cfg = parseConfig({
        engine: values.engine ?? 'docusaurus', name: values.name ?? basename(root), accent: values.accent, repo: values.repo, tagline: values.tagline, url: values.url, dir: values.dir,
        locales: values.locales ? values.locales.split(',').map((s) => s.trim()) : undefined, mermaid: values.mermaid, search: values['no-search'] ? false : undefined, social: !values['no-social'],
      })
      const file = {
        engine: cfg.engine, name: cfg.name, ...(cfg.tagline ? { tagline: cfg.tagline } : {}), ...(cfg.repo ? { repo: cfg.repo } : {}), ...(values.url ? { url: cfg.url } : {}),
        accent: cfg.accent, locales: cfg.locales, ...(cfg.dir !== 'docs' ? { dir: cfg.dir } : {}), ...(cfg.mermaid ? { mermaid: true } : {}), ...(cfg.search ? {} : { search: false }), ...(cfg.social ? { social: true } : {}),
      }
      writeFileSync(join(root, CONFIG_FILE), JSON.stringify(file, null, 2) + '\n')
      const engine = engineFor(cfg.engine)
      const pkg = join(root, cfg.dir, 'package.json')
      if (!existsSync(pkg)) { mkdirSync(dirname(pkg), { recursive: true }); writeFileSync(pkg, JSON.stringify(engine.packageJson(cfg), null, 2) + '\n') }
      console.log(`Created ${CONFIG_FILE} (${cfg.engine}, ${cfg.locales.join(', ')}).`)
      show(await syncAll(root, cfg), false)
      console.log(`\nNext: cd ${cfg.dir} && npm install && npm run ${cfg.engine === 'docusaurus' ? 'start' : 'dev'}`)
      return 0
    }

    const cfg = loadConfig(root)
    const engine = engineFor(cfg.engine)

    if (cmd === 'sync') {
      const results = await syncAll(root, cfg, { dryRun: values['dry-run'], force: values.force })
      if (values['dry-run']) console.log('Dry run: nothing was written.')
      show(results, !!values.verbose)
      return 0
    }
    if (cmd === 'check') {
      const issues = check(root, cfg)
      if (values.links) issues.push(...(await checkExternalLinks(cfg, loadPages(root, cfg))))
      for (const i of issues) console.log(`${i.level === 'error' ? 'error' : 'warn '} ${i.message}`)
      const errors = issues.filter((i) => i.level === 'error').length, warns = issues.length - errors
      console.log(issues.length ? `${errors} error(s), ${warns} warning(s)` : 'ok')
      return errors || (values.strict && warns) ? 1 : 0
    }
    if (cmd === 'watch' || cmd === 'dev') {
      const time = () => new Date().toTimeString().slice(0, 8)
      const stop = watchSite(root, ({ results, issues, error }) => {
        if (error) { console.log(`${time()} ${error.message}`); return }
        const changed = results.filter((r) => r.status !== 'unchanged' && r.status !== 'kept')
        const lines = [...changed.map((r) => `${MARK[r.status]} ${r.path}`), ...issues.map((i) => `${i.level === 'error' ? 'error' : 'warn '} ${i.message}`)]
        console.log(`${time()} ${lines.length ? lines.join('\n         ') : 'in step, no problems'}`)
      })
      const child = cmd === 'dev' ? spawn('npm', ['run', cfg.engine === 'docusaurus' ? 'start' : 'dev'], { cwd: join(root, cfg.dir), stdio: 'inherit' }) : null
      console.log(cmd === 'dev' ? `Watching ${join(cfg.dir, 'content')} and running the ${cfg.engine} dev server. Ctrl-C to stop.` : `Watching ${join(cfg.dir, 'content')}. Ctrl-C to stop.`)
      return await new Promise<number>((done) => {
        const end = (code: number) => { stop(); child?.kill(); done(code) }
        process.once('SIGINT', () => end(0)); process.once('SIGTERM', () => end(0))
        child?.once('exit', (code) => end(code ?? 0))
      })
    }
    if (cmd === 'import') {
      if (values.from !== 'docusaurus') throw new Error('Say what to import from: --from docusaurus')
      const r = importDocusaurus(root, cfg, { source: values.source, force: values.force })
      console.log(`Imported ${r.written.length} file(s) into ${join(cfg.dir, 'content')}.`)
      if (r.notes.length) { console.log('Not carried over:'); for (const n of r.notes) console.log(`  - ${n}`) }
      console.log('\nNext: notarius check, then notarius sync.')
      return 0
    }
    if (cmd === 'eject') {
      const released = eject(root, engine.managed(cfg, root))
      for (const p of released) console.log(`  released ${p}`)
      console.log(released.length ? 'Done. These files are yours now; "notarius sync" will leave them alone.' : 'Nothing to release.')
      return 0
    }
    console.error(`Unknown command "${cmd}".\n\n${HELP}`)
    return 1
  } catch (e) {
    console.error((e as Error).message)
    return 1
  }
}

process.exit(await main(process.argv.slice(2)))
