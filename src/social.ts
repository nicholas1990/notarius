import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { Resvg, initWasm } from '@resvg/resvg-wasm'
import type { Issue } from './check'
import { shades, withLightness } from './colors'
import type { Config } from './config'
import type { Engine } from './engines'
import type { Result, SyncOptions } from './managed'

/**
 * The picture shown when a page of the site is shared (Open Graph and Twitter cards): the name, the tagline and the
 * repository on the accent colour, 1200 x 630.
 *
 * It is drawn as an SVG and turned into a PNG by resvg (WebAssembly, so it is the same on every machine) with Inter,
 * a font that travels with Notarius. Because drawing is asynchronous and a PNG is not meant to be compared byte by
 * byte, a small sidecar file records a fingerprint of what the picture was drawn from; `check` compares that.
 */
export const WIDTH = 1200
export const HEIGHT = 630
/** Bump when the drawing changes, so existing cards are redrawn. */
const TEMPLATE_VERSION = 1
export const SIDECAR = '.notarius-social.json'

const font = (name: string) => readFileSync(fileURLToPath(new URL(`../assets/fonts/${name}`, import.meta.url)))
const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Greedy word wrap with an estimated glyph width (Inter averages about 0.56 em); the last line ends in an ellipsis if cut. */
export function wrap(text: string, fontSize: number, maxWidth: number, maxLines: number): string[] {
  const perLine = Math.max(8, Math.floor(maxWidth / (fontSize * 0.56)))
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && `${line} ${word}`.length > perLine) { lines.push(line); line = word } else line = line ? `${line} ${word}` : word
  }
  if (line) lines.push(line)
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  kept[maxLines - 1] = `${kept[maxLines - 1].replace(/[\s.,;:]+$/, '')}…`
  return kept
}

