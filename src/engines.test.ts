import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { MANIFEST } from './assets'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { check } from './check'
import { type Config, parseConfig } from './config'
import { engineFor } from './engines'
import { syncSite } from './site'

const base = { name: 'demo', repo: 'me/demo', accent: '#d9480f', locales: ['en', 'it'], tagline: 'A demo', footer: 'Independent project.' }
const make = (engine: string, extra: object = {}): Config => parseConfig({ engine, ...base, ...extra })
const tmp = () => mkdtempSync(join(tmpdir(), 'notarius-'))
const file = (root: string, p: string) => readFileSync(join(root, p), 'utf8')
const put = (root: string, p: string, text: string) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), text) }
const DOC = 'docs/i18n/en/docusaurus-plugin-content-docs/current'
const STAR = 'docs/src/content/docs/en'

function scaffold(cfg: Config) {
  const root = tmp(), engine = engineFor(cfg.engine)
  mkdirSync(join(root, cfg.dir), { recursive: true })
  writeFileSync(join(root, cfg.dir, 'package.json'), JSON.stringify(engine.packageJson(cfg)))
  syncSite(root, cfg)
  return { root, engine }
}

// A small site in the neutral content model, written into a scaffolded project.
function writeSite(root: string) {
  put(root, 'docs/content/en/01-start/intro.md', '---\ntitle: "reddit-mcp"\nlabel: "Introduction"\norder: 1\nhome: true\ndescription: "What it is"\n---\n\nSee [the setup](./setup.md#install) and [the guide](../02-use/guide.md).\n\n:::info\nRead-only.\n:::\n\n:::warning\nCareful.\n:::\n\n```md\n:::info\n[x](./setup.md)\n```\n')
  put(root, 'docs/content/en/01-start/setup.md', '---\ntitle: "Setup"\norder: 2\n---\n\nInstall it.\n')
  put(root, 'docs/content/en/02-use/_category_.json', '{\n  "label": "Use it",\n  "order": 2\n}\n')
  put(root, 'docs/content/en/02-use/guide.md', '---\ntitle: "Guide"\n---\n\nBack to [intro](../01-start/intro.md).\n')
  for (const p of ['01-start/intro.md', '01-start/setup.md', '02-use/guide.md']) put(root, `docs/content/it/${p}`, file(root, `docs/content/en/${p}`).replace('Read-only.', 'Sola lettura.'))
  put(root, 'docs/content/it/02-use/_category_.json', '{\n  "label": "Uso"\n}\n')
}

test('docusaurus: config, theme and the starter page generated from the neutral content', () => {
  const cfg = make('docusaurus')
  const { root } = scaffold(cfg)
  const c = file(root, 'docs/docusaurus.config.ts')
  expect(c).toContain('Managed by Notarius'); expect(c).toContain(`path: "i18n/en/docusaurus-plugin-content-docs/current"`)
  expect(c).toContain('trailingSlash: true,')   // explicit, as Docusaurus recommends on GitHub Pages
  expect(c).toContain(`locales: ["en","it"]`); expect(c).toContain(`"it": {label: "Italiano", htmlLang: "it"}`)
  expect(c).toContain(`organizationName: "me"`); expect(c).toContain(`baseUrl: "/demo/"`); expect(c).toContain('localeDropdown'); expect(c).toContain('Independent project.')
  expect(c).toContain(`'@easyops-cn/docusaurus-search-local'`); expect(c).not.toContain('mermaid')
  expect(file(root, 'docs/src/css/notarius.css')).toContain('--ifm-color-primary: #d9480f;')

  expect(file(root, 'docs/content/it/01-start/intro.md')).toContain('title: "Introduzione"')   // the neutral page, yours
  const page = file(root, `${DOC}/01-start/intro.md`)
  expect(page).toContain('Managed by Notarius'); expect(page).toContain('title: "Introduction"'); expect(page).toContain('sidebar_position: 1'); expect(page).toContain('slug: /'); expect(page).toContain('# Introduction\n')
  expect(file(root, 'docs/i18n/it/docusaurus-plugin-content-docs/current/01-start/intro.md')).toContain('# Introduzione')
  const cat = JSON.parse(file(root, `${DOC}/01-start/_category_.json`))
  expect(cat.label).toBe('Start'); expect(cat.customProps.managedBy).toContain('Managed by Notarius')
  rmSync(root, { recursive: true })
})

