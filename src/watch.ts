import { type FSWatcher, existsSync, watch } from 'node:fs'
import { join } from 'node:path'
import { type Issue, check } from './check'
import { CONFIG_FILE, loadConfig } from './config'
import type { Result } from './managed'
import { syncAll } from './site'

export type WatchReport = { results: Result[]; issues: Issue[]; error: Error | null }

/**
 * Keeps a site in step with its content: syncs once, then again a moment after anything in docs/content/ or in
 * notarius.json changes, and reports what `check` finds. A page that does not parse is reported and does not stop the watching. Returns a function
 * that stops it.
 */
export function watchSite(root: string, onSync: (report: WatchReport) => void, opts: { debounceMs?: number } = {}): () => void {
  const debounce = opts.debounceMs ?? 150
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  let busy: Promise<void> = Promise.resolve()   // one sync at a time: the social card is drawn asynchronously
  const run = () => { busy = busy.then(runOnce) }
  const runOnce = async () => {
    if (stopped) return
    try {
      const cfg = loadConfig(root)
      const results = await syncAll(root, cfg)
      onSync({ results, issues: check(root, cfg), error: null })   // the content problems too, while the page is still open in the editor
    } catch (e) { onSync({ results: [], issues: [], error: e as Error }) }
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(run, debounce) }

  const cfg = loadConfig(root)
  const watchers: FSWatcher[] = []
  const content = join(root, cfg.dir, 'content')
  if (existsSync(content)) watchers.push(watch(content, { recursive: true }, schedule))
  watchers.push(watch(root, (_event, name) => { if (name === CONFIG_FILE) schedule() }))

  run()
  return () => { stopped = true; clearTimeout(timer); for (const w of watchers) w.close() }
}