export function cardSvg(cfg: Config): string {
  const base = shades(cfg.accent)
  const dark = withLightness(cfg.accent, 0.13, 0.7), mid = withLightness(cfg.accent, 0.24, 0.8)
  // The name and the tagline share the space between the logo and the repository line (y 210 to 520).
  let titleSize = cfg.name.length > 22 ? 64 : cfg.name.length > 14 ? 76 : 92
  const tagSize = 38
  let title = wrap(cfg.name, titleSize, 1040, 2)
  let tagLines = 3
  let tagline = wrap(cfg.tagline, tagSize, 1040, tagLines)
  const height = () => title.length * titleSize * 1.1 + (tagline.length ? 28 + tagline.length * tagSize * 1.35 : 0)
  while (height() > 310 && tagLines > 1) { tagLines--; tagline = wrap(cfg.tagline, tagSize, 1040, tagLines) }
  while (height() > 310 && titleSize > 56) { titleSize -= 8; title = wrap(cfg.name, titleSize, 1040, 2) }
  const blockTop = 210 + Math.max(0, (310 - height()) / 2)
  const titleTop = blockTop + titleSize * 0.9
  const tagTop = blockTop + title.length * titleSize * 1.1 + 28 + tagSize * 0.9
  const letter = (cfg.name.trim().charAt(0) || 'D').toUpperCase()
  const where = cfg.repo ? `github.com/${cfg.repo}` : cfg.url.replace(/^https?:\/\//, '')
  const text = (lines: string[], x: number, y: number, size: number, weight: number, fill: string, lead: number) =>
    lines.map((l, i) => `<text x="${x}" y="${y + i * lead}" font-family="Inter" font-size="${size}" font-weight="${weight}" fill="${fill}">${xmlEscape(l)}</text>`).join('\n  ')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${dark}"/><stop offset="1" stop-color="${mid}"/></linearGradient></defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bg)"/>
  <circle cx="1130" cy="590" r="300" fill="${base.base}" fill-opacity="0.16"/>
  <circle cx="1010" cy="690" r="190" fill="${base.light}" fill-opacity="0.12"/>
  <rect x="0" y="0" width="14" height="${HEIGHT}" fill="${base.light}"/>
  <rect x="80" y="76" width="96" height="96" rx="22" fill="${base.base}"/>
  <text x="128" y="144" font-family="Inter" font-size="62" font-weight="700" fill="#ffffff" text-anchor="middle">${xmlEscape(letter)}</text>
  ${text(title, 80, titleTop, titleSize, 700, '#ffffff', titleSize * 1.1)}
  ${text(tagline, 80, tagTop, tagSize, 400, '#ffffff', tagSize * 1.35).replace(/fill="#ffffff"/g, 'fill="#ffffff" fill-opacity="0.82"')}
  <text x="80" y="568" font-family="Inter" font-size="30" font-weight="400" fill="${base.lightest}">${xmlEscape(where)}</text>
</svg>
`
}

/** What the picture is drawn from. When this does not change, the picture does not either. */
export const fingerprint = (cfg: Config) => createHash('sha256').update(JSON.stringify([TEMPLATE_VERSION, cfg.name, cfg.tagline, cfg.accent, cfg.repo, cfg.url])).digest('hex').slice(0, 16)

let ready: Promise<void> | undefined
const init = () => (ready ??= initWasm(readFileSync(fileURLToPath(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm')))))

export async function renderCard(cfg: Config): Promise<Uint8Array> {
  await init()
  const resvg = new Resvg(cardSvg(cfg), { fitTo: { mode: 'width', value: WIDTH }, font: { fontBuffers: [font('Inter-Bold.ttf'), font('Inter-Regular.ttf')], loadSystemFonts: false, defaultFontFamily: 'Inter' } })
  return resvg.render().asPng()
}

type Sidecar = { managedBy: string; file: string; inputs: string }
const sidecarPath = (cfg: Config) => join(cfg.dir, SIDECAR)
function readSidecar(root: string, cfg: Config): Sidecar | null {
  const file = join(root, sidecarPath(cfg))
  if (!existsSync(file)) return null
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

/** Draws the card when it is missing or what it was drawn from changed; removes it if the option was turned off. */
export async function syncSocial(root: string, cfg: Config, engine: Engine, opts: SyncOptions = {}): Promise<Result[]> {
  const { file } = engine.socialCard(cfg)
  const full = join(root, file), sidecar = readSidecar(root, cfg)

  if (!cfg.social) {
    if (!sidecar) return []
    if (!opts.dryRun) { rmSync(full, { force: true }); rmSync(join(root, sidecarPath(cfg)), { force: true }) }
    return [{ path: file, status: 'removed' }]
  }
  const inputs = fingerprint(cfg), exists = existsSync(full)
  if (exists && !sidecar && !opts.force) return [{ path: file, status: 'yours' }]   // a picture the site already had
  if (exists && sidecar?.inputs === inputs) return [{ path: file, status: 'unchanged' }]
  if (!opts.dryRun) {
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, await renderCard(cfg))
    const side: Sidecar = { managedBy: 'Managed by Notarius (notarius sync). The fingerprint of what the social card was drawn from.', file: file.split('\\').join('/'), inputs }
    writeFileSync(join(root, sidecarPath(cfg)), `${JSON.stringify(side, null, 2)}\n`)
  }
  return [{ path: file, status: exists ? 'updated' : 'created' }]
}

export function checkSocial(root: string, cfg: Config, engine: Engine): Issue[] {
  const { file } = engine.socialCard(cfg)
  const exists = existsSync(join(root, file)), sidecar = readSidecar(root, cfg)
  if (!cfg.social) return sidecar ? [{ level: 'error', message: `${file} is still there although "social" is off: run "notarius sync" to remove it` }] : []
  if (!exists) return [{ level: 'error', message: `${file} is missing: run "notarius sync"` }]
  if (!sidecar) return [{ level: 'warn', message: `${file} is not managed by Notarius (no fingerprint): it is yours to keep in step` }]
  return sidecar.inputs === fingerprint(cfg) ? [] : [{ level: 'error', message: `${file} is out of date (the name, tagline, colour or repository changed): run "notarius sync"` }]
}
