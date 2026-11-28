import { expect, test } from 'bun:test'
import { parseConfig } from './config'
import type { Page } from './content'
import { checkExternalLinks, externalLinks } from './links'

const cfg = parseConfig({ engine: 'docusaurus', name: 'demo', locales: ['en'] })
const page = (rel: string, body: string): Page => ({ locale: 'en', rel, title: 'T', label: null, order: null, description: null, home: false, aliases: [], body, problems: [] })

test('external links: found outside code blocks, in links and autolinks, without trailing punctuation', () => {
  const body = 'See [a](https://a.test/x "title"), <https://b.test/y>, and https://not-a-link.test.\n\n```sh\ncurl https://code.test/z\n[c](https://code2.test/)\n```\n\nAgain [a](https://a.test/x) and [rel](./other.md) and [mail](mailto:x@y.z).\nEnd: [d](https://d.test/p).'
  expect(externalLinks(body).sort()).toEqual(['https://a.test/x', 'https://b.test/y', 'https://d.test/p'])
})

test('check --links: a gone page is an error, a failing server a warning, "not for robots" and a refused HEAD are fine', async () => {
  const seen: string[] = []
  const server = Bun.serve({ port: 0, fetch(req) {
    const path = new URL(req.url).pathname
    seen.push(`${req.method} ${path} ${req.headers.get('user-agent')}`)
    if (path === '/ok') return new Response('ok')
    if (path === '/gone') return new Response('no', { status: 404 })
    if (path === '/removed') return new Response('no', { status: 410 })
    if (path === '/broken') return new Response('no', { status: 503 })
    if (path === '/robots') return new Response('no', { status: 403 })
    if (path === '/nohead') return req.method === 'HEAD' ? new Response('no', { status: 405 }) : new Response('ok')
    if (path === '/headwrong') return req.method === 'HEAD' ? new Response('no', { status: 404 }) : new Response('ok')   // a server that 404s HEAD but serves GET
    if (path === '/slow') return new Promise<Response>((r) => setTimeout(() => r(new Response('late')), 500))
    return new Response('?', { status: 200 })
  } })
  const port = server.port
  const u = (p: string) => `http://127.0.0.1:${port}${p}`
  const body = ['ok', 'gone', 'removed', 'broken', 'robots', 'nohead', 'headwrong', 'slow'].map((p) => `[${p}](${u(`/${p}`)})`).join('\n\n') + `\n\n[dead host](http://127.0.0.1:1/never)\n[again](${u('/gone')})`
  const issues = await checkExternalLinks(cfg, [page('a.md', body), page('b.md', `[x](${u('/gone')})`)], { timeoutMs: 100 })
  server.stop(true)

  const text = issues.map((i) => `${i.level}: ${i.message.replace(`127.0.0.1:${port}`, 'HOST')}`)
  expect(text).toContain('error: http://HOST/gone is gone (404), linked from docs/content/en/a.md, docs/content/en/b.md')   // asked once, linked twice
  expect(text).toContain('error: http://HOST/removed is gone (410), linked from docs/content/en/a.md')
  expect(text).toContain('warn: http://HOST/broken answered 503, linked from docs/content/en/a.md')
  expect(text.some((t) => t.startsWith('warn: http://HOST/slow did not answer (timeout)'))).toBe(true)
  expect(text.some((t) => t.startsWith('warn: http://127.0.0.1:1/never did not answer'))).toBe(true)
  expect(text.filter((t) => /\/(ok|robots|nohead|headwrong)\b/.test(t))).toEqual([])   // none of these is a problem
  expect(seen.filter((s) => s.includes('/gone')).length).toBe(2)   // HEAD, then GET to be sure
  expect(seen.every((s) => s.endsWith('notarius-link-check'))).toBe(true)   // only a generic user agent is sent
})
