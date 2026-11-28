import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'
import type { Config } from './config'
import { isAsset } from './assets'
import { listFiles, listPages, neutralRoot } from './content'
import { pretty } from './engines/common'
import { parseFrontMatter, yamlValue } from './frontmatter'

export type ImportReport = { written: string[]; notes: string[] }

// What a Docusaurus page says that the content model has a word for, and what it does not.
const CARRIED = ['title', 'sidebar_position', 'sidebar_label', 'slug', 'description']

/** One Docusaurus page as a neutral page. `notes` lists what could not be carried, so nothing is lost silently. */
export function pageToNeutral(text: string, rel: string): { content: string; notes: string[] } {
  const { data, body: raw, skipped } = parseFrontMatter(text)
  const notes: string[] = []
  let body = raw.replace(/^\s+/, '')

  // In Docusaurus the front matter title is the sidebar label and the heading is written in the body.
  // In the content model the title IS the heading, and the label is the sidebar name when it differs.
  let title = typeof data.title === 'string' ? data.title : null
  let label = typeof data.sidebar_label === 'string' ? data.sidebar_label : null
  const h1 = /^# +(.+?)[ \t]*(?:\r?\n|$)/.exec(body)
  if (h1) {
    const heading = h1[1].trim()
    body = body.slice(h1[0].length).replace(/^\s+/, '')
    if (!label && title && title !== heading) label = title
    title = heading
  }
  if (!title) title = pretty(posix.basename(rel, '.md'))
  if (label === title) label = null

  const fm = [`title: ${yamlValue(title)}`]
  if (label) fm.push(`label: ${yamlValue(label)}`)
  if (typeof data.sidebar_position === 'number' && Number.isInteger(data.sidebar_position)) fm.push(`order: ${data.sidebar_position}`)
  else if (data.sidebar_position !== undefined) notes.push(`${rel}: sidebar_position "${data.sidebar_position}" is not a whole number`)
  if (typeof data.description === 'string') fm.push(`description: ${yamlValue(data.description)}`)
  if (data.slug === '/') fm.push('home: true')
  else if (data.slug !== undefined) notes.push(`${rel}: slug "${data.slug}" is not carried (addresses follow the folders)`)

  for (const k of Object.keys(data)) if (!CARRIED.includes(k)) notes.push(`${rel}: "${k}" is not carried`)
  for (const k of skipped) notes.push(`${rel}: "${k}" is not a flat value and is not carried`)
  if (/^(import|export) /m.test(body)) notes.push(`${rel}: has import/export lines (MDX): check it by hand`)
  return { content: `---\n${fm.join('\n')}\n---\n\n${body.trimEnd()}\n`, notes }
}

/** A Docusaurus _category_.json as a neutral one: "position" becomes "order". */
export function categoryToNeutral(text: string, rel: string): { content: string; notes: string[] } {
  const notes: string[] = []
  let data: Record<string, unknown> = {}
  try { data = JSON.parse(text) } catch { notes.push(`${rel}: is not valid JSON and was not carried`) }
  const out: Record<string, unknown> = {}
  if (typeof data.label === 'string') out.label = data.label
  if (typeof data.position === 'number') out.order = data.position
  for (const k of Object.keys(data)) if (!['label', 'position'].includes(k)) notes.push(`${rel}: "${k}" is not carried`)
  return { content: JSON.stringify(out, null, 2) + '\n', notes }
}

/**
 * Reads the Docusaurus pages of every language and writes them as neutral content.
 * `source` may contain {locale}; by default it is the layout Notarius itself generates for Docusaurus.
 */
export function importDocusaurus(root: string, cfg: Config, opts: { source?: string; force?: boolean } = {}): ImportReport {
  const template = opts.source ?? join(cfg.dir, 'i18n', '{locale}', 'docusaurus-plugin-content-docs', 'current')
  if (cfg.locales.length > 1 && !template.includes('{locale}')) throw new Error('--source must contain {locale} when the site has more than one language, for example "docs/i18n/{locale}/docusaurus-plugin-content-docs/current"')
  const report: ImportReport = { written: [], notes: [] }

  for (const locale of cfg.locales) {
    const source = resolve(root, template.replaceAll('{locale}', locale))
    if (!existsSync(source)) throw new Error(`No Docusaurus pages for "${locale}" in ${source}`)
    const target = neutralRoot(cfg, locale)
    if (!opts.force && listPages(join(root, target)).length) throw new Error(`${target} already has pages. Use --force to overwrite the ones with the same name.`)

    for (const rel of listFiles(source, () => true)) {
      const from = join(source, rel)
      const out = (path: string, content: string) => {
        const full = join(root, target, path)
        mkdirSync(dirname(full), { recursive: true })
        writeFileSync(full, content)
        report.written.push(join(target, path))
      }
      if (rel.endsWith('.md')) {
        const r = pageToNeutral(readFileSync(from, 'utf8'), `${locale}/${rel}`)
        out(rel, r.content); report.notes.push(...r.notes)
      } else if (rel.endsWith('/_category_.json') || rel === '_category_.json') {
        const r = categoryToNeutral(readFileSync(from, 'utf8'), `${locale}/${rel}`)
        out(rel, r.content); report.notes.push(...r.notes)
      } else if (isAsset(posix.basename(rel))) {
        const full = join(root, target, rel)   // images and other files next to the pages are carried as they are
        mkdirSync(dirname(full), { recursive: true })
        copyFileSync(from, full)
        report.written.push(join(target, rel))
      } else {
        report.notes.push(`${locale}/${rel}: not copied (only .md pages, _category_.json and the files next to them are part of the content model)`)
      }
    }
  }
  return report
}
