import type { Config } from './config'
import { engineFor } from './engines'
import { type Result, type SyncOptions, sync } from './managed'

/**
 * Syncs a whole site. The starter files go first: some managed files (a sidebar built from the content folders)
 * depend on what is in the content, so they are worked out only once the starter pages exist.
 */
export function syncSite(root: string, cfg: Config, opts: SyncOptions = {}): Result[] {
  const engine = engineFor(cfg.engine)
  const seeded = sync(root, [], engine.seeds(cfg), opts)
  const managed = sync(root, engine.managed(cfg, root), [], opts)
  return [...managed, ...seeded]
}
