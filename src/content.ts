import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, posix, relative } from 'node:path'
import type { Config } from './config'
import type { Seed } from './managed'
import { pretty, starter } from './engines/common'
import { parseFrontMatter } from './frontmatter'

/**
 * The content model: the part of a site that belongs to no engine.
 *
 * A page is Markdown with a flat front matter:
 *   title        the page heading (the body has no "# title" of its own)
 *   label        the name in the sidebar, when it differs from the title
 *   order        position among the pages of its folder
 *   description  a short summary
 *   home         true on the one page that is the home of the language
 *   aliases      old addresses of the page, as paths inside the language ("/old-name"), that redirect to it
 * Links to other pages are relative links to their .md files. Sections are folders (01-start, 02-use), each with an
 * optional _category_.json holding its label. Each engine turns this into its own files.
 */
export type Page = {
  locale: string
  /** Path inside the language folder, with forward slashes. */
  rel: string
  title: string | null
  label: string | null
  order: number | null
  description: string | null
  home: boolean
  aliases: string[]
  body: string
  /** What is wrong with the page itself (unknown key, missing title...). */
  problems: string[]
}

export const NEUTRAL_KEYS = ['title', 'label', 'order', 'description', 'home', 'aliases']

/** Where the engine-neutral pages of one language live, relative to the project root. */
export const neutralRoot = (cfg: Config, locale: string) => join(cfg.dir, 'content', locale)

export const pageTitle = (p: Page) => p.title ?? pretty(posix.basename(p.rel, '.md'))

/** Every file under a folder that the filter accepts, as forward-slash paths relative to it, in name order. */
export function listFiles(dir: string, accept: (name: string) => boolean): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n)
      if (statSync(p).isDirectory()) { if (!n.startsWith('.')) walk(p) } else if (accept(n)) out.push(relative(dir, p).split('\\').join('/'))
    }
  }
  walk(dir)
  return out.sort()
}

export const listPages = (dir: string) => listFiles(dir, (n) => /\.(md|mdx)$/.test(n))

function readPage(root: string, cfg: Config, locale: string, rel: string): Page {
  const text = readFileSync(join(root, neutralRoot(cfg, locale), rel), 'utf8')
  const { data, body, skipped } = parseFrontMatter(text)
  const problems: string[] = []
  const str = (k: string) => {
    const v = data[k]
    if (v === undefined) return null
    if (typeof v !== 'string' || !v.trim()) { problems.push(`"${k}" must be a non-empty string`); return null }
    return v
  }
  const title = str('title'), label = str('label'), description = str('description')
  if (!title) problems.push('"title" is required')
  let order: number | null = null
  if (data.order !== undefined) { if (typeof data.order === 'number' && Number.isInteger(data.order)) order = data.order; else problems.push('"order" must be a whole number') }
  let home = false
  if (data.home !== undefined) { if (typeof data.home === 'boolean') home = data.home; else problems.push('"home" must be true or false') }
  const aliases: string[] = []
  if (data.aliases !== undefined) {
    const list = data.aliases
    if (!Array.isArray(list)) problems.push('"aliases" must be a list, like ["/old-name"]')
    else for (const a of list) {
      if (!/^\/?[\w.-]+(\/[\w.-]+)*\/?$/.test(a) || /\.(md|mdx|html)$/.test(a)) problems.push(`alias "${a}" must be a path inside the language, like "/old-name" or "/old/section/page"`)
      else aliases.push(`/${a.replace(/^\/|\/$/g, '')}`)
    }
  }
  for (const k of Object.keys(data)) if (!NEUTRAL_KEYS.includes(k)) problems.push(`unknown front matter key "${k}" (known: ${NEUTRAL_KEYS.join(', ')})`)
  for (const k of skipped) problems.push(`"${k}" is not a flat value: lists and nested blocks are not part of the content model`)
  if (/^\s*#\s+\S/m.test(body.split(/^```/m)[0])) problems.push('the body has a "# heading": the title comes from the front matter, so a body heading would appear twice')
  if (rel.endsWith('.mdx')) problems.push('.mdx pages are not supported: use .md')
  return { locale, rel, title, label, order, description, home, aliases, body, problems }
}

/** Every page of every language, read from the engine-neutral content folders. */
export function loadPages(root: string, cfg: Config): Page[] {
  const pages: Page[] = []
  for (const locale of cfg.locales) for (const rel of listPages(join(root, neutralRoot(cfg, locale)))) pages.push(readPage(root, cfg, locale, rel))
  return pages
}

/**
 * Rewrites the relative links to .md files in a body. `fn` gets the path as written and the #anchor, and returns the
 * new link target, or null to leave the link as it is. Fenced code blocks are left alone.
 */
export function mapLinks(body: string, fn: (path: string, anchor: string) => string | null): string {
  let fence = false
  return body.split('\n').map((line) => {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; return line }
    if (fence) return line
    return line.replace(/\]\(([^)\s#]+\.md)(#[^)\s]*)?\)/g, (all, path: string, anchor: string | undefined) => {
      if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('/')) return all
      const to = fn(path, anchor ?? '')
      return to === null ? all : `](${to})`
    })
  }).join('\n')
}

/**
 * Calls `fn` for every Markdown image whose address is relative (not a URL, not absolute), with its alt text and path.
 * Fenced code blocks are skipped.
 */
export function forEachImage(body: string, fn: (alt: string, path: string) => void): void {
  let fence = false
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue }
    if (fence) continue
    for (const m of line.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(m[2]) && !m[2].startsWith('/') && !m[2].startsWith('#')) fn(m[1], m[2])
    }
  }
}

/** The page a relative link points at, if it exists. */
export function linkTarget(page: Page, path: string, pages: Page[]): Page | undefined {
  const rel = posix.normalize(posix.join(posix.dirname(page.rel), path))
  return pages.find((p) => p.locale === page.locale && p.rel === rel)
}

/** A starter page in every language whose content folder does not exist yet. */
export function starterPages(cfg: Config, root: string): Seed[] {
  const seeds: Seed[] = []
  for (const l of cfg.locales) {
    const dir = neutralRoot(cfg, l)
    if (existsSync(join(root, dir))) continue
    const s = starter(l)
    seeds.push({ path: join(dir, '01-start/_category_.json'), content: JSON.stringify({ label: s.section }, null, 2) + '\n' })
    seeds.push({ path: join(dir, '01-start/intro.md'), content: `---\ntitle: ${JSON.stringify(s.title)}\norder: 1\nhome: true\n---\n\n${s.body}\n` })
  }
  return seeds
}
