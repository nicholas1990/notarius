import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { check } from './check'
import { type Config, parseConfig } from './config'
import { engineFor } from './engines'
import { syncSite } from './site'

const base = { name: 'demo', repo: 'me/demo', accent: '#d9480f', locales: ['en', 'it'], tagline: 'A demo', footer: 'Independent project.' }
const make = (engine: string, extra: object = {}): Config => parseConfig({ engine, ...base, ...extra })
const tmp = () => mkdtempSync(join(tmpdir(), 'notarius-'))
const file = (root: string, p: string) => readFileSync(join(root, p), 'utf8')

function scaffold(cfg: Config) {
  const root = tmp(), engine = engineFor(cfg.engine)
  mkdirSync(join(root, cfg.dir), { recursive: true })
  writeFileSync(join(root, cfg.dir, 'package.json'), JSON.stringify(engine.packageJson(cfg)))
  syncSite(root, cfg)
  return { root, engine }
}

test('docusaurus: config has the languages side by side, the repo, the footer and the theme CSS', () => {
  const cfg = make('docusaurus')
  const { root } = scaffold(cfg)
  const c = file(root, 'docs/docusaurus.config.ts')
  expect(c).toContain('Managed by Notarius')
  expect(c).toContain(`path: "i18n/en/docusaurus-plugin-content-docs/current"`)
  expect(c).toContain(`locales: ["en","it"]`); expect(c).toContain(`"it": {label: "Italiano", htmlLang: "it"}`)
  expect(c).toContain(`organizationName: "me"`); expect(c).toContain(`baseUrl: "/demo/"`); expect(c).toContain('localeDropdown'); expect(c).toContain('Independent project.')
  expect(c).toContain(`'@easyops-cn/docusaurus-search-local'`); expect(c).not.toContain('mermaid')
  const css = file(root, 'docs/src/css/notarius.css')
  expect(css).toContain('--ifm-color-primary: #d9480f;'); expect(css).toContain("[data-theme='dark']")
  expect(file(root, 'docs/i18n/it/docusaurus-plugin-content-docs/current/01-start/intro.md')).toContain('Introduzione')
  for (const l of ['en', 'it']) expect(file(root, `docs/i18n/${l}/docusaurus-plugin-content-docs/current/01-start/intro.md`)).toContain('slug: /')   // every language needs its own home
  rmSync(root, { recursive: true })
})

test('docusaurus: one language has no locale dropdown; mermaid and no search change the themes', () => {
  const c = file(scaffold(make('docusaurus', { locales: ['en'], mermaid: true, search: false })).root, 'docs/docusaurus.config.ts')
  expect(c).not.toContain('localeDropdown'); expect(c).toContain(`themes: ['@docusaurus/theme-mermaid']`); expect(c).toContain('mermaid: true'); expect(c).not.toContain('search-local')
})

test('starlight: config has locales, sidebar from the folders with translated labels, and no root locale', () => {
  const cfg = make('starlight')
  const { root } = scaffold(cfg)
  mkdirSync(join(root, 'docs/src/content/docs/en/02-use'), { recursive: true }); mkdirSync(join(root, 'docs/src/content/docs/it/02-use'), { recursive: true })
  writeFileSync(join(root, 'docs/src/content/docs/en/02-use/_category_.json'), '{"label":"Use it"}')
  writeFileSync(join(root, 'docs/src/content/docs/it/02-use/_category_.json'), '{"label":"Usalo"}')
  syncSite(root, cfg)
  const c = file(root, 'docs/astro.config.mjs')
  expect(c).toContain(`defaultLocale: "en"`); expect(c).toContain(`"it": { label: "Italiano", lang: "it" }`); expect(c).toContain('pagefind: true')
  expect(c).toContain(`{ label: "Start", translations: {"it":"Inizio"}, items: [{ autogenerate: { directory: "01-start" } }] }`)
  expect(c).toContain(`{ label: "Use it", translations: {"it":"Usalo"}, items: [{ autogenerate: { directory: "02-use" } }] }`)
  expect(c).toContain(`href: "https://github.com/me/demo"`)
  expect(file(root, 'docs/src/styles/notarius.css')).toContain('--sl-color-accent: #d9480f;')
  expect(file(root, 'docs/src/content/docs/en/01-start/intro.md')).toContain('title: Introduction')
})

