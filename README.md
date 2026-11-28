# notarius

One documentation setup for many sites, with the engine of your choice.

**Notarius** keeps the documentation sites of your projects consistent: the same structure, the same languages, the same checks, whichever static documentation engine renders them. You describe a site once in a small `notarius.json` (name, accent colour, languages, features) and Notarius writes and updates the engine-specific files.

It supports two engines today: [Docusaurus](https://docusaurus.io) and [Starlight](https://starlight.astro.build) (Astro).

> Status: early (0.1). Both engines are built and tested end to end; nothing is published to npm yet.

## Quick start

Requires [Bun](https://bun.sh). From the project that needs a documentation site:

```sh
bun /path/to/notarius/src/cli.ts init --engine starlight --name my-project --accent '#7c3aed' --locales en,it --repo me/my-project
cd docs && npm install && npm run dev
```

`init` writes `notarius.json`, the engine's config and theme, a `package.json` and a starter page in every language.

## Commands

| Command | What it does |
| --- | --- |
| `init` | Creates `notarius.json` and a starter site. Options: `--engine`, `--name`, `--accent`, `--locales en,it`, `--repo owner/name`, `--tagline`, `--url`, `--dir`, `--mermaid`, `--no-search`. |
| `sync` | Rewrites the files Notarius manages and plants the starter files that are missing. `--dry-run` shows what would change; `--force` takes over a file that is not managed. |
| `check` | Reports out-of-date or missing managed files, missing npm dependencies, and pages that exist in one language but not in another. `--strict` also fails on warnings. |
| `eject` | Stops managing the files: removes the marker, so the site is a plain Docusaurus or Starlight site that Notarius leaves alone. |

All commands take `--root <folder>` (default: the current folder).

## notarius.json

```json
{
  "engine": "starlight",
  "name": "my-project",
  "tagline": "What it does, in one line",
  "repo": "me/my-project",
  "accent": "#7c3aed",
  "locales": ["en", "it"],
  "mermaid": true
}
```

| Key | Default | Meaning |
| --- | --- | --- |
| `engine` | (required) | `docusaurus` or `starlight` |
| `name` | (required) | Site title |
| `tagline` | empty | Short description |
| `repo` | none | `owner/name`: used for the GitHub link, and for `url` and `baseUrl` |
| `url`, `baseUrl` | from `repo` (GitHub Pages), else `https://example.com` and `/` | Where the site is served |
| `accent` | `#2563eb` | Accent colour; light and dark shades are derived from it |
| `locales` | `["en"]` | Languages; the first is the default unless `defaultLocale` says otherwise |
| `mermaid` | `false` | Mermaid diagrams |
| `search` | `true` | Local search |
| `dir` | `docs` | Folder of the site, inside the project |
| `footer` | none | Text shown at the bottom of every page. Docusaurus has a footer setting; for Starlight Notarius writes a small component that wraps the default footer |

Unknown keys are an error, so a typo does not silently do nothing.

## What is managed, what is yours

Notarius owns only a few files, and each starts with a `Managed by Notarius` line:

| | Docusaurus | Starlight |
| --- | --- | --- |
| Managed (rewritten by `sync`) | `docusaurus.config.ts`, `sidebars.ts`, `src/css/notarius.css` | `astro.config.mjs`, `src/styles/notarius.css`, and `src/components/NotariusFooter.astro` when `footer` is set |
| Yours (written once, never touched) | `src/css/custom.css`, `package.json`, `tsconfig.json`, favicon, all pages | `src/styles/custom.css`, `package.json`, `src/content.config.ts`, favicon, all pages |

Put your own CSS in `custom.css`, and add pages freely. If you replace a managed file with your own, `sync` sees there is no marker and leaves it alone.

## Languages

Every language is written side by side, and no language is a "source" that gets translated:

- Docusaurus: `docs/i18n/<locale>/docusaurus-plugin-content-docs/current/`
- Starlight: `docs/src/content/docs/<locale>/`

Sections are folders with a numeric prefix (`01-start`, `02-use`) and a `_category_.json` with a `label`. The sidebar is built from the folders, so there is no list to keep in step. `check` tells you when a page exists in one language and not in another.

## What is not shared between engines

The content is plain Markdown, but each engine has its own extras: MDX components, front matter such as `sidebar_position` (Docusaurus) against `sidebar.order` (Starlight), and so on. Notarius keeps the shared part small on purpose. Moving a site from one engine to the other means moving its pages by hand; the config and theme are what Notarius regenerates.

## Development

```sh
bun install
bun run check   # types, lint, tests
```

## Licence

MIT
