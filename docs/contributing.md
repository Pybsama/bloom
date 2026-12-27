---
title: Contributing
description: "Report bugs, suggest formats, run the tests, or contribute code and documentation."
order: 10
group: Community
---

## Good places to help

- **Report a bug.** [Open an issue](https://github.com/proudhAteR/bloom/issues) with your OS, `bloom --version`, steps to reproduce, and the expected and actual results. Remove personal data and secrets from any examples.
- **Suggest a format.** Tell us which app you use, what its config looks like, and which settings you want to change.
- **Improve a guide.** The website reads Markdown from [the CLI repo’s docs folder](https://github.com/proudhAteR/bloom/tree/main/docs). Edit the source there and use relative links between pages.
- **Contribute code.** See [Architecture](./architecture.md#adding-a-format-or-editor) for a walkthrough of a new editor.

## Development setup

Install Git and [Bun](https://bun.com), then clone the repository and install its dependencies.

```sh
git clone https://github.com/proudhAteR/bloom.git
cd bloom
bun install
```

Run the test suite from the repository root.

```sh
bun test
```

Run the CLI from source without installing a binary. The `peek` command uses your normal Bloom config and creates it if missing.

```sh
bun run index.ts --help
bun run index.ts peek -q 'font.face'
```

The CLI requires no build step while developing — Bun runs the TypeScript directly. `./install.sh` is only needed when you want a standalone binary. Tests are split between the CLI, config path interpolation, palette and petal resolution and files, Ghostty parsing, and the JSON editor; see [Architecture](./architecture.md) for a tour of the codebase.

## What’s next

See the [project roadmap](https://github.com/proudhAteR/bloom#whats-next) for ideas such as config autocomplete and clearer command feedback. Check open issues before starting a larger change.

## Opening a pull request

1. Fork the repo and create a branch for your change.
2. Keep the change focused — one feature or fix per pull request.
3. Run `bun test`, and add tests when you touch behavior.
4. Describe what changed and why in the pull request.

For a new format or editor, the [Architecture guide](./architecture.md#adding-a-format-or-editor) lists the files to add and wire up.

Not sure where to start? Open an [issue](https://github.com/proudhAteR/bloom/issues) and say hi — I'd love to hear what you want Bloom to do next.

## License

Bloom is open source under the [MIT License](../LICENSE).
