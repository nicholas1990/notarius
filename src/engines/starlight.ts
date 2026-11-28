import { join } from 'node:path'
import { shades, withLightness } from '../colors'
import { type Config, labelFor } from '../config'
import type { Managed, Seed } from '../managed'
import { categoryLabel, faviconSvg, packageName, pretty, q, sections, starter } from './common'
import type { Engine } from './types'

// Every language lives in src/content/docs/<locale>/. Starlight needs the default locale in its own folder too,
// so no language is the "root" one.
const contentRoot = (cfg: Config, locale: string) => join(cfg.dir, 'src', 'content', 'docs', locale)

/** The sidebar, built from the folders of the default language. Labels come from each folder's _category_.json. */
function sidebar(cfg: Config, root: string): string {
  const folders = sections(join(root, contentRoot(cfg, cfg.defaultLocale)))
  if (!folders.length) return ''
  const items = folders.map((f) => {
    const label = categoryLabel(join(root, contentRoot(cfg, cfg.defaultLocale), f)) ?? pretty(f)
    const translations: Record<string, string> = {}
    for (const l of cfg.locales) {
      if (l === cfg.defaultLocale) continue
      const t = categoryLabel(join(root, contentRoot(cfg, l), f))
      if (t && t !== label) translations[l] = t
    }
    const tr = Object.keys(translations).length ? ` translations: ${JSON.stringify(translations)},` : ''
    return `        { label: ${q(label)},${tr} items: [{ autogenerate: { directory: ${q(f)} } }] },`
  })
  return `      sidebar: [\n${items.join('\n')}\n      ],\n`
}

function configMjs(cfg: Config, root: string): string {
  const locales = cfg.locales.map((l) => `        ${q(l)}: { label: ${q(labelFor(l))}, lang: ${q(l)} },`).join('\n')
  return `import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
${cfg.mermaid ? "import mermaid from 'astro-mermaid'\n" : ''}
export default defineConfig({
  site: ${q(cfg.url)},
  base: ${q(cfg.baseUrl)},
  integrations: [
${cfg.mermaid ? '    mermaid(),\n' : ''}    starlight({
      title: ${q(cfg.name)},${cfg.tagline ? `\n      description: ${q(cfg.tagline)},` : ''}
      favicon: '/favicon.svg',${cfg.repo ? `\n      social: [{ icon: 'github', label: 'GitHub', href: ${q(`https://github.com/${cfg.repo}`)} }],` : ''}
      defaultLocale: ${q(cfg.defaultLocale)},
      locales: {
${locales}
      },
      customCss: ['./src/styles/notarius.css', './src/styles/custom.css'],${cfg.footer ? `\n      components: { Footer: './src/components/NotariusFooter.astro' },` : ''}
      pagefind: ${cfg.search},
${sidebar(cfg, root)}    }),
  ],
})
`
}

function themeCss(cfg: Config): string {
  const s = shades(cfg.accent)
  return `/* ${cfg.name} colours from the accent ${cfg.accent}. Dark is Starlight's default theme; light is set below. */
:root {
  --sl-color-accent-low: ${withLightness(cfg.accent, 0.2, 0.7)};
  --sl-color-accent: ${s.base};
  --sl-color-accent-high: ${withLightness(cfg.accent, 0.78, 0.8)};
}

:root[data-theme='light'] {
  --sl-color-accent-low: ${withLightness(cfg.accent, 0.9, 0.85)};
  --sl-color-accent: ${s.base};
  --sl-color-accent-high: ${withLightness(cfg.accent, 0.3, 0.9)};
}

/* Screenshots: rounded, with a soft border, never wider than the page. */
.sl-markdown-content img {
  border: 1px solid var(--sl-color-gray-5);
  border-radius: 10px;
  max-width: 100%;
  height: auto;
}
${cfg.footer ? `
/* The footer text from notarius.json (see components/NotariusFooter.astro). */
.notarius-footer {
  margin-top: 1rem;
  text-align: center;
  font-size: var(--sl-text-sm);
  color: var(--sl-color-gray-3);
}
` : ''}`
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Starlight has no footer text setting, so the text goes in a component that wraps the default footer. */
const footerComponent = (text: string) => `---
import Default from '@astrojs/starlight/components/Footer.astro';
---

<Default {...Astro.props}><slot /></Default>
<p class="notarius-footer">${escapeHtml(text)}</p>
`

const CONTENT_CONFIG = `import { defineCollection } from 'astro:content';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
};
`

export const starlight: Engine = {
  id: 'starlight',
  contentRoot,

  managed(cfg, root): Managed[] {
    const d = (p: string) => join(cfg.dir, p)
    return [
      { path: d('astro.config.mjs'), content: configMjs(cfg, root), style: 'slash' },
      { path: d('src/styles/notarius.css'), content: themeCss(cfg), style: 'block' },
      ...(cfg.footer ? [{ path: d('src/components/NotariusFooter.astro'), content: footerComponent(cfg.footer), style: 'astro' as const }] : []),
    ]
  },

  seeds(cfg): Seed[] {
    const d = (p: string) => join(cfg.dir, p)
    const seeds: Seed[] = [
      { path: d('src/styles/custom.css'), content: `/* Your own rules for ${cfg.name}. Notarius never rewrites this file. */\n` },
      { path: d('src/content.config.ts'), content: CONTENT_CONFIG },
      { path: d('public/favicon.svg'), content: faviconSvg(cfg) },
      { path: d('tsconfig.json'), content: JSON.stringify({ extends: 'astro/tsconfigs/strict', include: ['.astro/types.d.ts', '**/*'], exclude: ['dist'] }, null, 2) + '\n' },
      { path: d('.gitignore'), content: 'node_modules/\ndist/\n.astro/\n' },
    ]
    for (const l of cfg.locales) {
      const s = starter(l), root = contentRoot(cfg, l)
      seeds.push({ path: join(root, '01-start/_category_.json'), content: JSON.stringify({ label: s.section }, null, 2) + '\n' })
      seeds.push({ path: join(root, '01-start/intro.md'), content: `---\ntitle: ${s.title}\n---\n\n${s.body}\n` })
    }
    return seeds
  },

  packageJson(cfg) {
    const deps: Record<string, string> = { astro: '^7.2.10', '@astrojs/starlight': '^0.43.2', sharp: '^0.35.5' }
    if (cfg.mermaid) { deps['astro-mermaid'] = '^2.2.1'; deps.mermaid = '^12.4.0' }
    return {
      name: packageName(cfg), version: '0.0.0', private: true, type: 'module',
      scripts: { dev: 'astro dev', start: 'astro dev', build: 'astro build', preview: 'astro preview', astro: 'astro' },
      dependencies: deps,
      engines: { node: '>=22.23.4' },
    }
  },

  requiredDeps(cfg) {
    return ['astro', '@astrojs/starlight', ...(cfg.mermaid ? ['astro-mermaid', 'mermaid'] : [])]
  },
}
