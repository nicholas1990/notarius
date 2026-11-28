import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Config } from './config'
import { listFiles, neutralRoot } from './content'
import type { Engine } from './engines'
import type { Result, SyncOptions } from './managed'

/**
 * Files that sit next to the pages in docs/content/<language>/ (images, downloads) and that are not pages themselves.
 * They are copied, byte for byte, to the folder where the engine reads that language, at the same relative path, so a
 * relative link from a page keeps working. Which files Notarius copied is written in a small manifest, so that one
 * that disappears from the content is removed from the site too.
 */
export type Asset = { locale: string; rel: string; from: string }

export const MANIFEST = '.notarius-assets.json'

export const isAsset = (name: string) => !/\.(md|mdx)$/.test(name) && name !== '_category_.json' && !name.startsWith('.')

export function listAssets(root: string, cfg: Config): Asset[] {
  return cfg.locales.flatMap((locale) => {
    const base = join(root, neutralRoot(cfg, locale))
    return listFiles(base, isAsset).map((rel) => ({ locale, rel, from: join(base, rel) }))
  })
}

function readManifest(root: string, dest: string): string[] {
  const file = join(root, dest, MANIFEST)
  if (!existsSync(file)) return []
  try {
    const files = JSON.parse(readFileSync(file, 'utf8')).files
    return Array.isArray(files) ? files.filter((f: unknown): f is string => typeof f === 'string') : []
  } catch { return [] }
}

const manifestText = (files: string[]) => JSON.stringify({ managedBy: 'Managed by Notarius (notarius sync). The files copied from the content folder.', files }, null, 2) + '\n'
const sameBytes = (a: string, b: string) => readFileSync(a).equals(readFileSync(b))

export type AssetProblem = { level: 'error' | 'warn'; message: string }

/** What is wrong with the copied files: missing, out of date, or left over from a file that is gone. */
export function checkAssets(root: string, cfg: Config, engine: Engine): AssetProblem[] {
  const problems: AssetProblem[] = []
  const assets = listAssets(root, cfg)
  for (const locale of cfg.locales) {
    const dest = engine.generatedRoot(cfg, locale)
    const previous = readManifest(root, dest)
    const expected = assets.filter((a) => a.locale === locale)
    for (const a of expected) {
      const to = join(root, dest, a.rel)
      if (!existsSync(to)) problems.push({ level: 'error', message: `${join(dest, a.rel)} is missing: run "notarius sync"` })
      else if (!sameBytes(a.from, to)) problems.push(previous.includes(a.rel)
        ? { level: 'error', message: `${join(dest, a.rel)} is out of date: run "notarius sync"` }
        : { level: 'warn', message: `${join(dest, a.rel)} is not managed by Notarius (it differs from the content file): it is yours to keep in step` })
    }
    for (const rel of previous) if (!expected.some((a) => a.rel === rel) && existsSync(join(root, dest, rel))) problems.push({ level: 'error', message: `${join(dest, rel)} no longer comes from any file in the content: run "notarius sync" to remove it` })
  }
  return problems
}

export function syncAssets(root: string, cfg: Config, engine: Engine, opts: SyncOptions = {}): Result[] {
  const results: Result[] = []
  const assets = listAssets(root, cfg)
  for (const locale of cfg.locales) {
    const dest = engine.generatedRoot(cfg, locale)
    const previous = readManifest(root, dest)
    const expected = assets.filter((a) => a.locale === locale)
    for (const a of expected) {
      const path = join(dest, a.rel), to = join(root, path)
      const exists = existsSync(to)
      if (exists && sameBytes(a.from, to)) { results.push({ path, status: 'unchanged' }); continue }
      if (exists && !previous.includes(a.rel) && !opts.force) { results.push({ path, status: 'yours' }); continue }
      if (!opts.dryRun) { mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, readFileSync(a.from)) }
      results.push({ path, status: exists ? 'updated' : 'created' })
    }
    for (const rel of previous) {
      if (expected.some((a) => a.rel === rel)) continue
      const to = join(root, dest, rel)
      if (existsSync(to)) { if (!opts.dryRun) rmSync(to); results.push({ path: join(dest, rel), status: 'removed' }) }
    }
    const names = expected.map((a) => a.rel).sort()
    const file = join(root, dest, MANIFEST)
    if ((names.length || previous.length) && !opts.dryRun) {
      if (!names.length) rmSync(file, { force: true })
      else if (!existsSync(file) || readFileSync(file, 'utf8') !== manifestText(names)) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, manifestText(names)) }
    }
  }
  return results
}
