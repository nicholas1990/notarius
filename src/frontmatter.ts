// A small front matter reader and writer: flat `key: value` lines only, which is all Notarius pages use.
export type Value = string | number | boolean
export type FrontMatter = {
  data: Record<string, Value>
  body: string
  /** Keys (or lines) that were not flat values, such as lists and nested blocks: they are not read. */
  skipped: string[]
}

function scalar(v: string): Value {
  if (v.startsWith('"')) { try { return JSON.parse(v) } catch { return v } }
  if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) return v.slice(1, -1).replace(/''/g, "'")
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v)
  if (v === 'true') return true
  if (v === 'false') return false
  return v
}

export function parseFrontMatter(text: string): FrontMatter {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!m) return { data: {}, body: text, skipped: [] }
  const data: Record<string, Value> = {}
  const skipped: string[] = []
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#') || /^\s/.test(line)) continue   // blank, comment, or inside a nested block already skipped
    const kv = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(line)
    if (!kv) { skipped.push(line.trim()); continue }
    const v = (kv[2] ?? '').trim()
    if (v === '' || v.startsWith('[') || v.startsWith('{') || v === '|' || v === '>') { skipped.push(kv[1]); continue }
    data[kv[1]] = scalar(v)
  }
  return { data, body: text.slice(m[0].length), skipped }
}

/** A value as it is written in a YAML front matter line. Strings are double-quoted, which is valid YAML. */
export const yamlValue = (v: Value) => (typeof v === 'string' ? JSON.stringify(v) : String(v))
