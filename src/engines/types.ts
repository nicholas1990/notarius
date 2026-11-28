import type { Config, EngineId } from '../config'
import type { Page } from '../content'
import type { Managed, Seed } from '../managed'

/** What an engine must provide. Everything above this line (config, content model, sync, check) is engine-neutral. */
export interface Engine {
  id: EngineId
  /**
   * Files Notarius owns and rewrites: the engine's config and theme, and every page and category of the site,
   * translated from the neutral content into what the engine reads. May read the content (to build a sidebar).
   */
  managed(cfg: Config, root: string): Managed[]
  /** Files written once, when missing: the user's own CSS, a favicon. */
  seeds(cfg: Config, root: string): Seed[]
  /** Where the social card picture is written, relative to the project root. */
  socialCard(cfg: Config): { file: string }
  /** The package.json written by `init` (never touched by sync). */
  packageJson(cfg: Config): Record<string, unknown>
  /** npm packages that must be in the site's package.json for this configuration to build. */
  requiredDeps(cfg: Config, pages: Page[]): string[]
  /** Folder where the engine reads the pages of one language, relative to the project root: generated, do not edit. */
  generatedRoot(cfg: Config, locale: string): string
}
