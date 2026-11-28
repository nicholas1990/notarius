import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { darkShades, fromHsl, isHex, shades, toHsl } from './colors'
import { parseConfig } from './config'
import { MARKER, type Managed, eject, isManaged, stamped, sync } from './managed'

const tmp = () => mkdtempSync(join(tmpdir(), 'notarius-'))

test('colours: hex <-> hsl round trip, and shades go from dark to light', () => {
  for (const hex of ['#d9480f', '#2563eb', '#16a34a', '#808080']) expect(fromHsl(toHsl(hex))).toBe(hex)
  const s = shades('#d9480f'), L = (h: string) => toHsl(h)[2]
  expect(L(s.darkest)).toBeLessThan(L(s.darker)); expect(L(s.darker)).toBeLessThan(L(s.dark)); expect(L(s.dark)).toBeLessThan(L(s.base))
  expect(L(s.base)).toBeLessThan(L(s.light)); expect(L(s.light)).toBeLessThan(L(s.lighter)); expect(L(s.lighter)).toBeLessThan(L(s.lightest))
  expect(L(darkShades('#1e3a8a').base)).toBeGreaterThanOrEqual(0.61)   // a dark accent is lifted for the dark theme
  expect(isHex('#abc')).toBe(false); expect(isHex('#D9480F')).toBe(true)
})

test('config: defaults are filled from the repo, and every problem is listed at once', () => {
  const c = parseConfig({ engine: 'starlight', name: 'demo', repo: 'me/demo', locales: ['en', 'it'] })
  expect(c).toMatchObject({ url: 'https://me.github.io', baseUrl: '/demo/', defaultLocale: 'en', accent: '#2563eb', mermaid: false, search: true, dir: 'docs' })
  expect(() => parseConfig({ engine: 'gatsby', accent: 'red', locales: [], colour: 1 })).toThrow(/engine.*\n.*name.*\n.*accent.*\n.*locales.*\n?.*|unknown key "colour"/s)
  const msg = (() => { try { parseConfig({ engine: 'gatsby', accent: 'red', locales: ['english'], defaultLocale: 'fr', dir: '../x', colour: 1 }) } catch (e) { return (e as Error).message } return '' })()
  for (const part of ['unknown key "colour"', '"engine"', '"name" is required', '"accent"', '"locales"', '"dir"']) expect(msg).toContain(part)
  expect(() => parseConfig({ engine: 'docusaurus', name: 'x', locales: ['en', 'it'], defaultLocale: 'fr' })).toThrow('"defaultLocale"')
  const f = (footer: unknown) => parseConfig({ engine: 'docusaurus', name: 'x', locales: ['en', 'it'], footer }).footer
  expect(f('Same')).toEqual({ en: 'Same', it: 'Same' }); expect(f({ en: 'One' })).toEqual({ en: 'One', it: 'One' }); expect(f({ en: 'One', it: 'Uno' })).toEqual({ en: 'One', it: 'Uno' }); expect(f(undefined)).toBeNull()
  expect(() => f({ it: 'Solo' })).toThrow('default language "en"'); expect(() => f({ en: 'x', fr: 'y' })).toThrow('"fr"'); expect(() => f(3)).toThrow('"footer" must be')
  expect(parseConfig({ engine: 'docusaurus', name: 'x' })).toMatchObject({ branch: 'main', faster: true, trailingSlash: true })
  expect(parseConfig({ engine: 'docusaurus', name: 'x', trailingSlash: false }).trailingSlash).toBe(false)
  expect(() => parseConfig({ engine: 'starlight', name: 'x', trailingSlash: false })).toThrow('not supported by the starlight engine')
  expect(parseConfig({ engine: 'starlight', name: 'x' }).trailingSlash).toBe(true)
})

