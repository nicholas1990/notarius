import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { check } from './check'
import { parseConfig } from './config'
import { parseFrontMatter, yamlValue } from './frontmatter'
import { categoryToNeutral, importDocusaurus, pageToNeutral } from './import'
import { syncSite } from './site'

const tmp = () => mkdtempSync(join(tmpdir(), 'notarius-'))
const put = (root: string, p: string, text: string) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), text) }
const file = (root: string, p: string) => readFileSync(join(root, p), 'utf8')

test('front matter: flat values are read, nested ones are reported, strings round-trip', () => {
  const r = parseFrontMatter('---\ntitle: "Hello: world"\nn: 3\nok: true\nplain: some text\nq: \'it\'\'s\'\ntags: [a, b]\nnested:\n  key: 1\n# a comment\n---\n\nbody\n')
  expect(r.data).toMatchObject({ title: 'Hello: world', n: 3, ok: true, plain: 'some text', q: "it's" })
  expect(r.skipped).toEqual(['nested']); expect(r.data.tags).toEqual(['a', 'b']); expect(r.body).toBe('\nbody\n')
  expect(parseFrontMatter('no front matter').body).toBe('no front matter')
  expect(parseFrontMatter(`---\nt: ${yamlValue('a "quoted" #1')}\n---\n`).data.t).toBe('a "quoted" #1')
})

test('import: a Docusaurus page keeps its heading, its sidebar label, its order and its home role; what is dropped is said', () => {
  const r = pageToNeutral('---\ntitle: Introduction\nsidebar_position: 1\nslug: /\ndescription: Short\nid: intro\ntags: [x]\n---\n\n# reddit-mcp\n\nSee [setup](./setup.md).\n', 'en/01-start/intro.md')
  expect(r.content).toBe('---\ntitle: "reddit-mcp"\nlabel: "Introduction"\norder: 1\ndescription: "Short"\nhome: true\n---\n\nSee [setup](./setup.md).\n')
  expect(r.notes).toEqual(['en/01-start/intro.md: "id" is not carried', 'en/01-start/intro.md: "tags" is not carried'])
  const plain = pageToNeutral('---\ntitle: Setup\n---\n\n# Setup\n\nx\n', 'en/setup.md')   // same title and heading: no label
  expect(plain.content).toBe('---\ntitle: "Setup"\n---\n\nx\n')
  expect(pageToNeutral('Just text\n', 'en/some-page.md').content).toContain('title: "Some page"')
  expect(pageToNeutral('---\ntitle: A\nslug: /custom\n---\n\n# A\n', 'en/a.md').notes[0]).toContain('slug "/custom" is not carried')
  expect(pageToNeutral('---\ntitle: A\n---\n\nimport X from "x"\n\n<X />\n', 'en/a.md').notes[0]).toContain('MDX')
  expect(categoryToNeutral('{"label":"Use","position":2,"collapsed":false}', 'en/02-use/_category_.json')).toEqual({ content: '{\n  "label": "Use",\n  "order": 2\n}\n', notes: ['en/02-use/_category_.json: "collapsed" is not carried'] })
})

test('import then sync: a Docusaurus site goes through the neutral model and comes back the same, and Starlight gets it too', () => {
  const root = tmp()
  const original: Record<string, string> = {
    '01-start/intro.md': '---\ntitle: Introduction\nsidebar_position: 1\nslug: /\n---\n\n# reddit-mcp\n\nSee [setup](./setup.md#a) and [use](../02-use/guide.md).\n\n:::info\nNote.\n:::\n',
    '01-start/setup.md': '---\ntitle: Setup\nsidebar_position: 2\n---\n\n# Setup\n\nInstall.\n',
    '01-start/_category_.json': '{"label":"Start"}',
    '02-use/guide.md': '---\ntitle: Guide\n---\n\n# Guide\n\nBack to [intro](../01-start/intro.md).\n',
    '02-use/shot.png': 'not really a picture',
  }
  for (const [p, text] of Object.entries(original)) put(root, `legacy/en/${p}`, text)
  const cfg = parseConfig({ engine: 'docusaurus', name: 'demo', repo: 'me/demo', locales: ['en'] })
  put(root, 'docs/package.json', '{}')

  const report = importDocusaurus(root, cfg, { source: 'legacy/{locale}' })
  expect(report.written.length).toBe(5)   // 3 pages, 1 category and the image next to them
  expect(report.notes).toEqual([])
  expect(readFileSync(join(root, 'docs/content/en/02-use/shot.png'), 'utf8')).toBe('not really a picture')
  expect(() => importDocusaurus(root, cfg, { source: 'legacy/{locale}' })).toThrow('already has pages')   // never overwrites silently
  expect(file(root, 'docs/content/en/01-start/intro.md')).toContain('label: "Introduction"')

  expect(check(root, cfg).filter((i) => i.level === 'error' && !i.message.includes('missing') && !i.message.includes('dependency'))).toEqual([])
  syncSite(root, cfg)
  const out = (p: string) => file(root, `docs/i18n/en/docusaurus-plugin-content-docs/current/${p}`)
  expect(out('01-start/intro.md')).toContain('title: "Introduction"'); expect(out('01-start/intro.md')).toContain('slug: /'); expect(out('01-start/intro.md')).toContain('sidebar_position: 1')
  expect(out('01-start/intro.md')).toContain('# reddit-mcp\n\nSee [setup](./setup.md#a) and [use](../02-use/guide.md).')
  expect(out('01-start/intro.md')).toContain(':::info\nNote.\n:::')
  expect(out('01-start/setup.md')).toContain('# Setup\n\nInstall.'); expect(out('02-use/guide.md')).toContain('title: "Guide"')
  expect(readFileSync(join(root, 'docs/i18n/en/docusaurus-plugin-content-docs/current/02-use/shot.png'), 'utf8')).toBe('not really a picture')

  const star = parseConfig({ engine: 'starlight', name: 'demo', repo: 'me/demo', locales: ['en'] })
  syncSite(root, star)
  const home = file(root, 'docs/src/content/docs/en/index.md')
  expect(home).toContain('title: "reddit-mcp"'); expect(home).toContain('label: "Introduction"'); expect(home).toContain('[setup](/demo/en/01-start/setup/#a)'); expect(home).toContain(':::note\nNote.')
})
