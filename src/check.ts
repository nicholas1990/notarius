import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { checkAssets, listAssets } from './assets'
import type { Config } from './config'
import { forEachImage, linkTarget, listPages, loadPages, mapLinks, neutralRoot } from './content'
import { engineFor } from './engines'
import { isManaged, stamped } from './managed'
import { checkSocial } from './social'
import { staleFiles } from './site'

export type Issue = { level: 'error' | 'warn'; message: string }

/**
 * What is wrong with a site: pages that break the content model, broken links, pages missing in a language,
 * out-of-date or missing generated files, and missing npm dependencies.
 */
export function check(root: string, cfg: Config): Issue[] {
  const issues: Issue[] = []
  const engine = engineFor(cfg.engine)

  const pages = loadPages(root, cfg)
  const where = (p: { locale: string; rel: string }) => `${neutralRoot(cfg, p.locale)}/${p.rel}`
  for (const p of pages) {
    for (const problem of p.problems) issues.push({ level: 'error', message: `${where(p)}: ${problem}` })
    mapLinks(p.body, (path) => {
      if (!linkTarget(p, path, pages)) issues.push({ level: 'error', message: `${where(p)}: broken link to ${path}` })
      return null
    })
  }
  const seen = new Map<string, string>()
  for (const p of pages) for (const a of p.aliases) {
    const key = `${p.locale}${a}`, other = seen.get(key)
    if (other) issues.push({ level: 'error', message: `${where(p)}: the alias ${a} is already used by ${other}` })
    else seen.set(key, p.rel)
  }
  const assets = listAssets(root, cfg)
  for (const p of pages) {
    forEachImage(p.body, (alt, path) => {
      const rel = posix.normalize(posix.join(posix.dirname(p.rel), path.split(/[?#]/)[0]))
      if (!assets.some((a) => a.locale === p.locale && a.rel === rel)) issues.push({ level: 'error', message: `${where(p)}: broken image ${path}` })
      if (!alt.trim()) issues.push({ level: 'warn', message: `${where(p)}: the image ${path} has no alt text` })
    })
  }
  issues.push(...checkAssets(root, cfg, engine), ...checkSocial(root, cfg, engine))
  for (const l of cfg.locales) {
    const homes = pages.filter((p) => p.locale === l && p.home)
    if (homes.length > 1) issues.push({ level: 'error', message: `"${l}" has ${homes.length} pages marked home: ${homes.map((h) => h.rel).join(', ')}` })
    else if (!homes.length && pages.some((p) => p.locale === l)) issues.push({ level: 'warn', message: `"${l}" has no page marked home: true` })
  }
  if (cfg.engine === 'starlight') for (const p of pages) if (!p.rel.includes('/') && !p.home) issues.push({ level: 'warn', message: `${where(p)} is not in a section folder, so the starlight sidebar will not list it` })

  for (const p of pages) {
    if (p.locale === cfg.defaultLocale) continue
    const original = pages.find((o) => o.locale === cfg.defaultLocale && o.rel === p.rel)
    if (original && p.body.trim().length > 40 && p.body.trim() === original.body.trim()) issues.push({ level: 'warn', message: `${where(p)} has the same text as "${cfg.defaultLocale}": not translated yet?` })
  }

  const base = pages.filter((p) => p.locale === cfg.defaultLocale).map((p) => p.rel)
  if (!base.length) issues.push({ level: 'error', message: `no pages in ${neutralRoot(cfg, cfg.defaultLocale)} (the default language, "${cfg.defaultLocale}")` })
  for (const l of cfg.locales) {
    if (l === cfg.defaultLocale) continue
    const there = listPages(join(root, neutralRoot(cfg, l)))
    for (const p of base) if (!there.includes(p)) issues.push({ level: 'error', message: `"${l}" is missing the page ${p}` })
    for (const p of there) if (!base.includes(p)) issues.push({ level: 'warn', message: `"${l}" has ${p}, which "${cfg.defaultLocale}" does not have` })
  }

  const managed = engine.managed(cfg, root)
  for (const f of managed) {
    const full = join(root, f.path)
    if (!existsSync(full)) { issues.push({ level: 'error', message: `${f.path} is missing: run "notarius sync"` }); continue }
    const have = readFileSync(full, 'utf8')
    if (!isManaged(have)) issues.push({ level: 'warn', message: `${f.path} is not managed by Notarius any more (released or replaced): it is yours to keep in step` })
    else if (have !== stamped(f)) issues.push({ level: 'error', message: `${f.path} is out of date: run "notarius sync"` })
  }
  for (const path of staleFiles(root, cfg, managed)) issues.push({ level: 'error', message: `${path} no longer comes from any page: run "notarius sync" to remove it` })

  const pkgPath = join(root, cfg.dir, 'package.json')
  if (!existsSync(pkgPath)) issues.push({ level: 'warn', message: `${join(cfg.dir, 'package.json')} is missing: the site cannot be built yet` })
  else {
    let pkg: any = {}
    try { pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) } catch { issues.push({ level: 'error', message: `${join(cfg.dir, 'package.json')} is not valid JSON` }) }
    const have = { ...pkg.dependencies, ...pkg.devDependencies }
    for (const dep of engine.requiredDeps(cfg, pages)) if (!have[dep]) issues.push({ level: 'error', message: `${join(cfg.dir, 'package.json')} is missing the dependency "${dep}" that this configuration needs` })
  }
  return issues
}