test('docusaurus: one language has no locale dropdown; mermaid and no search change the themes', () => {
  const c = file(scaffold(make('docusaurus', { locales: ['en'], mermaid: true, search: false })).root, 'docs/docusaurus.config.ts')
  expect(c).not.toContain('localeDropdown'); expect(c).toContain(`themes: ['@docusaurus/theme-mermaid']`); expect(c).toContain('mermaid: true'); expect(c).not.toContain('search-local')
})

test('docusaurus: the label becomes the front matter title, the title becomes the heading, order and category position are carried', () => {
  const cfg = make('docusaurus'), { root } = scaffold(cfg)
  writeSite(root); syncSite(root, cfg)
  const intro = file(root, `${DOC}/01-start/intro.md`)
  expect(intro).toContain('title: "Introduction"'); expect(intro).toContain('# reddit-mcp\n'); expect(intro).toContain('description: "What it is"'); expect(intro).toContain('slug: /')
  expect(intro).toContain('[the setup](./setup.md#install)')   // Docusaurus reads the neutral links as they are
  expect(intro).toContain(':::info'); expect(intro).toContain(':::warning')
  expect(JSON.parse(file(root, `${DOC}/02-use/_category_.json`))).toMatchObject({ label: 'Use it', position: 2 })
  expect(file(root, `${DOC}/02-use/guide.md`)).toContain('title: "Guide"')
})

test('starlight: the same neutral pages become index.md, sidebar order/label, site links and asides', () => {
  const cfg = make('starlight'), { root } = scaffold(cfg)
  writeSite(root); syncSite(root, cfg)
  expect(existsSync(join(root, `${STAR}/index.md`))).toBe(true); expect(existsSync(join(root, `${STAR}/01-start/intro.md`))).toBe(false)   // the home page is the language's index
  const home = file(root, `${STAR}/index.md`)
  expect(home).toContain('title: "reddit-mcp"'); expect(home).toContain('description: "What it is"'); expect(home).toContain('sidebar:\n  order: 1\n  label: "Introduction"')
  expect(home).toContain('[the setup](/demo/en/01-start/setup/#install)'); expect(home).toContain('[the guide](/demo/en/02-use/guide/)')
  expect(home).toContain(':::note\nRead-only.'); expect(home).toContain(':::caution\nCareful.'); expect(home).not.toContain('# reddit-mcp')
  expect(home).toContain('```md\n:::info\n[x](./setup.md)\n```')   // a code block is left exactly as written
  expect(file(root, `${STAR}/02-use/guide.md`)).toContain('[intro](/demo/en/)')   // a link to the home page is the language root
  expect(file(root, 'docs/src/content/docs/it/index.md')).toContain(':::note\nSola lettura.')

  const c = file(root, 'docs/astro.config.mjs')
  expect(c).toContain(`trailingSlash: 'always'`)
  expect(c).toContain(`defaultLocale: "en"`); expect(c).toContain(`"it": { label: "Italiano", lang: "it" }`); expect(c).toContain('pagefind: true')
  expect(c).toContain(`{ slug: 'index' },`)
  expect(c).toContain(`{ label: "Start", translations: {"it":"Inizio"}, items: [{ autogenerate: { directory: "01-start" } }] }`)
  expect(c).toContain(`{ label: "Use it", translations: {"it":"Uso"}, items: [{ autogenerate: { directory: "02-use" } }] }`)
  expect(c).toContain(`href: "https://github.com/me/demo"`)
  expect(file(root, 'docs/src/styles/notarius.css')).toContain('--sl-color-accent: #d9480f;')
})

