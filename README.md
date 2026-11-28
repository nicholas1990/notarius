# notarius

One documentation setup for many sites, with the engine of your choice.

**Notarius** keeps the documentation sites of your projects consistent: the same structure, the same languages, the same checks, whichever static documentation engine renders them. You write your pages **once, in a format that belongs to no engine**, and describe the site in a small `notarius.json` (name, accent colour, languages, features). Notarius turns both into what the engine reads.

It supports two engines today: [Docusaurus](https://docusaurus.io) and [Starlight](https://starlight.astro.build) (Astro). Changing engine means changing one word in `notarius.json`, not rewriting the pages.

> Status: early (0.1). Both engines are built and tested end to end; nothing is published to npm yet.

## Quick start

Requires [Bun](https://bun.sh). From the project that needs a documentation site:

```sh
bun /path/to/notarius/src/cli.ts init --engine starlight --name my-project --accent '#7c3aed' --locales en,it --repo me/my-project
cd docs && npm install && npm run dev
```

`init` writes `notarius.json`, the engine's config and theme, a `package.json`, and a starter page in every language. Starlight needs Node 22.23.4 or newer.

Already have a Docusaurus site? Create the project with `init`, then bring its pages in (see [Importing](#importing-an-existing-site)).

## The content model

Your pages live in `docs/content/<language>/`, and nothing in there is specific to an engine:

```
docs/content/en/
  01-start/
    _category_.json      { "label": "Start", "order": 1 }
    intro.md
    setup.md
  02-use/
    guide.md
```

A page is Markdown with a flat front matter:

```md
---
title: "reddit-mcp"        # the page heading. The body has no "# title" of its own
label: "Introduction"      # the name in the sidebar, when it differs from the title
order: 1                   # position among the pages of its folder
description: "What it is"  # a short summary
home: true                 # the one page that is the home of the language
aliases: ["/old-name"]      # old addresses of the page: they redirect to it
---

See [the setup](./setup.md#install) and [the guide](../02-use/guide.md).
```

- Links to other pages are **relative links to their `.md` files**, as they would be on GitHub. `check` fails on a broken one.
- Images and other files sit **next to the pages**, in the same folders (`![Alt text](./shot.png)`). They are copied byte for byte to each engine, and removed from the site when they leave the content. `check` fails on a broken image and warns about a missing alt text.
- Sections are folders with a number prefix; the sidebar is built from them.
- Admonitions use `:::note`, `:::tip`, `:::caution`, `:::danger`, and also `:::info` and `:::warning`.
- Only `.md` pages. Unknown front matter keys and nested values are errors, so nothing is quietly ignored. `aliases` is the one list, on one line.
- Rename or move a page? Put its old address in `aliases` and the old link keeps working, in both engines. `check` fails on an alias used twice.

`notarius sync` turns this into each engine's own pages:

| In the content | Docusaurus | Starlight |
| --- | --- | --- |
| `title` | the `# heading` in the body | the `title` front matter, which Starlight prints as the heading |
| `label` | the `title` front matter (its sidebar name) | `sidebar.label` |
| `order` | `sidebar_position` | `sidebar.order` |
| `home: true` | `slug: /` | the page becomes `index.md` of the language, and is first in the sidebar |
| `.md` links | kept as they are | rewritten to addresses on the built site |
| `:::info` / `:::warning` | kept | `:::note` / `:::caution` |
| `aliases` | `@docusaurus/plugin-client-redirects`, set up for you (one list per language) | Astro `redirects`, with the site's base in the destination |
| `_category_.json` | copied (`order` becomes `position`) | read to build the sidebar and its translated labels |

The generated pages carry a `Managed by Notarius` line. Edit the content, not them: `sync` rewrites them, and removes a generated page whose source is gone.

## Commands

| Command | What it does |
| --- | --- |
| `init` | Creates `notarius.json` and a starter site. Options: `--engine`, `--name`, `--accent`, `--locales en,it`, `--repo owner/name`, `--tagline`, `--url`, `--dir`, `--mermaid`, `--no-search`, `--no-social`. |
| `sync` | Generates the engine's pages and config from the content, and plants the starter files that are missing. `--dry-run` shows what would change; `--force` takes over a file that is not managed. |
| `check` | Reports content problems, broken links and images, pages missing in a language (or left untranslated: the same text in two languages), out-of-date or missing generated files, and missing npm dependencies. `--strict` also fails on warnings. `--links` also asks every external address once: a page that is gone (404, 410) is an error, a server that fails or does not answer a warning. |
| `watch` | Keeps the site in step while you write: syncs now, and again whenever `docs/content/` or `notarius.json` changes, and prints what `check` finds. |
| `dev` | `watch`, and also starts the engine's own development server in the site folder (`npm run start` or `dev`). The page you edit is regenerated and the browser reloads. |
| `import` | Brings an existing Docusaurus site's pages into the content model. `--from docusaurus`, `--source <folder>`, `--force`. |
| `eject` | Stops managing the files: removes the marker, so the site is a plain Docusaurus or Starlight site that Notarius leaves alone. |

All commands take `--root <folder>` (default: the current folder).

## Importing an existing site

```sh
notarius init --engine docusaurus --name my-project --locales en,it   # then:
notarius import --from docusaurus --source "docs/i18n/{locale}/docusaurus-plugin-content-docs/current" --force
notarius check && notarius sync
```

In Docusaurus the front matter title is the sidebar name and the heading is written in the body; in the content model the title is the heading and the label is the sidebar name. `import` makes that change (`# heading` becomes `title`, the old `title` becomes `label`, `sidebar_position` becomes `order`, `slug: /` becomes `home: true`) and carries the images next to the pages. It **lists everything it could not carry**: other front matter keys, MDX imports, files outside the docs folder. Nothing is dropped silently.

## notarius.json

```json
{
  "engine": "starlight",
  "name": "my-project",
  "tagline": "What it does, in one line",
  "repo": "me/my-project",
  "accent": "#7c3aed",
  "locales": ["en", "it"],
  "mermaid": true,
  "footer": { "en": "my-project is an independent project.", "it": "my-project è un progetto indipendente." }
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
| `footer` | none | Text shown at the bottom of every page: one string, or one per language. Docusaurus has a footer setting (other languages use a theme translation); for Starlight Notarius writes a small component that wraps the default footer |
| `branch` | `main` | The branch the "Edit this page" links point to (Docusaurus) |
| `trailingSlash` | `true` | Addresses end in a slash (`/start/intro/`). GitHub Pages serves them that way, so the canonical addresses and the sitemap match what is served, and no request is redirected. Docusaurus asks for it to be explicit; `false` is for hosts that want it and is not supported by Starlight |
| `social` | `false` (`init` writes `true`) | Draw the picture shown when a page is shared (Open Graph and Twitter cards): name, tagline and repository on the accent colour, 1200 x 630. Written to `static/img/social-card.png` (Docusaurus) or `public/social-card.png` (Starlight), and referenced in the page head |
| `llms` | `false` | Write `llms.txt` and `llms-full.txt`, so assistants can read the docs without parsing HTML. Docusaurus uses [docusaurus-plugin-llms](https://github.com/rachfop/docusaurus-plugin-llms) (one set per language); Starlight uses [starlight-llms-txt](https://github.com/delucis/starlight-llms-txt) (default language only). Needs the plugin's npm package |
| `faster` | `true` | Docusaurus only: [Docusaurus Faster](https://docusaurus.io/blog/releases/3.6#docusaurus-faster) (rspack, swc, lightning CSS), which `future.v4` turns on. `false` opts out (a real build went from 11 s to 125 s). Needs `@docusaurus/faster` |

Unknown keys are an error, so a typo does not silently do nothing.

## What the Docusaurus engine sets up

Beyond the config, theme and pages, the generated `docusaurus.config.ts` turns on what a documentation site should have:

- **Fast builds:** the `future.v4` flag, which turns on Docusaurus Faster (several times quicker, and 10 times on a site with search and diagrams).
- **A strict build:** a broken link, a broken `#anchor` or two pages on one address fail the build.
- **"Edit this page"** links to the page in `docs/content/`, which is what to change, not the generated copy.
- **Code highlighting** for the languages your fenced blocks use (TOML, Dockerfile, Rust...), found by reading the pages.
- **Reading comfort:** a sidebar that can be hidden and collapses other sections, a table of contents down to level 4, light or dark following the system, a `theme-color` for mobile browsers.
- **A social card** for shared links, drawn from the site's name, tagline and colour (see `social`), with the Open Graph and Twitter tags.
- **A footer per language**, and local search with highlighted terms when `search` is on.

## What is managed, what is yours

| | Docusaurus | Starlight |
| --- | --- | --- |
| Managed (rewritten by `sync`) | `docusaurus.config.ts`, `sidebars.ts`, `src/css/notarius.css`, every generated page and `_category_.json` | `astro.config.mjs`, `src/styles/notarius.css`, `src/components/NotariusFooter.astro` when `footer` is set, every generated page |
| Yours (written once, never touched) | `docs/content/`, `src/css/custom.css`, `package.json`, `tsconfig.json`, favicon | `docs/content/`, `src/styles/custom.css`, `package.json`, `src/content.config.ts`, favicon |

Put your own CSS in `custom.css`. If you replace a managed file with your own, `sync` sees there is no marker and leaves it alone.

## Languages

Every language is written side by side in `docs/content/<language>/`, and no language is a "source" that gets translated. `check` tells you when a page exists in one language and not in another.

## What the model does not cover

The content model is deliberately small: plain Markdown, a few front matter keys, folders and relative links. Each engine has extras that stay outside it (MDX components, tabs, custom layouts). If a site needs them, `eject` it and carry on as a plain Docusaurus or Starlight site.

## Development

```sh
bun install
bun run check   # types, lint, tests
```

## The social card

The picture is drawn as an SVG and turned into a PNG by [resvg](https://github.com/yisibl/resvg-js) running as WebAssembly, so it comes out the same on every machine, with the font [Inter](https://rsms.me/inter/) that travels with Notarius (`assets/fonts/`). Drawing takes about 100 ms. `sync` redraws it only when the name, tagline, colour or repository changes: a small `.notarius-social.json` next to the site records what it was drawn from, and `check` compares that, not the bytes of the PNG. A `social-card.png` you put there yourself is left alone.

## Licence

MIT. The social card font, Inter, is under the [SIL Open Font License](assets/fonts/OFL.txt); resvg is MPL-2.0.
