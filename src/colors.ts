// Small colour helpers: from one accent colour, build the shades each engine's theme needs.
export type Hsl = [number, number, number]
export type Shades = { base: string; dark: string; darker: string; darkest: string; light: string; lighter: string; lightest: string }

export const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s)

export function toHsl(hex: string): Hsl {
  const n = Number.parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
  if (d === 0) return [0, 0, l]
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s, l]
}

export function fromHsl([h, s, l]: Hsl): string {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  const to = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0')
  return `#${to(r)}${to(g)}${to(b)}`
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))

/** The same colour at a given lightness (0..1), optionally with its saturation scaled. */
export function withLightness(hex: string, l: number, saturation = 1): string {
  const [h, s] = toHsl(hex)
  return fromHsl([h, clamp(s * saturation), clamp(l)])
}

/** Seven shades around the accent, darker ones scaled down, lighter ones towards white. */
export function shades(hex: string): Shades {
  const [h, s, l] = toHsl(hex)
  const darker = (f: number) => fromHsl([h, s, clamp(l * f)])
  const lighter = (f: number) => fromHsl([h, s, clamp(l + (1 - l) * f)])
  return { base: hex.toLowerCase(), dark: darker(0.93), darker: darker(0.88), darkest: darker(0.72), light: lighter(0.1), lighter: lighter(0.18), lightest: lighter(0.32) }
}

/** Shades for a dark theme: the accent is lifted to stay readable on a dark background. */
export function darkShades(hex: string): Shades {
  const [h, s, l] = toHsl(hex)
  return shades(fromHsl([h, s, Math.max(l, 0.62)]))
}