test('starlight: the footer text is not lost: it goes in a managed component wrapping the default footer, per language', () => {
  const cfg = make('starlight', { footer: { en: 'Independent project.', it: 'Progetto indipendente.' } })
  const { root } = scaffold(cfg)
  const c = file(root, 'docs/astro.config.mjs'), f = file(root, 'docs/src/components/NotariusFooter.astro')
  expect(c).toContain(`components: { Footer: './src/components/NotariusFooter.astro' }`)
  expect(f.startsWith('---\n// Managed by Notarius')).toBe(true)   // the marker sits inside the frontmatter fence
  expect(f).toContain(`import Default from '@astrojs/starlight/components/Footer.astro'`)
  expect(f).toContain(`{"en":"Independent project.","it":"Progetto indipendente."}`); expect(f).toContain('Astro.currentLocale')
  expect(file(root, 'docs/src/styles/notarius.css')).toContain('.notarius-footer')
  expect(check(root, cfg)).toEqual([])

  const r2 = scaffold(make('starlight', { footer: undefined }))
  expect(file(r2.root, 'docs/astro.config.mjs')).not.toContain('components:'); expect(existsSync(join(r2.root, 'docs/src/components/NotariusFooter.astro'))).toBe(false)
  expect(file(scaffold(make('starlight')).root, 'docs/src/components/NotariusFooter.astro')).toContain(`{"en":"Independent project.","it":"Independent project."}`)   // one string is used for every language
})

test('docusaurus: strict build, Docusaurus Faster, edit links to the content, theme options and head tag', () => {
  const cfg = make('docusaurus', { branch: 'develop' }), { root } = scaffold(cfg)
  const c = file(root, 'docs/docusaurus.config.ts')
  for (const want of [`onBrokenLinks: 'throw'`, `onBrokenAnchors: 'throw'`, `onDuplicateRoutes: 'throw'`, 'v4: true', `name: 'theme-color', content: "#d9480f"`,
    `colorMode: {respectPrefersColorScheme: true}`, `sidebar: {hideable: true, autoCollapseCategories: true}`, 'maxHeadingLevel: 4', 'explicitSearchResultPath: true']) expect(c).toContain(want)
  expect(c).not.toContain('faster:')   // v4 already turns Faster on
  expect(c).toContain(`editUrl: ({locale, docPath}) => "https://github.com/me/demo/edit/develop/docs/content/" + locale + '/' + docPath`)
  const pkg = engineFor('docusaurus').packageJson(cfg) as any
  expect(pkg.dependencies['@docusaurus/faster']).toBe('3.10.2')

  const off = file(scaffold(make('docusaurus', { faster: false, repo: undefined })).root, 'docs/docusaurus.config.ts')
  expect(off).toContain('faster: false'); expect(off).not.toContain('editUrl'); expect(off).toContain('v4: true')
  expect(engineFor('docusaurus').requiredDeps(make('docusaurus', { faster: false }), [])).not.toContain('@docusaurus/faster')
})

test('docusaurus: the code languages come from the fenced blocks in the pages, and a footer that differs by language is a theme translation', () => {
  const cfg = make('docusaurus', { footer: { en: 'Independent project.', it: 'Progetto indipendente.' } }), { root } = scaffold(cfg)
  put(root, 'docs/content/en/01-start/code.md', '---\ntitle: "Code"\n---\n\n```toml\na = 1\n```\n\n```Dockerfile\nFROM x\n```\n\n```rs\nfn main() {}\n```\n\n```text\nplain\n```\n')
  put(root, 'docs/content/it/01-start/code.md', '---\ntitle: "Codice"\n---\n\nx\n')
  syncSite(root, cfg)
  const c = file(root, 'docs/docusaurus.config.ts')
  expect(c).toContain('additionalLanguages: ["bash","docker","json","rust","toml"]')
  expect(c).toContain('copyright: "Independent project."')
  const footer = file(root, 'docs/i18n/it/docusaurus-theme-classic/footer.json')
  expect(JSON.parse(footer).copyright.message).toBe('Progetto indipendente.'); expect(footer.split('\n')[1]).toContain('Managed by Notarius')
  expect(existsSync(join(root, 'docs/i18n/en/docusaurus-theme-classic/footer.json'))).toBe(false)   // the default language is in the config
  expect(check(root, cfg)).toEqual([])
  const same = scaffold(make('docusaurus'))   // one string for every language: nothing to translate
  expect(existsSync(join(same.root, 'docs/i18n/it/docusaurus-theme-classic/footer.json'))).toBe(false)
})

