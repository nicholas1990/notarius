import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Config } from '../config'
import { slug } from '../config'

/** Top-level folders of a content root, in name order: they become the sections of the sidebar. */
export function sections(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((n) => !n.startsWith('.') && !n.startsWith('_') && statSync(join(dir, n)).isDirectory())
    .sort()
}

/** "02-use" -> "Use", "getting_started" -> "Getting started". */
export function pretty(folder: string): string {
  const s = folder.replace(/^\d+[-_]?/, '').replace(/[-_]+/g, ' ').trim() || folder
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** The label from a section's _category_.json (the convention both engines can share), if there is one. */
export function categoryLabel(sectionDir: string): string | null {
  const file = join(sectionDir, '_category_.json')
  if (!existsSync(file)) return null
  try {
    const label = JSON.parse(readFileSync(file, 'utf8')).label
    return typeof label === 'string' && label ? label : null
  } catch { return null }
}

const START: Record<string, { section: string; title: string; body: string }> = {
  en: { section: 'Start', title: 'Introduction', body: 'Write your documentation here.' },
  it: { section: 'Inizio', title: 'Introduzione', body: 'Scrivi qui la tua documentazione.' },
  fr: { section: 'Démarrer', title: 'Introduction', body: 'Écrivez votre documentation ici.' },
  de: { section: 'Start', title: 'Einführung', body: 'Schreibe hier deine Dokumentation.' },
  es: { section: 'Inicio', title: 'Introducción', body: 'Escribe aquí tu documentación.' },
  pt: { section: 'Início', title: 'Introdução', body: 'Escreva aqui a sua documentação.' },
}
export const starter = (locale: string) => START[locale.split('-')[0]] ?? START.en

/** A plain SVG favicon in the accent colour, with the first letter of the name. Replace it when you have a real one. */
export function faviconSvg(cfg: Config): string {
  const letter = (cfg.name.trim().charAt(0) || 'D').toUpperCase().replace(/[<>&]/g, '')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${cfg.accent}"/><text x="32" y="44" font-family="system-ui, sans-serif" font-size="36" font-weight="700" text-anchor="middle" fill="#fff">${letter}</text></svg>\n`
}

export const packageName = (cfg: Config) => `@${slug(cfg.name)}/docs`
export const q = (s: string) => JSON.stringify(s)
