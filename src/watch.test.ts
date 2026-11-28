import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseConfig } from './config'
import { syncSite } from './site'
import { type WatchReport, watchSite } from './watch'

const put = (root: string, p: string, text: string) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), text) }
const waitFor = async (cond: () => boolean, ms = 3000) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await Bun.sleep(25); return cond() }

test('watch: syncs at once, then when a page is added, changed or broken, and when it is fixed; stops when asked', async () => {
  const root = mkdtempSync(join(tmpdir(), 'notarius-watch-'))
  const cfg = parseConfig({ engine: 'starlight', name: 'demo', locales: ['en'] })
  put(root, 'notarius.json', JSON.stringify({ engine: 'starlight', name: 'demo', locales: ['en'] }))
  syncSite(root, cfg)
  const gen = join(root, 'docs/src/content/docs/en/01-start/new.md')

  const reports: WatchReport[] = []
  const stop = watchSite(root, (r) => reports.push(r), { debounceMs: 30 })
  expect(await waitFor(() => reports.length === 1)).toBe(true); expect(reports[0].error).toBeNull()   // the first sync happens at once

  put(root, 'docs/content/en/01-start/new.md', '---\ntitle: "New"\n---\n\nHello\n')
  expect(await waitFor(() => existsSync(gen))).toBe(true)
  expect(readFileSync(gen, 'utf8')).toContain('Hello')

  put(root, 'docs/content/en/01-start/new.md', '---\ntitle: "New"\n---\n\nChanged\n')
  expect(await waitFor(() => readFileSync(gen, 'utf8').includes('Changed'))).toBe(true)

  put(root, 'notarius.json', '{ "engine": "gatsby" }')   // a bad config is reported, and watching goes on
  expect(await waitFor(() => reports.some((r) => r.error?.message.includes('"engine" must be one of')))).toBe(true)
  put(root, 'notarius.json', JSON.stringify({ engine: 'starlight', name: 'demo', locales: ['en'] }))
  const count = reports.length
  expect(await waitFor(() => reports.length > count && reports.at(-1)?.error === null)).toBe(true)

  put(root, 'docs/content/en/01-start/new.md', '---\ntitle: "New"\ncolour: red\n---\n\nHello\n')   // sync does not mind, but the problem is reported at once
  expect(await waitFor(() => reports.at(-1)?.issues.some((i) => i.message.includes('unknown front matter key "colour"')) === true)).toBe(true)
  put(root, 'docs/content/en/01-start/new.md', '---\ntitle: "New"\n---\n\nHello\n')
  expect(await waitFor(() => reports.at(-1)?.issues.some((i) => i.message.includes('unknown front matter key')) === false)).toBe(true)   // fixed: the problem is gone

  stop()
  const after = reports.length
  put(root, 'docs/content/en/01-start/late.md', '---\ntitle: "Late"\n---\n\nx\n')
  await Bun.sleep(200)
  expect(reports.length).toBe(after)   // nothing after stop
  expect(existsSync(join(root, 'docs/src/content/docs/en/01-start/late.md'))).toBe(false)
  rmSync(root, { recursive: true })
})