test('check: clean after init; the content model is enforced; generated files and dependencies are verified', () => {
  const cfg = make('docusaurus', { mermaid: true })
  const { root } = scaffold(cfg)
  expect(check(root, cfg)).toEqual([])
  const msgs = () => check(root, cfg).map((i) => `${i.level}: ${i.message}`)

  put(root, 'docs/content/en/01-start/bad.md', '---\ntitle: "Bad"\ncolour: red\nsidebar_position: 3\ntags: [a, b]\n---\n\n# A heading\n\n[gone](./nowhere.md)\n')
  const m = msgs()
  expect(m).toContain('error: docs/content/en/01-start/bad.md: unknown front matter key "colour" (known: title, label, order, description, home, aliases)')
  expect(m).toContain('error: docs/content/en/01-start/bad.md: unknown front matter key "sidebar_position" (known: title, label, order, description, home, aliases)')
  expect(m).toContain('error: docs/content/en/01-start/bad.md: unknown front matter key "tags" (known: title, label, order, description, home, aliases)')
  expect(m.some((x) => x.includes('the body has a "# heading"'))).toBe(true)
  expect(m).toContain('error: docs/content/en/01-start/bad.md: broken link to ./nowhere.md')
  expect(m).toContain('error: "it" is missing the page 01-start/bad.md')
  put(root, 'docs/content/en/01-start/other.md', '---\ntitle: "Other"\nhome: true\n---\n\nx\n')
  expect(msgs().some((x) => x.includes('has 2 pages marked home'))).toBe(true)
  rmSync(join(root, 'docs/content/en/01-start/bad.md')); rmSync(join(root, 'docs/content/en/01-start/other.md'))

  writeFileSync(join(root, 'docs/src/css/notarius.css'), file(root, 'docs/src/css/notarius.css') + '/* hand edit */\n')
  put(root, 'docs/content/en/01-start/extra.md', '---\ntitle: "Extra"\n---\n\nx\n')
  put(root, 'docs/content/it/01-start/extra.md', '---\ntitle: "Extra"\n---\n\nx\n')
  writeFileSync(join(root, 'docs/package.json'), JSON.stringify({ dependencies: { '@docusaurus/core': '3.10.2', '@docusaurus/preset-classic': '3.10.2' } }))
  const m2 = msgs()
  expect(m2).toContain('error: docs/src/css/notarius.css is out of date: run "notarius sync"')
  expect(m2).toContain(`error: ${DOC}/01-start/extra.md is missing: run "notarius sync"`)
  expect(m2).toContain('error: docs/package.json is missing the dependency "@docusaurus/theme-mermaid" that this configuration needs')
})

