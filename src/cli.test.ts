import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CLI = join(import.meta.dir, 'cli.ts')
function run(root: string, ...args: string[]) {
  const r = Bun.spawnSync(['bun', CLI, ...args, '--root', root])
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() }
}

test('cli: init, check, edit, sync, eject, from start to end', () => {
  const root = mkdtempSync(join(tmpdir(), 'notarius-cli-'))
  const init = run(root, 'init', '--engine', 'starlight', '--name', 'Demo', '--accent', '#16a34a', '--locales', 'en,it', '--repo', 'me/demo')
  expect(init.code).toBe(0); expect(init.out).toContain('npm install && npm run dev')
  expect(JSON.parse(readFileSync(join(root, 'notarius.json'), 'utf8'))).toMatchObject({ engine: 'starlight', name: 'Demo', locales: ['en', 'it'], repo: 'me/demo' })
  expect(existsSync(join(root, 'docs/astro.config.mjs'))).toBe(true); expect(existsSync(join(root, 'docs/package.json'))).toBe(true)

  expect(run(root, 'init').code).toBe(1)   // a second init refuses to overwrite
  expect(run(root, 'check')).toMatchObject({ code: 0, out: 'ok\n' })

  const cfgPath = join(root, 'notarius.json')
  writeFileSync(cfgPath, readFileSync(cfgPath, 'utf8').replace('#16a34a', '#7c3aed'))
  const stale = run(root, 'check')
  expect(stale.code).toBe(1); expect(stale.out).toContain('out of date')
  const dry = run(root, 'sync', '--dry-run')
  expect(dry.out).toContain('Dry run'); expect(run(root, 'check').code).toBe(1)
  expect(run(root, 'sync').out).toContain('~ docs/src/styles/notarius.css')
  expect(run(root, 'check').code).toBe(0)
  expect(readFileSync(join(root, 'docs/src/styles/notarius.css'), 'utf8')).toContain('#7c3aed')

  expect(run(root, 'eject').out).toContain('released docs/astro.config.mjs')
  expect(run(root, 'check').out).toContain('not managed by Notarius any more')
  expect(run(root, 'check').code).toBe(0); expect(run(root, 'check', '--strict').code).toBe(1)
})

test('cli: clear errors for a missing config, a bad config and an unknown command', () => {
  const root = mkdtempSync(join(tmpdir(), 'notarius-cli-'))
  expect(run(root, 'sync').err).toContain('Run "notarius init" first')
  writeFileSync(join(root, 'notarius.json'), '{"engine":"gatsby"}')
  expect(run(root, 'sync').err).toContain('"engine" must be one of')
  expect(run(root, 'frobnicate').code).toBe(1)
  expect(run(root, 'help').code).toBe(0)
})