test('sync: creates, updates only managed files, leaves a file without the marker alone, seeds once', () => {
  const root = tmp()
  const managed: Managed[] = [{ path: 'a/conf.ts', content: 'v1\n', style: 'slash' }]
  const seeds = [{ path: 'a/custom.css', content: 'mine\n' }]
  expect(sync(root, managed, seeds).map((r) => r.status)).toEqual(['created', 'seeded'])
  expect(readFileSync(join(root, 'a/conf.ts'), 'utf8')).toBe(stamped(managed[0])); expect(isManaged(stamped(managed[0]))).toBe(true)
  expect(sync(root, managed, seeds).map((r) => r.status)).toEqual(['unchanged', 'kept'])

  managed[0] = { ...managed[0], content: 'v2\n' }
  writeFileSync(join(root, 'a/custom.css'), 'edited by the user\n')
  expect(sync(root, managed, seeds, { dryRun: true }).map((r) => r.status)).toEqual(['updated', 'kept'])
  expect(readFileSync(join(root, 'a/conf.ts'), 'utf8')).toContain('v1')   // dry run writes nothing
  expect(sync(root, managed, seeds).map((r) => r.status)).toEqual(['updated', 'kept'])
  expect(readFileSync(join(root, 'a/custom.css'), 'utf8')).toBe('edited by the user\n')

  writeFileSync(join(root, 'a/conf.ts'), 'my own config\n')   // no marker: it is the user's now
  expect(sync(root, managed, seeds)[0].status).toBe('yours'); expect(readFileSync(join(root, 'a/conf.ts'), 'utf8')).toBe('my own config\n')
  expect(sync(root, managed, seeds, { force: true })[0].status).toBe('updated')
})

test('eject: removes the marker so the file is the site\'s own, and sync then leaves it alone', () => {
  const root = tmp()
  const managed: Managed[] = [{ path: 'c.css', content: 'body {}\n', style: 'block' }]
  sync(root, managed, [])
  expect(eject(root, managed)).toEqual(['c.css'])
  expect(readFileSync(join(root, 'c.css'), 'utf8')).toBe('body {}\n'); expect(readFileSync(join(root, 'c.css'), 'utf8')).not.toContain(MARKER)
  managed[0] = { ...managed[0], content: 'body { color: red }\n' }
  expect(sync(root, managed, [])[0].status).toBe('yours')
  expect(eject(root, managed)).toEqual([])
  expect(existsSync(join(root, 'nope'))).toBe(false); mkdirSync(join(root, 'nope'))
})

test('astro components: the marker goes inside the frontmatter fence, and eject removes it from there', () => {
  const root = tmp()
  const managed: Managed[] = [{ path: 'F.astro', content: '---\nimport X from "x"\n---\n<X />\n', style: 'astro' }]
  sync(root, managed, [])
  const text = readFileSync(join(root, 'F.astro'), 'utf8')
  expect(text).toBe(`---\n// ${MARKER} (notarius sync). Do not edit: change notarius.json, or put your own rules in a file Notarius does not manage.\nimport X from "x"\n---\n<X />\n`)
  expect(isManaged(text)).toBe(true); expect(sync(root, managed, [])[0].status).toBe('unchanged')
  expect(eject(root, managed)).toEqual(['F.astro'])
  expect(readFileSync(join(root, 'F.astro'), 'utf8')).toBe('---\nimport X from "x"\n---\n<X />\n')
})

test('yaml and json styles: the marker goes inside the front matter or the JSON object, and eject removes it from there', () => {
  const root = tmp()
  const managed: Managed[] = [
    { path: 'p.md', content: '---\ntitle: "T"\n---\n\nbody\n', style: 'yaml' },
    { path: 'c.json', content: '{\n  "label": "L"\n}\n', style: 'json' },
  ]
  sync(root, managed, [])
  const md = readFileSync(join(root, 'p.md'), 'utf8'), json = readFileSync(join(root, 'c.json'), 'utf8')
  expect(md.startsWith(`---\n# ${MARKER}`)).toBe(true); expect(isManaged(md)).toBe(true)
  expect(JSON.parse(json)).toMatchObject({ label: 'L', customProps: { managedBy: expect.stringContaining(MARKER) } }); expect(isManaged(json)).toBe(true)
  expect(sync(root, managed, []).map((r) => r.status)).toEqual(['unchanged', 'unchanged'])
  expect(eject(root, managed).sort()).toEqual(['c.json', 'p.md'])
  expect(readFileSync(join(root, 'p.md'), 'utf8')).toBe('---\ntitle: "T"\n---\n\nbody\n')
  expect(JSON.parse(readFileSync(join(root, 'c.json'), 'utf8'))).toEqual({ label: 'L' })
})