test('sync: a page removed from the content takes its generated copy with it; a page you took over stays', () => {
  const cfg = make('starlight'), { root } = scaffold(cfg)
  put(root, 'docs/content/en/01-start/old.md', '---\ntitle: "Old"\n---\n\nx\n'); put(root, 'docs/content/it/01-start/old.md', '---\ntitle: "Vecchia"\n---\n\nx\n')
  put(root, 'docs/content/en/01-start/mine.md', '---\ntitle: "Mine"\n---\n\nx\n'); put(root, 'docs/content/it/01-start/mine.md', '---\ntitle: "Mia"\n---\n\nx\n')
  syncSite(root, cfg)
  expect(existsSync(join(root, `${STAR}/01-start/old.md`))).toBe(true)

  rmSync(join(root, 'docs/content/en/01-start/old.md')); rmSync(join(root, 'docs/content/it/01-start/old.md'))
  writeFileSync(join(root, `${STAR}/01-start/mine.md`), '---\ntitle: "Hand written"\n---\n\nmine\n')   // no marker: it is yours now
  expect(check(root, cfg).map((i) => i.message)).toContain(`${STAR}/01-start/old.md no longer comes from any page: run "notarius sync" to remove it`)
  const dry = syncSite(root, cfg, { dryRun: true })
  expect(dry.filter((r) => r.status === 'removed').map((r) => r.path)).toEqual([`${STAR}/01-start/old.md`, 'docs/src/content/docs/it/01-start/old.md'])
  expect(existsSync(join(root, `${STAR}/01-start/old.md`))).toBe(true)   // a dry run removes nothing
  syncSite(root, cfg)
  expect(existsSync(join(root, `${STAR}/01-start/old.md`))).toBe(false)
  expect(file(root, `${STAR}/01-start/mine.md`)).toContain('Hand written')
})

test('both engines write the same kind of site from the same config', () => {
  for (const id of ['docusaurus', 'starlight']) {
    const cfg = make(id), engine = engineFor(cfg.engine)
    expect(engine.managed(cfg, tmp()).length).toBeGreaterThanOrEqual(2)
    expect(engine.generatedRoot(cfg, 'it')).toContain('it')
    expect(engine.requiredDeps(cfg, []).every((d) => d in (engine.packageJson(cfg).dependencies as object))).toBe(true)
  }
})

test('assets: files next to the pages are copied to both engines, and removed when they leave the content', () => {
  const PNG = Buffer.from([137, 80, 78, 71, 0, 255, 254, 1])
  for (const id of ['docusaurus', 'starlight']) {
    const cfg = make(id), { root } = scaffold(cfg)
    const gen = (l: string, p: string) => join(root, cfg.engine === 'docusaurus' ? `docs/i18n/${l}/docusaurus-plugin-content-docs/current/${p}` : `docs/src/content/docs/${l}/${p}`)
    put(root, 'docs/content/en/01-start/intro.md', '---\ntitle: "Hi"\nhome: true\n---\n\n![Shot](./shot.png) and ![Other](../img/logo.png "Logo") and ![Web](https://x.test/a.png)\n\n```md\n![in code](./nope.png)\n```\n')
    mkdirSync(join(root, 'docs/content/en/01-start'), { recursive: true }); writeFileSync(join(root, 'docs/content/en/01-start/shot.png'), PNG)
    mkdirSync(join(root, 'docs/content/en/img'), { recursive: true }); writeFileSync(join(root, 'docs/content/en/img/logo.png'), PNG)
    syncSite(root, cfg)
    expect(readFileSync(gen('en', '01-start/shot.png')).equals(PNG)).toBe(true)   // byte for byte
    expect(readFileSync(gen('en', 'img/logo.png')).equals(PNG)).toBe(true)
    expect(JSON.parse(readFileSync(gen('en', MANIFEST), 'utf8')).files).toEqual(['01-start/shot.png', 'img/logo.png'])
    expect(check(root, cfg).filter((i) => i.level === 'error').map((i) => i.message)).toEqual([])
    const home = readFileSync(gen('en', cfg.engine === 'docusaurus' ? '01-start/intro.md' : 'index.md'), 'utf8')
    if (cfg.engine === 'starlight') { expect(home).toContain('![Shot](./01-start/shot.png)'); expect(home).toContain('![Other](./img/logo.png "Logo")') }   // the home page moved to the root
    else expect(home).toContain('![Shot](./shot.png)')
    expect(home).toContain('![Web](https://x.test/a.png)'); expect(home).toContain('![in code](./nope.png)')

    writeFileSync(gen('en', '01-start/shot.png'), 'changed')   // a copy that no longer matches the content file is out of date
    expect(check(root, cfg).map((i) => i.message)).toContain(`${cfg.engine === 'docusaurus' ? DOC : STAR}/01-start/shot.png is out of date: run "notarius sync"`)
    syncSite(root, cfg, { force: true }); expect(readFileSync(gen('en', '01-start/shot.png')).equals(PNG)).toBe(true)

    rmSync(join(root, 'docs/content/en/img/logo.png'))
    const msgs = check(root, cfg).map((i) => i.message)
    expect(msgs.some((m) => m.includes('broken image ../img/logo.png'))).toBe(true); expect(msgs.some((m) => m.includes('img/logo.png no longer comes from any file'))).toBe(true)
    syncSite(root, cfg)
    expect(existsSync(gen('en', 'img/logo.png'))).toBe(false); expect(existsSync(gen('en', '01-start/shot.png'))).toBe(true)
    rmSync(join(root, 'docs/content/en/01-start/shot.png')); put(root, 'docs/content/en/01-start/intro.md', '---\ntitle: "Hi"\nhome: true\n---\n\n![](https://x.test/a.png) ![](./gone.png)\n')
    syncSite(root, cfg)
    expect(existsSync(gen('en', MANIFEST))).toBe(false)   // no assets left: no manifest
    const last = check(root, cfg)
    expect(last.some((i) => i.message.includes('broken image ./gone.png'))).toBe(true); expect(last.some((i) => i.level === 'warn' && i.message.includes('has no alt text'))).toBe(true)
  }
})

