import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** A file Notarius owns and rewrites on every sync. It carries a first-line marker so it is recognisable. */
export type Managed = { path: string; content: string; style: 'slash' | 'block' | 'astro' | 'yaml' | 'json' | 'raw' }
/** A file written once, when it is missing, and never touched again: from then on it is the site's own. */
export type Seed = { path: string; content: string }

export const MARKER = 'Managed by Notarius'
const NOTE = `${MARKER} (notarius sync). Do not edit: change notarius.json, or put your own rules in a file Notarius does not manage.`

export const header = (style: Managed['style']) => (style === 'block' ? `/* ${NOTE} */\n` : style === 'yaml' ? `# ${NOTE}\n` : `// ${NOTE}\n`)
/**
 * The file as written to disk, with the marker on its first lines: first of all, or, where a file starts with a fence
 * or a brace, just inside it (a front matter, an .astro frontmatter, a JSON object).
 */
export function stamped(f: Managed): string {
  if (f.style === 'astro' || f.style === 'yaml') return `---\n${header(f.style)}${f.content.replace(/^---\n/, '')}`
  if (f.style === 'json') return `{\n  "customProps": { "managedBy": ${JSON.stringify(NOTE)} },\n${f.content.replace(/^\{\n/, '')}`
  if (f.style === 'raw') return f.content   // the content carries the marker itself, on one of its first two lines
  return header(f.style) + f.content
}
export const isManaged = (text: string) => text.split('\n', 2).some((l) => l.includes(MARKER))

export type Status = 'created' | 'updated' | 'unchanged' | 'yours' | 'seeded' | 'kept' | 'removed'
export type Result = { path: string; status: Status }

export type SyncOptions = { dryRun?: boolean; force?: boolean }

function write(root: string, path: string, text: string) {
  const full = join(root, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, text)
}

/**
 * Brings the managed files up to date and plants the seeds.
 * A file without the marker is the site's own: it is left alone and reported as "yours", unless force is set.
 */
export function sync(root: string, managed: Managed[], seeds: Seed[], opts: SyncOptions = {}): Result[] {
  const out: Result[] = []
  for (const f of managed) {
    const want = stamped(f)
    const full = join(root, f.path)
    if (!existsSync(full)) { if (!opts.dryRun) write(root, f.path, want); out.push({ path: f.path, status: 'created' }); continue }
    const have = readFileSync(full, 'utf8')
    if (have === want) { out.push({ path: f.path, status: 'unchanged' }); continue }
    if (!isManaged(have) && !opts.force) { out.push({ path: f.path, status: 'yours' }); continue }
    if (!opts.dryRun) write(root, f.path, want)
    out.push({ path: f.path, status: 'updated' })
  }
  for (const s of seeds) {
    if (existsSync(join(root, s.path))) { out.push({ path: s.path, status: 'kept' }); continue }
    if (!opts.dryRun) write(root, s.path, s.content)
    out.push({ path: s.path, status: 'seeded' })
  }
  return out
}

/** Stops managing the files: removes the marker line, so a later sync leaves them alone. Returns the files released. */
export function eject(root: string, managed: Managed[]): string[] {
  const released: string[] = []
  for (const f of managed) {
    const full = join(root, f.path)
    if (!existsSync(full)) continue
    const text = readFileSync(full, 'utf8')
    if (!isManaged(text)) continue
    const lines = text.split('\n')
    const at = lines.slice(0, 2).findIndex((l) => l.includes(MARKER))
    lines.splice(at, 1)
    writeFileSync(full, lines.join('\n'))
    released.push(f.path)
  }
  return released
}
