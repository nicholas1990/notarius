import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { check } from './check'
import { type Config, parseConfig } from './config'
import { engineFor } from './engines'
import { syncAll } from './site'
import { HEIGHT, SIDECAR, WIDTH, cardSvg, fingerprint, renderCard, syncSocial, wrap } from './social'

const make = (engine: string, extra: object = {}): Config => parseConfig({ engine, name: 'demo', tagline: 'A demo site', repo: 'me/demo', accent: '#d9480f', locales: ['en'], social: true, ...extra })
const tmp = () => mkdtempSync(join(tmpdir(), 'notarius-social-'))
const put = (root: string, p: string, text: string | Uint8Array) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), text) }
const PNG = [137, 80, 78, 71, 13, 10, 26, 10]
const isPng = (b: Uint8Array) => PNG.every((x, i) => b[i] === x)

test('wrap: breaks at words, cuts the last line with an ellipsis, handles empty text', () => {
  expect(wrap('', 38, 1040, 3)).toEqual([])
  expect(wrap('short', 38, 1040, 3)).toEqual(['short'])
  const lines = wrap('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen', 38, 400, 2)
  expect(lines.length).toBe(2); expect(lines[1].endsWith('…')).toBe(true); expect(lines.every((l) => l.length < 30)).toBe(true)
})

test('card: an SVG with the name, tagline and repository, escaped, and a PNG of the right size drawn from it', async () => {
  const cfg = make('docusaurus', { name: 'A & B <site>', tagline: 'Say "hi"' })
  const svg = cardSvg(cfg)
  expect(svg).toContain('A &amp; B &lt;site&gt;'); expect(svg).toContain('Say &quot;hi&quot;'); expect(svg).toContain('github.com/me/demo'); expect(svg).not.toContain('<site>')
  const png = await renderCard(cfg)
  expect(isPng(png)).toBe(true)
  const view = new DataView(png.buffer, png.byteOffset)
  expect([view.getUint32(16), view.getUint32(20)]).toEqual([WIDTH, HEIGHT])   // the IHDR width and height
  expect(Buffer.from(await renderCard(cfg)).equals(Buffer.from(png))).toBe(true)   // drawing is repeatable
  expect(cardSvg(make('starlight', { repo: undefined, url: 'https://example.org' }))).toContain('example.org')
})

test('fingerprint: changes with what the card shows, not with anything else', () => {
  const f = (extra: object = {}) => fingerprint(make('docusaurus', extra))
  expect(f()).toBe(f({ mermaid: true, search: false, llms: true }))
  for (const change of [{ name: 'other' }, { tagline: 'Another' }, { accent: '#2563eb' }, { repo: 'me/other' }]) expect(f(change)).not.toBe(f())
})

test('syncSocial: draws, leaves alone when unchanged, redraws on change, respects a picture of your own, removes when off', async () => {
  for (const id of ['docusaurus', 'starlight']) {
    const cfg = make(id), engine = engineFor(cfg.engine), root = tmp()
    const file = id === 'docusaurus' ? 'docs/static/img/social-card.png' : 'docs/public/social-card.png'
    expect((await syncSocial(root, cfg, engine)).map((r) => r.status)).toEqual(['created'])
    expect(isPng(readFileSync(join(root, file)))).toBe(true); expect(JSON.parse(readFileSync(join(root, 'docs', SIDECAR), 'utf8')).inputs).toBe(fingerprint(cfg))
    expect((await syncSocial(root, cfg, engine)).map((r) => r.status)).toEqual(['unchanged'])
    expect((await syncSocial(root, cfg, engine, { dryRun: true })).map((r) => r.status)).toEqual(['unchanged'])

    const renamed = make(id, { name: 'renamed' })
    expect((await syncSocial(root, renamed, engine, { dryRun: true })).map((r) => r.status)).toEqual(['updated']); expect(JSON.parse(readFileSync(join(root, 'docs', SIDECAR), 'utf8')).inputs).toBe(fingerprint(cfg))   // dry run writes nothing
    expect((await syncSocial(root, renamed, engine)).map((r) => r.status)).toEqual(['updated'])
    expect(check(root, renamed).filter((i) => i.message.includes('social')).length).toBe(0)

    const off = make(id, { social: false })
    expect((await syncSocial(root, off, engine)).map((r) => r.status)).toEqual(['removed']); expect(existsSync(join(root, file))).toBe(false); expect(existsSync(join(root, 'docs', SIDECAR))).toBe(false)
    expect(await syncSocial(root, off, engine)).toEqual([])

    const mine = tmp(); put(mine, file, new Uint8Array([1, 2, 3]))   // a picture the site already had is not overwritten
    expect((await syncSocial(mine, cfg, engine)).map((r) => r.status)).toEqual(['yours']); expect([...readFileSync(join(mine, file))]).toEqual([1, 2, 3])
    expect((await syncSocial(mine, cfg, engine, { force: true })).map((r) => r.status)).toEqual(['updated']); expect(isPng(readFileSync(join(mine, file)))).toBe(true)
  }
})

test('social tags and check: each engine points at the card; check notices a missing, stale or leftover card', async () => {
  const doc = make('docusaurus'), root = tmp()
  put(root, 'docs/package.json', JSON.stringify(engineFor('docusaurus').packageJson(doc)))
  await syncAll(root, doc)
  const c = readFileSync(join(root, 'docs/docusaurus.config.ts'), 'utf8')
  expect(c).toContain(`image: 'img/social-card.png'`); expect(c).toContain(`{name: 'twitter:card', content: 'summary_large_image'}`)
  expect(check(root, doc)).toEqual([])

  expect(check(root, make('docusaurus', { tagline: 'Changed' })).map((i) => i.message)).toContain('docs/static/img/social-card.png is out of date (the name, tagline, colour or repository changed): run "notarius sync"')
  writeFileSync(join(root, 'docs/static/img/social-card.png'), ''); expect(check(root, doc)).toEqual([])   // the bytes are not compared, only what it was drawn from
  const star = make('starlight'), sroot = tmp()
  put(sroot, 'docs/package.json', JSON.stringify(engineFor('starlight').packageJson(star)))
  await syncAll(sroot, star)
  const a = readFileSync(join(sroot, 'docs/astro.config.mjs'), 'utf8')
  expect(a).toContain(`{ tag: 'meta', attrs: { property: 'og:image', content: "https://me.github.io/demo/social-card.png" } }`); expect(a).toContain(`name: 'twitter:card'`)

  const off = make('docusaurus', { social: false })
  expect(check(root, off).map((i) => i.message)).toContain('docs/static/img/social-card.png is still there although "social" is off: run "notarius sync" to remove it')
})