test('aliases: old addresses redirect to the page, in each engine and each language', () => {
  const pages = (cfg: Config, root: string) => {
    put(root, 'docs/content/en/01-start/intro.md', '---\ntitle: "Hi"\nhome: true\naliases: ["/old-home", /older]\n---\n\nx\n')
    put(root, 'docs/content/en/02-use/03-guide.md', '---\ntitle: "Guide"\naliases: ["/guide-old/", "/use/how"]\n---\n\nx\n')
    put(root, 'docs/content/en/02-use/_category_.json', '{"label":"Use"}')
    put(root, 'docs/content/it/01-start/intro.md', '---\ntitle: "Ciao"\nhome: true\naliases: ["/vecchia-home"]\n---\n\nx\n')
    put(root, 'docs/content/it/02-use/03-guide.md', '---\ntitle: "Guida"\n---\n\nx\n')
    put(root, 'docs/content/it/02-use/_category_.json', '{"label":"Uso"}')
    syncSite(root, cfg)
  }
  const doc = make('docusaurus'), d = scaffold(doc)
  pages(doc, d.root)
  const c = file(d.root, 'docs/docusaurus.config.ts')
  expect(c).toContain(`"en":[{"from":["/old-home","/older"],"to":"/"},{"from":["/guide-old","/use/how"],"to":"/use/guide"}]`)   // 03-guide.md is /use/guide, the home page is /
  expect(c).toContain(`"it":[{"from":["/vecchia-home"],"to":"/"}]`)
  expect(c).toContain(`plugins: [['@docusaurus/plugin-client-redirects', {redirects: redirects[process.env.DOCUSAURUS_CURRENT_LOCALE ?? "en"] ?? []}]]`)
  expect(check(d.root, doc).map((i) => i.message)).toContain('docs/package.json is missing the dependency "@docusaurus/plugin-client-redirects" that this configuration needs')
  expect(file(scaffold(make('docusaurus', { trailingSlash: false })).root, 'docs/docusaurus.config.ts')).toContain('trailingSlash: false,')
  expect(file(scaffold(make('docusaurus')).root, 'docs/docusaurus.config.ts')).not.toContain('plugin-client-redirects')   // no aliases, no plugin

  const star = make('starlight'), s = scaffold(star)
  pages(star, s.root)
  const a = file(s.root, 'docs/astro.config.mjs')
  expect(a).toContain(`"/en/old-home": "/demo/en/"`); expect(a).toContain(`"/en/guide-old": "/demo/en/02-use/03-guide/"`); expect(a).toContain(`"/it/vecchia-home": "/demo/it/"`)   // the destination carries the site's base

  put(s.root, 'docs/content/en/02-use/other.md', '---\ntitle: "Other"\naliases: ["/old-home", "bad alias", "/x.md"]\n---\n\nx\n'); put(s.root, 'docs/content/it/02-use/other.md', '---\ntitle: "Altra"\n---\n\nx\n')
  const msgs = check(s.root, star).map((i) => i.message)
  expect(msgs).toContain('docs/content/en/02-use/other.md: the alias /old-home is already used by 01-start/intro.md')
  expect(msgs.filter((m) => m.includes('must be a path inside the language')).length).toBe(2)
})

