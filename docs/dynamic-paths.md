---
title: Dynamic paths
description: "Use placeholders and palettes to select different settings for each app."
order: 4
group: Guides
---

Sometimes the same choice has a different name in different apps. Starship and Ghostty can share a palette even though one calls it `catppuccin_mocha` and the other `Catppuccin Mocha`. Use `${...}` in a mapping's `from` path to read a value from another part of your Bloom config, and use `theme.active` to read the selected palette. `theme.active` is a computed macro for `palettes.${theme.palette}`: with `theme.palette` set to `"catppuccin"`, `theme.active.ghostty` means `palettes.catppuccin.ghostty`.

Inside a petal mapping, a leading `active_palette` is a petal-scoped macro for `theme.active.<petal.name>`. The Starship petal can use `"from": "active_palette"` to read `theme.active.starship`, and the Zed petal can use `"from": "active_palette.${theme.variant}"` to read `theme.active.zed.${theme.variant}`. That avoids repeating the app name and works for both inline and external petals. External petal files use the same mapping syntax and omit `name`. See [The `active_palette` macro](./configuration.md#the-active_palette-macro) for the full rules.

## Share one theme across apps

Adjust the paths to match your existing files. Define the named [Starship palettes](https://starship.rs/config/) in `starship.toml` and check the names of your installed Ghostty themes and Zed themes. This example keeps both palettes inline and selects a variant:

```json
{
    "theme": {
        "palette": "catppuccin",
        "variant": "regular"
    },
    "palettes": {
        "catppuccin": {
            "starship": "catppuccin_mocha",
            "ghostty": "Catppuccin Mocha",
            "zed": {
                "regular": "Catppuccin Mocha",
                "italic": "Catppuccin Mocha Italic"
            }
        },
        "kanagawa": {
            "starship": "kanagawa_dragon",
            "ghostty": "Kanagawa Dragon",
            "zed": {
                "regular": "Kanagawa Dragon",
                "italic": "Kanagawa Dragon Italic"
            }
        }
    },
    "petals": [
        {
            "name": "starship",
            "path": "~/.config/starship.toml",
            "mappings": [
                { "from": "active_palette", "to": "palette" }
            ]
        },
        {
            "name": "ghostty",
            "path": "~/.config/ghostty/config.ghostty",
            "format": "ghostty",
            "mappings": [
                { "from": "active_palette", "to": "theme" }
            ]
        },
        {
            "name": "zed",
            "path": "~/.config/zed/settings.json",
            "mappings": [
                { "from": "active_palette.${theme.variant}", "to": "theme" }
            ]
        }
    ]
}
```

You can also move a palette to its own file without changing any mapping. For example, save the `kanagawa` object as `~/.config/bloom/palettes/kanagawa.json`:

```json
{
    "starship": "kanagawa_dragon",
    "ghostty": "Kanagawa Dragon",
    "zed": {
        "regular": "Kanagawa Dragon",
        "italic": "Kanagawa Dragon Italic"
    }
}
```

Then remove `kanagawa` from the inline `palettes` object. Repeat this for each palette you want to externalize: `catppuccin.json` and `kanagawa.json` can both live under `~/.config/bloom/palettes/`, and selecting either one is just a `theme.palette` change. The filename stem supplies the key, and mixed inline and external definitions are combined when Bloom reads the config. External files use the same JSON-with-comments and trailing-comma syntax as `config.json`, and Bloom never modifies them. See [Palettes](./configuration.md#palettes) for the full file rules, multiple-file examples, and duplicate handling.

## Preview with peek

With the example saved, run these queries. Single quotes keep the shell from interpreting the placeholder.

```sh
bloom peek -q 'theme.active.starship'
bloom peek -q 'theme.active.zed.${theme.variant}'
bloom peek -t
```

The first query prints `"catppuccin_mocha"`. With `theme.variant` set to `regular`, the second prints `"Catppuccin Mocha"`. If you change `theme.variant` to `italic`, the same query prints `"Catppuccin Mocha Italic"`. `bloom peek -t` lists every palette from inline and external sources:

```json
{
    "catppuccin": {
        "starship": "catppuccin_mocha",
        "ghostty": "Catppuccin Mocha",
        "zed": {
            "regular": "Catppuccin Mocha",
            "italic": "Catppuccin Mocha Italic"
        }
    },
    "kanagawa": {
        "starship": "kanagawa_dragon",
        "ghostty": "Kanagawa Dragon",
        "zed": {
            "regular": "Kanagawa Dragon",
            "italic": "Kanagawa Dragon Italic"
        }
    }
}
```

`theme.active` is not a real key in your config; it is computed from the selected palette object in memory. The long form `palettes.${theme.palette}.ghostty` prints the same value as `theme.active.ghostty`. In the Zed petal, `"from": "active_palette"` resolves to `theme.active.zed`, which is the nested `{ "regular": ..., "italic": ... }` object, so `${theme.variant}` is needed to pick the string (`"from": "active_palette.${theme.variant}"`). If a palette stores `"zed": "Catppuccin Mocha"` directly, `"from": "active_palette"` is enough. Palette names and petal names are literal keys, including names with dots.

To switch all three apps and pick a variant, run `bloom apply -t kanagawa -v italic`. Bloom resolves the mappings with `kanagawa` selected and `italic` as the variant, writes `kanagawa_dragon` to Starship, `Kanagawa Dragon` to Ghostty, and `Kanagawa Dragon Italic` to Zed, then saves `theme.palette` and `theme.variant` as the active selections. The mappings and palette definitions stay the same. Running `bloom peek -q 'theme.active.zed.${theme.variant}'` afterwards prints `"Kanagawa Dragon Italic"`.

## How paths resolve

- **Static paths** use dot notation and array indexes, such as `font.face`, `themes.available[1]`, or `petals[0].name`. You can combine references and array indexes, as in `catalogs.${selection.group}[${selection.index}].${apps[0]}`.
- **`theme.active` is a computed alias.** It stands for the selected entry in top-level `palettes`, so `theme.active` means `palettes.${theme.palette}` and `theme.active.zed.${theme.variant}` means `palettes.${theme.palette}.zed.${theme.variant}`. It is built in memory for lookups when a palette is selected and is never persisted. The long form resolves to the same value.
- **`active_palette` inside a petal mapping is a petal-scoped macro.** A leading `active_palette` resolves to `theme.active.<petal.name>`, and `active_palette.<rest>` resolves to `theme.active.<petal.name>.<rest>`. The petal name is used as one literal key, even when it contains dots. This macro is only expanded while resolving a petal's mappings; placeholders and `bloom peek -q` use normal config paths such as `theme.active.zed`.
- **Placeholders** use `${config.path}` relative to the root of Bloom's config. The selector can itself contain dots and array indexes, like `${choices.names[0]}`.
- **Selector values** must be a non-blank string or a nonnegative safe integer. Booleans, objects, arrays, `null`, fractions, negative numbers, and blank strings are rejected. Dots or brackets inside a selected name stay part of that key.
- **The final value is returned untouched.** If `catalogs.logos.${theme.logo}.color` selects an object, a JSON petal receives the whole object; each destination format still enforces its own value types. Values containing `${...}` text are not expanded again.
- **Placeholders are resolved once.** Nested placeholders and recursive references are errors. Bloom never evaluates expressions, reads environment variables for placeholders, or interpolates `to`, file paths, or the final value. `${process.env.HOME}` is simply a key lookup inside your config.
- **Only `from` is interpolated.** A mapping's `to` and the petal `path` are always literal.

### Key names and escapes

A selected name such as `night.v2` is treated as one key. To address a literal `${name}` key in a path, escape the dollar sign — in JSON that means writing a double backslash:

```json
{ "from": "catalogs.\\${name}", "to": "value" }
```

Bloom reads the key `catalogs`, then the literal key `${name}` inside it. This is different from `catalogs.${name}`, which looks up a `name` key and uses its value.

## Errors

Interpolation and palette problems stop the run before any file is written. Messages include the petal name and destination, for example:

```text
Error: Petal 'ghostty', target 'theme': Missing reference 'theme.palette' in 'palettes.${theme.palette}.ghostty'.
```

Common causes are a malformed placeholder, a missing reference, a selector that resolves to an unsupported type, an expanded path that does not exist in the config, or an active palette lookup when no usable palette is selected:

- `Bloom config path 'theme.active.ghostty' does not exist.` — no palette is selected. Set `theme.palette` or define and select a palette. The same applies after a petal mapping expands `active_palette` to `theme.active.<petal.name>`. Direct `theme.palette` mappings do not need an active value and keep working when `theme.palette` is empty.
- `Active palette 'missing' is not defined in 'palettes'. Defined palettes: catppuccin, kanagawa.` — `theme.palette` names a palette that is not in the inline or external sources. Fix the selection, add the palette, or choose one of the listed names.
- `Duplicate palette name 'catppuccin' is defined in both ...` — the same name appears inline and in an external file. Rename or remove one definition.
- `Invalid palette file '<path>' ...` or `Cannot read palette file '<path>': ...` — fix the file syntax or permissions, or remove the broken file. A missing `~/.config/bloom/palettes` directory is fine.

Use `bloom peek -q '<path>'` to test a path or `bloom peek -t` to check the combined palettes before running `bloom apply`. See [Troubleshooting](./troubleshooting.md#palette-problems) for recovery details.

## Overrides run first

Command-line overrides such as `bloom apply -t kanagawa -v italic` are applied to the in-memory config before the effective view is built and placeholders are resolved. That means `theme.active`, the petal-scoped `active_palette` macro, and `${theme.palette}` / `${theme.variant}` see the new selections for this run, even though the saved config is only updated after every petal succeeds. Computed `theme.active` data and external palette or petal entries are never written back to the config file.
