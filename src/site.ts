import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Config } from './config'
import { syncAssets } from './assets'
import { syncSocial } from './social'
import { listFiles, starterPages } from './content'
import { engineFor } from './engines'
import { type Managed, type Result, type SyncOptions, isManaged, sync } from './managed'

/**
 * Generated pages and categories that carry the marker but that the neutral content no longer asks for:
 * a page that was renamed or deleted in content/ leaves its old generated copy behind.
 */
export function staleFiles(root: string, cfg: Config, managed: Managed[]): string[] {
  const engine = engineFor(cfg.engine)
  const expected = new Set(managed.map((m) => m.path))
  const stale: string[] = []
  for (const l of cfg.locales) {
    const base = engine.generatedRoot(cfg, l)
    for (const rel of listFiles(join(root, base), (n) => n.endsWith('.md') || n === '_category_.json')) {
      const path = join(base, rel)
      if (!expected.has(path) && isManaged(readFileSync(join(root, path), 'utf8'))) stale.push(path)
    }
  }
  return stale
}

/**
 * Syncs a whole site. The starter files go first: the managed files (a sidebar, every generated page) are worked out
 * from what is in the content, so the content has to be there before they are.
 */
export function syncSite(root: string, cfg: Config, opts: SyncOptions = {}): Result[] {
  const engine = engineFor(cfg.engine)
  const seeded = sync(root, [], [...engine.seeds(cfg, root), ...starterPages(cfg, root)], opts)
  const managed = engine.managed(cfg, root)
  const written = sync(root, managed, [], opts)
  const removed = staleFiles(root, cfg, managed).map((path): Result => {
    if (!opts.dryRun) rmSync(join(root, path))
    return { path, status: 'removed' }
  })
  return [...written, ...syncAssets(root, cfg, engine, opts), ...removed, ...seeded]
}

/** syncSite, and then the social card, which is drawn asynchronously. This is what the commands use. */
export async function syncAll(root: string, cfg: Config, opts: SyncOptions = {}): Promise<Result[]> {
  return [...syncSite(root, cfg, opts), ...(await syncSocial(root, cfg, engineFor(cfg.engine), opts))]
}
