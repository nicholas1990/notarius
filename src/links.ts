import type { Issue } from './check'
import type { Page } from './content'
import { neutralRoot } from './content'
import type { Config } from './config'

/** The http(s) addresses in a page body, outside fenced code blocks: [text](url) links and <url> autolinks. */
export function externalLinks(body: string): string[] {
  const found = new Set<string>()
  let fence = false
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue }
    if (fence) continue
    for (const m of line.matchAll(/\]\((https?:\/\/[^)\s]+)(?:\s+"[^"]*")?\)|<(https?:\/\/[^>\s]+)>/g)) found.add((m[1] ?? m[2]).replace(/[.,;:]+$/, ''))
  }
  return [...found]
}

export type LinkOptions = { fetch?: typeof fetch; timeoutMs?: number; concurrency?: number }

/**
 * Asks every external address once. A page that is gone (404, 410) is an error; a server that fails, does not answer
 * or is not found is a warning, since the network is not the site's fault; 401, 403, 429 mean "not for robots" and
 * are left alone. Nothing about the site or its author is sent: a plain request with a generic user agent.
 */
export async function checkExternalLinks(cfg: Config, pages: Page[], opts: LinkOptions = {}): Promise<Issue[]> {
  const doFetch = opts.fetch ?? fetch
  const where = new Map<string, string[]>()
  for (const p of pages) for (const url of externalLinks(p.body)) where.set(url, [...(where.get(url) ?? []), `${neutralRoot(cfg, p.locale)}/${p.rel}`])

  const ask = async (url: string, method: 'HEAD' | 'GET') => {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 10_000)
    try { return await doFetch(url, { method, redirect: 'follow', signal: ctl.signal, headers: { 'user-agent': 'notarius-link-check' } }) } finally { clearTimeout(timer) }
  }
  const issues: Issue[] = []
  const urls = [...where.keys()]
  let next = 0
  const worker = async () => {
    while (next < urls.length) {
      const url = urls[next++], at = where.get(url)!.join(', ')
      try {
        let res = await ask(url, 'HEAD')
        if (res.status === 405 || res.status === 501 || res.status === 404) res = await ask(url, 'GET')   // some servers refuse HEAD
        if (res.status === 404 || res.status === 410) issues.push({ level: 'error', message: `${url} is gone (${res.status}), linked from ${at}` })
        else if (res.status >= 500) issues.push({ level: 'warn', message: `${url} answered ${res.status}, linked from ${at}` })
      } catch (e) { issues.push({ level: 'warn', message: `${url} did not answer (${(e as Error).name === 'AbortError' ? 'timeout' : (e as Error).message}), linked from ${at}` }) }
    }
  }
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 8, urls.length) }, worker))
  return issues.sort((a, b) => a.message.localeCompare(b.message))
}
