# notarius

One documentation setup for many sites, with the engine of your choice.

**Notarius** keeps the documentation sites of your projects consistent: the same structure, the same languages, the same checks, whichever static documentation engine renders them. You describe a site once (name, accent colour, languages, features) and Notarius writes and updates the engine-specific files.

> Status: early work in progress. Nothing is released yet.

## Planned

- Two engines to start with: [Docusaurus](https://docusaurus.io) and [Starlight](https://starlight.astro.build).
- Commands: `init`, `sync`, `check`.
- Files managed by Notarius are marked and refreshed by `sync`; everything else in a site stays yours, and a site can stop syncing at any time.
- Checks for broken links and for pages missing in one language.

## Licence

MIT
