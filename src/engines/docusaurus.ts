import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { darkShades, shades } from '../colors'
import { type Config, labelFor } from '../config'
import { type Page, listFiles, loadPages, neutralRoot, pageTitle } from '../content'
import { yamlValue } from '../frontmatter'
import { MARKER, type Managed, type Seed } from '../managed'
import { faviconSvg, packageName, pretty, q } from './common'
import type { Engine } from './types'

const V = '3.10.2'

// Every language lives side by side in i18n/<locale>/docusaurus-plugin-content-docs/current/:
// there is no docs/docs folder and no language is the "source" that gets translated.
const generatedRoot = (cfg: Config, locale: string) => join(cfg.dir, 'i18n', locale, 'docusaurus-plugin-content-docs', 'current')

/**
 * The address Docusaurus gives a page: the folder and file names without their number prefix (01-start/02-intro.md
 * is /start/intro), a file called index, or like its folder, standing for the folder, and "/" for the home page.
 */
export function docusaurusRoute(rel: string, home: boolean): string {
  if (home) return '/'
  const segs = rel.replace(/\.md$/, '').split('/').map((x) => /^\d+\s*[-_.]+\s*(.+)$/.exec(x)?.[1] ?? x)
  if (segs.at(-1) === 'index') segs.pop()
  else if (segs.length > 1 && segs.at(-1) === segs.at(-2)) segs.pop()
  return `/${segs.join('/')}`
}

/** Redirects from the aliases of the pages, per language: each language is built on its own and needs only its own. */
function redirectsOf(pages: Page[]): Record<string, { from: string[]; to: string }[]> {
  const out: Record<string, { from: string[]; to: string }[]> = {}
  for (const p of pages) {
    if (!p.aliases.length) continue
    out[p.locale] = [...(out[p.locale] ?? []), { from: p.aliases, to: docusaurusRoute(p.rel, p.home) }]
  }
  return out
}

/** The favicon the site already has (static/img/favicon.*), else the SVG that `init` plants. */
function faviconFile(cfg: Config, root: string): string {
  return ['favicon.ico', 'favicon.png', 'favicon.svg'].find((f) => existsSync(join(root, cfg.dir, 'static', 'img', f))) ?? 'favicon.svg'
}

/** Prism languages Docusaurus does not bundle, by the names Markdown fences use. Only the ones a site's pages use are loaded. */
const PRISM_EXTRA: Record<string, string> = {
  toml: 'toml', ini: 'ini', properties: 'properties', docker: 'docker', dockerfile: 'docker', nginx: 'nginx', powershell: 'powershell', ps1: 'powershell',
  java: 'java', rust: 'rust', rs: 'rust', kotlin: 'kotlin', kt: 'kotlin', swift: 'swift', php: 'php', ruby: 'ruby', rb: 'ruby', csharp: 'csharp', cs: 'csharp',
  lua: 'lua', hcl: 'hcl', tf: 'hcl', protobuf: 'protobuf', proto: 'protobuf', http: 'http', batch: 'batch', scala: 'scala', dart: 'dart', elixir: 'elixir', nix: 'nix', zig: 'zig',
}

