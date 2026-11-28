import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isHex } from './colors'

export const ENGINES = ['docusaurus', 'starlight'] as const
export type EngineId = (typeof ENGINES)[number]

/** What a site is, in the engine-neutral words of notarius.json. */
export type Config = {
  engine: EngineId
  name: string
  tagline: string
  url: string
  baseUrl: string
  repo: string | null
  accent: string
  locales: string[]
  defaultLocale: string
  mermaid: boolean
  search: boolean
  dir: string
  /** The footer text of each language (the same text everywhere when notarius.json gives one string). */
  footer: Record<string, string> | null
  branch: string
  /** Docusaurus only: build with Docusaurus Faster (rspack + swc). */
  faster: boolean
  /** Write llms.txt and llms-full.txt, so assistants can read the docs without parsing HTML. */
  llms: boolean
  /** Draw the picture shown when a page is shared (Open Graph, Twitter card), from the name, tagline and accent colour. */
  social: boolean
  /** Addresses end in a slash (/start/intro/). GitHub Pages serves them that way, so canonical addresses and the sitemap match. */
  trailingSlash: boolean
}

export const CONFIG_FILE = 'notarius.json'

const KEYS = ['engine', 'name', 'tagline', 'url', 'baseUrl', 'repo', 'accent', 'locales', 'defaultLocale', 'mermaid', 'search', 'dir', 'footer', 'branch', 'faster', 'llms', 'social', 'trailingSlash', '$schema']
const LABELS: Record<string, string> = { en: 'English', it: 'Italiano', fr: 'Français', de: 'Deutsch', es: 'Español', pt: 'Português', nl: 'Nederlands' }

export const labelFor = (locale: string) => LABELS[locale] ?? locale
export const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site'

/** Validates a parsed notarius.json and fills the defaults. Throws one error listing every problem. */
export function parseConfig(raw: unknown): Config {
  const problems: string[] = []
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  for (const k of Object.keys(o)) if (!KEYS.includes(k)) problems.push(`unknown key "${k}" (known: ${KEYS.filter((x) => x !== '$schema').join(', ')})`)

  const str = (k: string, fallback?: string) => {
    const v = o[k]
    if (v === undefined || v === null) return fallback
    if (typeof v !== 'string' || !v.trim()) { problems.push(`"${k}" must be a non-empty string`); return fallback }
    return v
  }
  const bool = (k: string, fallback: boolean) => {
    const v = o[k]
    if (v === undefined) return fallback
    if (typeof v !== 'boolean') { problems.push(`"${k}" must be true or false`); return fallback }
    return v
  }

  const engine = str('engine') as EngineId | undefined
  if (!engine || !ENGINES.includes(engine)) problems.push(`"engine" must be one of: ${ENGINES.join(', ')}`)
  const name = str('name')
  if (!name) problems.push('"name" is required')
  const accent = str('accent', '#2563eb')!
  if (!isHex(accent)) problems.push('"accent" must be a colour like #d9480f')

  const repo = str('repo') ?? null
  if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) problems.push('"repo" must look like owner/name')

  let locales = ['en']
  if (o.locales !== undefined) {
    if (!Array.isArray(o.locales) || !o.locales.length || o.locales.some((l) => typeof l !== 'string' || !/^[a-z]{2}(-[A-Z]{2})?$/.test(l))) problems.push('"locales" must be a list of codes like ["en", "it"]')
    else locales = o.locales as string[]
  }
  if (new Set(locales).size !== locales.length) problems.push('"locales" has a duplicate')
  const defaultLocale = str('defaultLocale', locales[0])!
  if (!locales.includes(defaultLocale)) problems.push('"defaultLocale" must be one of "locales"')

  const dir = str('dir', 'docs')!
  if (dir.startsWith('/') || dir.split('/').includes('..')) problems.push('"dir" must be a folder inside the project')

  let footer: Record<string, string> | null = null
  if (o.footer !== undefined && o.footer !== null) {
    if (typeof o.footer === 'string' && o.footer.trim()) footer = Object.fromEntries(locales.map((l) => [l, o.footer as string]))
    else if (o.footer && typeof o.footer === 'object' && !Array.isArray(o.footer)) {
      const map = o.footer as Record<string, unknown>
      for (const [k, v] of Object.entries(map)) {
        if (!locales.includes(k)) problems.push(`"footer" has a text for "${k}", which is not one of "locales"`)
        else if (typeof v !== 'string' || !v.trim()) problems.push(`"footer.${k}" must be a non-empty string`)
      }
      if (typeof map[defaultLocale] !== 'string') problems.push(`"footer" needs a text for the default language "${defaultLocale}"`)
      else footer = Object.fromEntries(locales.map((l) => [l, typeof map[l] === 'string' ? (map[l] as string) : (map[defaultLocale] as string)]))
    } else problems.push('"footer" must be a text, or an object with a text per language')
  }

  const [owner, repoName] = (repo ?? '').split('/')
  const url = str('url', repo ? `https://${owner}.github.io` : 'https://example.com')!
  const baseUrl = str('baseUrl', repo ? `/${repoName}/` : '/')!
  if (!baseUrl.startsWith('/') || !baseUrl.endsWith('/')) problems.push('"baseUrl" must start and end with /')

  if (engine === 'starlight' && o.trailingSlash === false) problems.push('"trailingSlash": false is not supported by the starlight engine (its addresses always end in a slash)')
  if (problems.length) throw new Error(`Invalid ${CONFIG_FILE}:\n- ${problems.join('\n- ')}`)
  return { engine: engine!, name: name!, tagline: str('tagline', '')!, url, baseUrl, repo, accent: accent.toLowerCase(), locales, defaultLocale, mermaid: bool('mermaid', false), search: bool('search', true), dir, footer, branch: str('branch', 'main')!, faster: bool('faster', true), llms: bool('llms', false), social: bool('social', false), trailingSlash: bool('trailingSlash', true) }
}

export function loadConfig(root: string): Config {
  const file = join(root, CONFIG_FILE)
  if (!existsSync(file)) throw new Error(`No ${CONFIG_FILE} in ${root}. Run "notarius init" first.`)
  let raw: unknown
  try { raw = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { throw new Error(`${CONFIG_FILE} is not valid JSON: ${(e as Error).message}`) }
  return parseConfig(raw)
}
