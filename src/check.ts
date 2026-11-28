import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { Config } from './config'
import { engineFor } from './engines'
import { isManaged, stamped } from './managed'

export type Issue = { level: 'error' | 'warn'; message: string }

const PAGE = /\.(md|mdx)$/

/** Every page under a folder, as paths relative to it. Folder metadata (_category_.json) is not a page. */
export function listPages(dir: string): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n)
      if (statSync(p).isDirectory()) { if (!n.startsWith('.')) walk(p) } else if (PAGE.test(n)) out.push(relative(dir, p))
    }
  }
  walk(dir)
  return out.sort()
}

/** What is wrong with a site: out-of-date or missing managed files, missing dependencies, pages missing in a language. */
export function check(root: string, cfg: Config): Issue[] {
  const issues: Issue[] = []
  const engine = engineFor(cfg.engine)

  for (const f of engine.managed(cfg, root)) {
    const full = join(root, f.path)
    if (!existsSync(full)) { issues.push({ level: 'error', message: `${f.path} is missing: run "notarius sync"` }); continue }
    const have = readFileSync(full, 'utf8')
    if (!isManaged(have)) issues.push({ level: 'warn', message: `${f.path} is not managed by Notarius any more (released or replaced): it is yours to keep in step` })
    else if (have !== stamped(f)) issues.push({ level: 'error', message: `${f.path} is out of date: run "notarius sync"` })
  }

  if (cfg.engine === 'starlight' && cfg.footer) issues.push({ level: 'warn', message: '"footer" is ignored by the starlight engine (it has no footer text setting)' })

  const pkgPath = join(root, cfg.dir, 'package.json')
  if (!existsSync(pkgPath)) issues.push({ level: 'warn', message: `${join(cfg.dir, 'package.json')} is missing: the site cannot be built yet` })
  else {
    let pkg: any = {}
    try { pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) } catch { issues.push({ level: 'error', message: `${join(cfg.dir, 'package.json')} is not valid JSON` }) }
    const have = { ...pkg.dependencies, ...pkg.devDependencies }
    for (const dep of engine.requiredDeps(cfg)) if (!have[dep]) issues.push({ level: 'error', message: `${join(cfg.dir, 'package.json')} is missing the dependency "${dep}" that this configuration needs` })
  }

  const base = listPages(join(root, engine.contentRoot(cfg, cfg.defaultLocale)))
  if (!base.length) issues.push({ level: 'error', message: `no pages in ${engine.contentRoot(cfg, cfg.defaultLocale)} (the default language, "${cfg.defaultLocale}")` })
  for (const l of cfg.locales) {
    if (l === cfg.defaultLocale) continue
    const pages = listPages(join(root, engine.contentRoot(cfg, l)))
    for (const p of base) if (!pages.includes(p)) issues.push({ level: 'error', message: `"${l}" is missing the page ${p}` })
    for (const p of pages) if (!base.includes(p)) issues.push({ level: 'warn', message: `"${l}" has ${p}, which "${cfg.defaultLocale}" does not have` })
  }
  return issues
}