test('llms: llms.txt for assistants, with the right plugin and dependency in each engine; off by default', () => {
  const off = scaffold(make('docusaurus'))
  expect(file(off.root, 'docs/docusaurus.config.ts')).not.toContain('docusaurus-plugin-llms'); expect(file(scaffold(make('starlight')).root, 'docs/astro.config.mjs')).not.toContain('llms')

  const doc = make('docusaurus', { llms: true }), d = scaffold(doc)
  expect(file(d.root, 'docs/docusaurus.config.ts')).toContain(`plugins: [['docusaurus-plugin-llms', {docsDir: [{path: "i18n/en/docusaurus-plugin-content-docs/current", routeBasePath: '/'}], title: "demo", description: "A demo"}]]`)
  expect((engineFor('docusaurus').packageJson(doc) as any).dependencies['docusaurus-plugin-llms']).toBe('^0.6.2')
  expect(engineFor('docusaurus').requiredDeps(doc, [])).toContain('docusaurus-plugin-llms')

  const star = make('starlight', { llms: true }), s = scaffold(star)
  const c = file(s.root, 'docs/astro.config.mjs')
  expect(c).toContain(`import starlightLlmsTxt from 'starlight-llms-txt'`); expect(c).toContain('plugins: [starlightLlmsTxt()],')
  expect((engineFor('starlight').packageJson(star) as any).dependencies['starlight-llms-txt']).toBe('^0.12.0')
  expect(check(s.root, star)).toEqual([])

  put(d.root, 'docs/content/en/01-start/other.md', '---\ntitle: "O"\naliases: ["/old"]\n---\n\nx\n'); put(d.root, 'docs/content/it/01-start/other.md', '---\ntitle: "A"\n---\n\nx\n'); syncSite(d.root, doc)
  expect(file(d.root, 'docs/docusaurus.config.ts')).toContain(`plugins: [['@docusaurus/plugin-client-redirects'`)   // both plugins can be on at once
  expect(file(d.root, 'docs/docusaurus.config.ts')).toMatch(/plugins: \[\['@docusaurus\/plugin-client-redirects'.*\], \['docusaurus-plugin-llms'/)
})

test('check: a page whose text is the same in two languages is flagged as not translated; short and different ones are not', () => {
  const cfg = make('docusaurus'), { root } = scaffold(cfg)
  const long = 'This is a paragraph long enough to be a real page and not a stub or a code-only page.'
  put(root, 'docs/content/en/01-start/same.md', `---\ntitle: "Same"\n---\n\n${long}\n`); put(root, 'docs/content/it/01-start/same.md', `---\ntitle: "Uguale"\n---\n\n${long}\n`)
  put(root, 'docs/content/en/01-start/code.md', '---\ntitle: "Code"\n---\n\n`x`\n'); put(root, 'docs/content/it/01-start/code.md', '---\ntitle: "Codice"\n---\n\n`x`\n')
  put(root, 'docs/content/en/01-start/done.md', `---\ntitle: "Done"\n---\n\n${long}\n`); put(root, 'docs/content/it/01-start/done.md', `---\ntitle: "Fatta"\n---\n\nQuesto \u00e8 un paragrafo scritto in italiano, abbastanza lungo da essere una pagina vera.\n`)
  syncSite(root, cfg)
  const warns = check(root, cfg).filter((i) => i.level === 'warn').map((i) => i.message)
  expect(warns).toContain('docs/content/it/01-start/same.md has the same text as "en": not translated yet?')
  expect(warns.filter((w) => w.includes('not translated')).length).toBe(1)
})