/** The languages of the fenced code blocks in the pages, beyond what Docusaurus bundles, for `additionalLanguages`. */
export function codeLanguages(pages: Page[]): string[] {
  const found = new Set<string>(['bash', 'json'])
  for (const p of pages) for (const m of p.body.matchAll(/^[ \t]*(?:```|~~~)\s*([\w#+-]+)/gm)) { const l = PRISM_EXTRA[m[1].toLowerCase()]; if (l) found.add(l) }
  return [...found].sort()
}

function configTs(cfg: Config, favicon: string, pages: Page[]): string {
  const themes: string[] = []
  if (cfg.mermaid) themes.push(`'@docusaurus/theme-mermaid'`)
  if (cfg.search) themes.push(`['@easyops-cn/docusaurus-search-local', {hashed: true, language: ${JSON.stringify(cfg.locales)}, docsRouteBasePath: '/', indexBlog: false, explicitSearchResultPath: true, highlightSearchTermsOnTargetPage: true}]`)
  const [owner, repoName] = (cfg.repo ?? '').split('/')
  const localeConfigs = cfg.locales.map((l) => `${q(l)}: {label: ${q(labelFor(l))}, htmlLang: ${q(l)}}`).join(', ')
  const navItems = [
    ...(cfg.locales.length > 1 ? [`{type: 'localeDropdown', position: 'right'}`] : []),
    ...(cfg.repo ? [`{href: ${q(`https://github.com/${cfg.repo}`)}, label: 'GitHub', position: 'right'}`] : []),
  ]
  const editUrl = cfg.repo ? `\n          // "Edit this page" opens the page in content/, which is what to change, not the generated copy.\n          editUrl: ({locale, docPath}) => ${q(`https://github.com/${cfg.repo}/edit/${cfg.branch}/${cfg.dir}/content/`)} + locale + '/' + docPath,` : ''
  const footer = cfg.footer?.[cfg.defaultLocale]
  const aliased = redirectsOf(pages)
  const redirects = Object.keys(aliased).length ? aliased : null
  const plugins: string[] = []
  if (redirects) plugins.push(`['@docusaurus/plugin-client-redirects', {redirects: redirects[process.env.DOCUSAURUS_CURRENT_LOCALE ?? ${q(cfg.defaultLocale)}] ?? []}]`)
  // llms.txt reads the pages where Docusaurus does, served from the root (routeBasePath '/'); for another language it takes the translated copy of the same page.
  if (cfg.llms) plugins.push(`['docusaurus-plugin-llms', {docsDir: [{path: ${q(generatedRoot({ ...cfg, dir: '.' }, cfg.defaultLocale))}, routeBasePath: '/'}], title: ${q(cfg.name)}, description: ${q(cfg.tagline)}}]`)
  return `import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

${redirects ? `// Old addresses of pages (the aliases in their front matter), for each language.\nconst redirects: Record<string, {from: string[]; to: string}[]> = ${JSON.stringify(redirects)};\n\n` : ''}const config: Config = {
  title: ${q(cfg.name)},
  tagline: ${q(cfg.tagline)},
  favicon: 'img/${favicon}',

  url: ${q(cfg.url)},
  baseUrl: ${q(cfg.baseUrl)},
  trailingSlash: ${cfg.trailingSlash}, // explicit, as Docusaurus recommends on GitHub Pages: ${cfg.trailingSlash ? 'addresses end in a slash, which is how it serves them' : 'addresses have no slash'}${cfg.repo ? `\n  organizationName: ${q(owner)},\n  projectName: ${q(repoName)},` : ''}

  // Every language is written side by side in i18n/<locale>/docusaurus-plugin-content-docs/current/: there is no
  // docs/docs folder and no language is a "source" that gets translated. The default locale is read from the path below.
  // The pages there are generated by Notarius from content/<locale>/: change them there.
  i18n: {
    defaultLocale: ${q(cfg.defaultLocale)},
    locales: ${JSON.stringify(cfg.locales)},
    localeConfigs: {${localeConfigs}},
  },

  // Strict: a broken link, a broken #anchor or two pages on one address fail the build instead of shipping.
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  onDuplicateRoutes: 'throw',
  markdown: {
    format: 'detect', // .md stays CommonMark: { and < in text do not break the build
    ${cfg.mermaid ? 'mermaid: true,\n    ' : ''}hooks: {onBrokenMarkdownLinks: 'throw'},
  },
  future: {
    v4: true, // opt in to the behaviour Docusaurus 4 will have: CSS cascade layers, cleaner head tags, and Docusaurus Faster (rspack, swc, lightning CSS)${cfg.faster ? '' : '\n    faster: false, // Faster is off: webpack builds, slower but with the widest plugin support'}
  },
  headTags: [{tagName: 'meta', attributes: {name: 'theme-color', content: ${q(cfg.accent)}}}],${plugins.length ? `\n  plugins: [${plugins.join(', ')}],` : ''}
${themes.length ? `\n  themes: [${themes.join(', ')}],\n` : ''}
  presets: [
    [
      'classic',
      {
        docs: {
          path: ${q(generatedRoot({ ...cfg, dir: '.' }, cfg.defaultLocale))},
          routeBasePath: '/',
          sidebarPath: './sidebars.ts',${editUrl}
        },
        blog: false,
        theme: {customCss: ['./src/css/notarius.css', './src/css/custom.css']},
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    colorMode: {respectPrefersColorScheme: true},${cfg.social ? `\n    image: 'img/social-card.png', // shown when a page is shared; drawn by Notarius\n    metadata: [{name: 'twitter:card', content: 'summary_large_image'}, {property: 'og:image:width', content: '1200'}, {property: 'og:image:height', content: '630'}],` : ''}
    docs: {sidebar: {hideable: true, autoCollapseCategories: true}},
    tableOfContents: {minHeadingLevel: 2, maxHeadingLevel: 4},
    navbar: {
      title: ${q(cfg.name)},
      items: [${navItems.join(', ')}],
    },
    footer: {
      style: 'dark',${footer ? `\n      copyright: ${q(footer)},` : ''}
    },
    prism: {theme: prismThemes.github, darkTheme: prismThemes.dracula, additionalLanguages: ${JSON.stringify(codeLanguages(pages))}},
  } satisfies Preset.ThemeConfig,
};

export default config;
`
}

const SIDEBARS = `import type {SidebarsConfig} from '@docusaurus/plugin-content-docs';

// The sidebar comes from the folders of the pages (01-start, 02-use, ...): no hand-written list to keep in step.
const sidebars: SidebarsConfig = {
  docs: [{type: 'autogenerated', dirName: '.'}],
};

export default sidebars;
`

function themeCss(cfg: Config): string {
  const light = shades(cfg.accent), dark = darkShades(cfg.accent)
  const block = (s: typeof light, indent = '  ') => [
    `--ifm-color-primary: ${s.base};`, `--ifm-color-primary-dark: ${s.dark};`, `--ifm-color-primary-darker: ${s.darker};`, `--ifm-color-primary-darkest: ${s.darkest};`,
    `--ifm-color-primary-light: ${s.light};`, `--ifm-color-primary-lighter: ${s.lighter};`, `--ifm-color-primary-lightest: ${s.lightest};`,
  ].map((l) => indent + l).join('\n')
  return `/* ${cfg.name} colours from the accent ${cfg.accent}. Light and dark themes are both defined. */
:root {
${block(light)}
  --ifm-code-font-size: 95%;
  --docusaurus-highlighted-code-line-bg: rgba(0, 0, 0, 0.1);
}

[data-theme='dark'] {
${block(dark)}
  --docusaurus-highlighted-code-line-bg: rgba(0, 0, 0, 0.3);
}

/* Screenshots: rounded, with a soft border, never wider than the page. */
.markdown img {
  border: 1px solid var(--ifm-color-emphasis-300);
  border-radius: 10px;
  max-width: 100%;
  height: auto;
}

/* Tables: a little room to breathe. */
.markdown table td, .markdown table th { padding: 0.55rem 0.8rem; }
`
}

/**
 * A neutral page as Docusaurus reads it: the title (or the sidebar label) in the front matter, the position as
 * sidebar_position, the home page on the slug "/", and the heading written into the body.
 * Links and admonitions need no change: Docusaurus understands the neutral forms as they are.
 */
export function pageContent(p: Page): string {
  const fm = [`title: ${yamlValue(p.label ?? pageTitle(p))}`]
  if (p.order !== null) fm.push(`sidebar_position: ${p.order}`)
  if (p.description) fm.push(`description: ${yamlValue(p.description)}`)
  if (p.home) fm.push('slug: /')
  return `---\n${fm.join('\n')}\n---\n\n# ${pageTitle(p)}\n\n${p.body.trim()}\n`
}

/** _category_.json is the same idea in both worlds: "order" becomes Docusaurus's "position". */
function categoryContent(raw: string, rel: string): string {
  let data: Record<string, unknown> = {}
  try { data = JSON.parse(raw) } catch { /* an unreadable file gives a plain category: check reports it */ }
  const out: Record<string, unknown> = { label: typeof data.label === 'string' && data.label ? data.label : pretty(posix.basename(posix.dirname(rel))) }
  if (typeof data.order === 'number') out.position = data.order
  return JSON.stringify(out, null, 2) + '\n'
}

export const docusaurus: Engine = {
  id: 'docusaurus',
  generatedRoot,
  socialCard: (cfg) => ({ file: join(cfg.dir, 'static', 'img', 'social-card.png') }),

  managed(cfg, root): Managed[] {
    const d = (p: string) => join(cfg.dir, p)
    const pages = loadPages(root, cfg)
    const files: Managed[] = [
      { path: d('docusaurus.config.ts'), content: configTs(cfg, faviconFile(cfg, root), pages), style: 'slash' },
      { path: d('sidebars.ts'), content: SIDEBARS, style: 'slash' },
      { path: d('src/css/notarius.css'), content: themeCss(cfg), style: 'block' },
    ]
    for (const p of pages) files.push({ path: join(generatedRoot(cfg, p.locale), p.rel), content: pageContent(p), style: 'yaml' })
    for (const l of cfg.locales) {
      const base = join(root, neutralRoot(cfg, l))
      for (const rel of listFiles(base, (n) => n === '_category_.json')) {
        files.push({ path: join(generatedRoot(cfg, l), rel), content: categoryContent(readFileSync(join(base, rel), 'utf8'), rel), style: 'json' })
      }
    }
    // A footer that differs in another language is a theme translation: Docusaurus reads it from footer.json.
    for (const l of cfg.locales) {
      const text = cfg.footer?.[l]
      if (!text || l === cfg.defaultLocale || text === cfg.footer?.[cfg.defaultLocale]) continue
      const entry = { message: text, description: `${MARKER} (notarius sync). The copyright line of the footer, from notarius.json.` }
      files.push({ path: d(join('i18n', l, 'docusaurus-theme-classic', 'footer.json')), content: `{\n  "copyright": ${JSON.stringify(entry)}\n}\n`, style: 'raw' })
    }
    return files
  },

  seeds(cfg, root): Seed[] {
    const d = (p: string) => join(cfg.dir, p)
    return [
      { path: d('src/css/custom.css'), content: `/* Your own rules for ${cfg.name}. Notarius never rewrites this file. */\n` },
    ...(['favicon.ico', 'favicon.png'].some((f) => existsSync(join(root, cfg.dir, 'static', 'img', f))) ? [] : [{ path: d('static/img/favicon.svg'), content: faviconSvg(cfg) }]),
      { path: d('tsconfig.json'), content: JSON.stringify({ extends: '@docusaurus/tsconfig', compilerOptions: { baseUrl: '.' }, exclude: ['.docusaurus', 'build'] }, null, 2) + '\n' },
      { path: d('.gitignore'), content: 'node_modules/\nbuild/\n.docusaurus/\n' },
    ]
  },

  packageJson(cfg) {
    const deps: Record<string, string> = {
      '@docusaurus/core': V, '@docusaurus/preset-classic': V, '@mdx-js/react': '^3.0.0', clsx: '^2.0.0', 'prism-react-renderer': '^2.3.0', react: '^19.0.0', 'react-dom': '^19.0.0',
    }
    if (cfg.faster) deps['@docusaurus/faster'] = V
    if (cfg.llms) deps['docusaurus-plugin-llms'] = '^0.6.2'
    if (cfg.mermaid) deps['@docusaurus/theme-mermaid'] = V
    if (cfg.search) deps['@easyops-cn/docusaurus-search-local'] = '^0.55.3'
    return {
      name: packageName(cfg), version: '0.0.0', private: true,
      scripts: { docusaurus: 'docusaurus', start: 'docusaurus start', build: 'docusaurus build', serve: 'docusaurus serve', clear: 'docusaurus clear', typecheck: 'tsc' },
      dependencies: deps,
      devDependencies: { '@docusaurus/module-type-aliases': V, '@docusaurus/tsconfig': V, '@docusaurus/types': V, typescript: '~5.6.2' },
      browserslist: { production: ['>0.5%', 'not dead', 'not op_mini all'], development: ['last 3 chrome version', 'last 3 firefox version', 'last 5 safari version'] },
      engines: { node: '>=18.0' },
      overrides: { webpack: '5.97.1' },
    }
  },

  requiredDeps(cfg, pages) {
    return ['@docusaurus/core', '@docusaurus/preset-classic', ...(pages.some((p) => p.aliases.length) ? ['@docusaurus/plugin-client-redirects'] : []), ...(cfg.llms ? ['docusaurus-plugin-llms'] : []), ...(cfg.faster ? ['@docusaurus/faster'] : []), ...(cfg.mermaid ? ['@docusaurus/theme-mermaid'] : []), ...(cfg.search ? ['@easyops-cn/docusaurus-search-local'] : [])]
  },
}