test('check: clean after init; reports out-of-date files, a missing page, a missing dependency', () => {
  const cfg = make('docusaurus', { mermaid: true })
  const { root } = scaffold(cfg)
  expect(check(root, cfg)).toEqual([])

  writeFileSync(join(root, 'docs/src/css/notarius.css'), file(root, 'docs/src/css/notarius.css') + '/* hand edit */\n')
  const en = join(root, 'docs/i18n/en/docusaurus-plugin-content-docs/current')
  writeFileSync(join(en, '01-start/extra.md'), '# Extra\n')
  writeFileSync(join(root, 'docs/package.json'), JSON.stringify({ dependencies: { '@docusaurus/core': '3.10.2', '@docusaurus/preset-classic': '3.10.2' } }))
  const messages = check(root, cfg).map((i) => `${i.level}: ${i.message}`)
  expect(messages).toContain('error: docs/src/css/notarius.css is out of date: run "notarius sync"')
  expect(messages).toContain('error: "it" is missing the page 01-start/extra.md')
  expect(messages).toContain('error: docs/package.json is missing the dependency "@docusaurus/theme-mermaid" that this configuration needs')
  expect(messages.some((m) => m.includes('@easyops-cn/docusaurus-search-local'))).toBe(true)

  syncSite(root, cfg)
  writeFileSync(join(en, '../../../it/docusaurus-plugin-content-docs/current/01-start/extra.md'), '# Extra\n')
  expect(check(root, cfg).filter((i) => i.message.includes('out of date') || i.message.includes('missing the page'))).toEqual([])
})

test('both engines write the same kind of site from the same config', () => {
  for (const id of ['docusaurus', 'starlight']) {
    const cfg = make(id), engine = engineFor(cfg.engine)
    expect(engine.managed(cfg, '/nonexistent').length).toBeGreaterThanOrEqual(2)
    expect(engine.contentRoot(cfg, 'it')).toContain('it')
    expect(engine.requiredDeps(cfg).every((d) => d in (engine.packageJson(cfg).dependencies as object))).toBe(true)
  }
})

test('starlight: the footer text is not lost: it goes in a managed component wrapping the default footer', () => {
  const cfg = make('starlight')
  const { root } = scaffold(cfg)
  const c = file(root, 'docs/astro.config.mjs'), f = file(root, 'docs/src/components/NotariusFooter.astro')
  expect(c).toContain(`components: { Footer: './src/components/NotariusFooter.astro' }`)
  expect(f.startsWith('---\n// Managed by Notarius')).toBe(true)   // the marker sits inside the frontmatter fence
  expect(f).toContain(`import Default from '@astrojs/starlight/components/Footer.astro'`); expect(f).toContain('<p class="notarius-footer">Independent project.</p>')
  expect(file(root, 'docs/src/styles/notarius.css')).toContain('.notarius-footer')
  expect(check(root, cfg)).toEqual([])   // no warning: nothing is ignored any more

  const noFooter = make('starlight', { footer: undefined }), r2 = scaffold(noFooter)
  expect(file(r2.root, 'docs/astro.config.mjs')).not.toContain('components:'); expect(existsSync(join(r2.root, 'docs/src/components/NotariusFooter.astro'))).toBe(false)

  const html = make('starlight', { footer: 'A & B <not html>' })
  expect(file(scaffold(html).root, 'docs/src/components/NotariusFooter.astro')).toContain('A &amp; B &lt;not html&gt;')
})
