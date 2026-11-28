import type { Config, EngineId } from '../config'
import type { Managed, Seed } from '../managed'

/** What an engine must provide. Everything above this line (config, sync, check) is engine-neutral. */
export interface Engine {
  id: EngineId
  /** Files Notarius owns and rewrites. May read the site's content folders (to build a sidebar, for instance). */
  managed(cfg: Config, root: string): Managed[]
  /** Files written once, when missing: starter pages, a favicon, the user's own CSS. */
  seeds(cfg: Config): Seed[]
  /** The package.json written by `init` (never touched by sync). */
  packageJson(cfg: Config): Record<string, unknown>
  /** npm packages that must be in the site's package.json for this configuration to build. */
  requiredDeps(cfg: Config): string[]
  /** Folder holding the pages of one language, relative to the project root. */
  contentRoot(cfg: Config, locale: string): string
}
