import { JSONC } from "bun";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readlink, stat, rm, rmdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import baseConfig from "../config/base.json";
import { version } from "../package.json";
import { isBloomConfig } from "../utils/validation";

const entryPoint = fileURLToPath(new URL("../index.ts", import.meta.url));

const tempName = `bloom-${process.getuid?.() ?? "user"}`;
let root: string;
let cwd: string;
let home: string;
let configPath: string;

beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "bloom-cli-"));
    cwd = join(root, "work");
    home = join(root, "home");
    configPath = join(home, ".config", "bloom", "config.json");

    await mkdir(cwd);
    await mkdir(dirname(configPath), { recursive: true });
});

afterEach(async () => {
    await rm(root, { recursive: true, force: true });
});

async function runCli(args: string[], overrides: Record<string, string | undefined> = {}) {
    const env: Record<string, string | undefined> = {
        ...process.env,
        HOME: home,
        TMPDIR: root,
        VISUAL: "",
        EDITOR: "",
        ...overrides,
    };
    for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key];

    const child = Bun.spawn([process.execPath, entryPoint, ...args], {
        cwd,
        env,
        stdout: "pipe",
        stderr: "pipe",
    });
    const [exitCode, stdout, stderr] = await Promise.all([
        child.exited,
        child.stdout.text(),
        child.stderr.text(),
    ]);
    return { exitCode, stdout, stderr };
}

async function expectNoWorkingCopies() {
    const files = await readdir(join(root, tempName), { recursive: true });
    expect(files.filter(file => file.endsWith(".tmp"))).toEqual([]);
}

describe("Bloom CLI", () => {
    test("--version prints the package version without creating a config", async () => {
        const result = await runCli(["--version"]);
        expect(result.exitCode).toBe(0);
        expect(result.stdout.trim()).toBe(version);
        expect(await Bun.file(configPath).exists()).toBe(false);
    });

    test("refuses a symlink as the temporary directory", async () => {
        await symlink(cwd, join(root, tempName));
        const result = await runCli(["peek"]);
        expect(result.exitCode).not.toBe(0);
        expect(result.stderr).toContain("Refusing unsafe Bloom directory");
        expect(await readdir(cwd)).toEqual([]);
    });

    test("applies through dotconf symlinks without replacing them", async () => {
        const dotconf = join(root, "dotconf");
        const bloomTarget = join(dotconf, "bloom", ".config", "bloom");
        const petalTarget = join(dotconf, "zed", ".config", "zed", "settings.json");
        const petalPath = join(home, ".config", "zed", "settings.json");
        const bloomLink = dirname(configPath);
        const configTarget = join(bloomTarget, "config.json");
        const petalName = `zed-${crypto.randomUUID()}`;

        await mkdir(bloomTarget, { recursive: true });
        await mkdir(dirname(petalTarget), { recursive: true });
        await mkdir(dirname(petalPath), { recursive: true });
        await rmdir(bloomLink);
        await symlink(bloomTarget, bloomLink, "dir");
        await symlink(petalTarget, petalPath, "file");

        const original = '{\n  // Keep this comment.\n  "ui_font_family": "Original"\n}\n';
        await Bun.write(petalTarget, original);
        await Bun.write(configTarget, JSON.stringify({
            font: { face: "JetBrains Mono", size: 13 },
            petals: [{
                name: petalName,
                path: petalPath,
                format: "json",
                mappings: [{ from: "font.face", to: "ui_font_family" }],
            }],
        }));

        async function expectLinksIntact() {
            expect(await readlink(bloomLink)).toBe(bloomTarget);
            expect(await readlink(petalPath)).toBe(petalTarget);
        }

        expect((await runCli(["apply"])).exitCode).toBe(0);
        const firstApplied = original.replace("Original", "JetBrains Mono");
        expect(await Bun.file(petalTarget).text()).toBe(firstApplied);
        await expectLinksIntact();

        expect((await runCli(["apply", "-f", "JetBrains Mono"])).exitCode).toBe(0);
        expect(await Bun.file(petalTarget).text()).toBe(original.replace("Original", "JetBrains Mono"));
        expect((await Bun.file(configTarget).json()).font.face).toBe("JetBrains Mono");
        await expectLinksIntact();
    });
    test("creates the config before opening the editor and forwards editor arguments", async () => {
        const result = await runCli(["edit"], { VISUAL: "echo --wait", EDITOR: "false" });

        expect(result.exitCode).toBe(0);
        expect(result.stdout.trim()).toBe("--wait " + configPath);
        expect(await Bun.file(configPath).json()).toEqual(baseConfig);
        expect(result.stderr).toBe("");
    });

    test("seeds a missing config on peek and preserves an existing config", async () => {
        await rm(dirname(configPath), { recursive: true });
        const first = await runCli(["peek"]);
        expect(first.exitCode).toBe(0);
        expect(JSON.parse(first.stdout)).toEqual(baseConfig);
        expect(await Bun.file(configPath).json()).toEqual(baseConfig);

        const custom = '{\n  // Preserve this comment.\n  "petals": []\n}\n';
        await Bun.write(configPath, custom);
        expect((await runCli(["peek", "-p"])).exitCode).toBe(0);
        expect(await Bun.file(configPath).text()).toBe(custom);
    });

    test("the starter config passes validation without accessing any linked files", () => {
        expect(isBloomConfig(baseConfig)).toBe(true);
    });

    test("skips blank petals and infers a format left empty on a configured petal", async () => {
        const path = join(cwd, "app.toml");
        const config = {
            value: "blue",
            petals: [
                { name: "", path: "", mappings: [], format: "" },
                { name: "app", path, mappings: [{ from: "value", to: "color" }], format: "" },
            ],
        };
        await Bun.write(configPath, JSON.stringify(config));
        await Bun.write(path, 'color = "red"\n');

        expect((await runCli(["apply"])).exitCode).toBe(0);
        expect(await Bun.file(path).text()).toBe('color = "blue"\n');
        expect(await Bun.file(configPath).json()).toEqual(config);
    });

    test("rejects a partially filled petal", async () => {
        const petals = [{ name: "app", path: "", mappings: [], format: "" }];
        await Bun.write(configPath, JSON.stringify({ petals }));

        const result = await runCli(["apply"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain("valid petals and mappings");
    });

    test("falls back to EDITOR when VISUAL is unset", async () => {
        const result = await runCli(["edit"], { EDITOR: "echo" });

        expect(result.exitCode).toBe(0);
        expect(result.stdout.trim()).toBe(configPath);
    });

    test.each(["--editor", "-e"])("edit uses %s before VISUAL and EDITOR", async (flag) => {
        const result = await runCli(["edit", flag, "echo"], { VISUAL: "false", EDITOR: "false" });
        expect(result.exitCode).toBe(0);
        expect(result.stdout.trim()).toBe(configPath);
    });

    test("bare peek prints the complete config without editing the source", async () => {
        const config = { font: { face: "SF Mono", size: 13 }, petals: [], enabled: false };
        const source = `// Keep this comment\n${JSON.stringify(config)}\n`;
        await Bun.write(configPath, source);

        const result = await runCli(["peek"], { VISUAL: "false" });

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toBe(JSON.stringify(config, null, 2) + "\n");
        expect(result.stderr).toBe("");
        expect(await Bun.file(configPath).text()).toBe(source);
    });

    test("peek prints a nested config value without launching the editor", async () => {
        await Bun.write(configPath, '{"font":{"face":"CLI test font"}}');
        await Bun.write(join(cwd, "config.json"), "{}");
        const result = await runCli(["peek", "-q", "font.face"], { VISUAL: "false" });

        expect(result.exitCode).toBe(0);
        expect(JSON.parse(result.stdout)).toBe("CLI test font");
        expect(result.stderr).toBe("");
    });

    test("peek highlights JSON output when color is enabled", async () => {
        await Bun.write(configPath, '{"font":{"face":"CLI test font","size":13}}');
        const result = await runCli(["peek", "-q", "font"], {
            FORCE_COLOR: "1",
            NO_COLOR: undefined,
            TERM: "xterm-256color",
        });

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain("\x1b[");
        expect(result.stdout.replace(/\x1b\[[0-9;]*m/g, "")).toBe(
            JSON.stringify({ face: "CLI test font", size: 13 }, null, 2) + "\n",
        );
        expect(result.stderr).toBe("");
    });

    test("peek keeps repeated queries in order without falling back to the full config", async () => {
        await Bun.write(configPath, '{"enabled":false,"count":0,"petals":[]}');
        const result = await runCli(["peek", "--no-petals", "-q", "enabled", "-q", "count"]);

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toBe("false\n0\n");
        expect(result.stderr).toBe("");
    });

    test.each(["--petals", "-p"])("lists only petals with %s", async (flag) => {
        await Bun.write(
            configPath,
            '{"font":"CLI test font","petals":[{"name":"test-editor","path":"settings.json","mappings":[{"from":"font","to":"font"}]}]}',
        );
        const result = await runCli(["peek", flag], { VISUAL: "false" });

        expect(result.exitCode).toBe(0);
        expect(JSON.parse(result.stdout)).toEqual([{
            name: "test-editor",
            path: "settings.json",
            mappings: [{ from: "font", to: "font" }],
        }]);
        expect(result.stdout).not.toContain("CLI test font");
        expect(result.stderr).toBe("");
    });

    test.each(["--themes", "-t"])("prints the configured theme presets with %s", async (flag) => {
        const palettes = { catppuccin: { starship: "catppuccin_mocha" } };
        await Bun.write(
            configPath,
            JSON.stringify({ theme: { palette: "catppuccin", presets: { palettes } }, petals: [] }),
        );
        const result = await runCli(["peek", flag], { VISUAL: "false" });

        expect(result.exitCode).toBe(0);
        expect(JSON.parse(result.stdout)).toEqual(palettes);
        expect(result.stderr).toBe("");
    });

    test("peek prints petals before the query result when both flags are set", async () => {
        await Bun.write(
            configPath,
            '{"font":"CLI test font","petals":[{"name":"test-editor","path":"settings.json","mappings":[{"from":"font","to":"font"}]}]}',
        );
        const result = await runCli(["peek", "--query", "font", "--petals"], { VISUAL: "false" });

        expect(result.exitCode).toBe(0);
        const { petals } = await Bun.file(configPath).json();
        expect(result.stdout.trim()).toBe(JSON.stringify(petals, null, 2) + '\n"CLI test font"');
        expect(result.stderr).toBe("");
    });

    test("peek reports unresolved interpolated queries before printing any selections", async () => {
        await Bun.write(configPath, '{"active":"unknown","presets":{},"petals":[]}');
        const result = await runCli(["peek", "-p", "-q", "presets.${active}"]);
        expect(result.exitCode).toBe(1);
        expect(result.stdout).toBe("");
        expect(result.stderr).toContain("presets.unknown");
        expect(result.stderr).toContain("presets.${active}");
    });

    test("one selector switches TOML and Ghostty presets and peek previews the same path", async () => {
        const starship = join(cwd, "starship.toml");
        const ghostty = join(cwd, "ghostty.conf");
        const from = "presets.palettes.${theme.palette}";
        const palettes = {
            catppuccin: { starship: "catppuccin_mocha", ghostty: "Catppuccin Mocha" },
            kanagawa: { starship: "kanagawa_dragon", ghostty: "Kanagawa Dragon" },
        };
        const petals = [
            { name: "starship", path: starship, format: "toml", mappings: [{ from: from + ".starship", to: "palette" }] },
            { name: "ghostty", path: ghostty, format: "ghostty", mappings: [{ from: from + ".ghostty", to: "theme" }] },
        ];
        await Bun.write(starship, 'palette = "old" # keep\n');
        await Bun.write(ghostty, "theme = old\n");

        for (const [palette, values] of Object.entries(palettes)) {
            const source = JSON.stringify({ theme: { palette }, presets: { palettes }, petals });
            await Bun.write(configPath, source);
            const preview = await runCli(["peek", "-q", from]);
            expect(preview.exitCode).toBe(0);
            expect(JSON.parse(preview.stdout)).toEqual(values);
            expect((await runCli(["apply"])).exitCode).toBe(0);
            expect(await Bun.file(starship).text()).toBe(`palette = "${values.starship}" # keep\n`);
            expect(await Bun.file(ghostty).text()).toBe(`theme = ${values.ghostty}\n`);
            expect(await Bun.file(configPath).text()).toBe(source);
        }
    });

    test.each([
        ["settings.jsonc", "json", "previous.jsonc", '{ // keep\r\n  "theme": "old"\r\n}'],
        ["starship.toml", "toml", "previous.toml", 'theme = "old" # keep\n'],
        ["ghostty.conf", "ghostty", "previous.conf", "theme = old\n"],
        ["config", "ghostty", "previous.ghostty", "theme = old\n"],
    ])("backs up %s byte for byte using its extension or format", async (file, format, backup, original) => {
        const path = join(cwd, file);
        await Bun.write(path, original);
        await Bun.write(configPath, JSON.stringify({
            theme: "new",
            petals: [{ name: "app", path, format, mappings: [{ from: "theme", to: "theme" }] }],
        }));

        const result = await runCli(["apply"]);
        expect(result.exitCode).toBe(0);
        const folder = join(root, tempName, "app");
        expect(await readdir(folder)).toEqual([backup]);
        expect(await Bun.file(join(folder, backup)).text()).toBe(original);
    });

    test.each(["-f", "--font"])("rejects apply %s without a value before writing any files", async (flag) => {
        const path = join(cwd, "settings.json");
        const settings = '{"font":"Original"}';
        const config = JSON.stringify({
            font: { face: "Mono" },
            petals: [{ name: "editor", path, mappings: [{ from: "font.face", to: "font" }] }],
        });
        await Bun.write(configPath, config);
        await Bun.write(path, settings);

        for (const rest of [[], ["--size", "14"]]) {
            const result = await runCli(["apply", flag, ...rest]);
            expect(result.exitCode).not.toBe(0);
            // Yargs translates the error, but the last line still names the option.
            const message = result.stderr.trim().split("\n").at(-1);
            expect(message).toMatch(flag === "-f" ? /\bf\b/ : /\bfont\b/);
            expect(await Bun.file(configPath).text()).toBe(config);
            expect(await Bun.file(path).text()).toBe(settings);
            expect(await Bun.file(join(root, tempName, "editor", "previous.json")).exists()).toBe(false);
        }
    });

    test("applies overrides before interpolation and preserves objects across shared destinations", async () => {
        const path = join(cwd, "app.json");
        const link = join(cwd, "app-link.json");
        await Bun.write(path, "{}");
        await symlink(path, link);
        const colors = { "1": "magenta", "2": "blue" };
        await Bun.write(configPath, JSON.stringify({
            font: { face: "old" },
            presets: { star: { colors, flags: [false, 0] } },
            petals: [
                { name: "logo", path, mappings: [{ from: "presets.${font.face}.colors", to: "logo.color" }] },
                { name: "flags", path: link, mappings: [{ from: "presets.${font.face}.flags", to: "flags" }] },
            ],
        }));
        const applied = await runCli(["apply", "-f", "star"]);
        expect(applied.exitCode).toBe(0);
        expect(await Bun.file(path).json()).toEqual({ logo: { color: colors }, flags: [false, 0] });
        expect((await stat(join(root, tempName))).mode & 0o077).toBe(0);
        expect((await stat(join(root, tempName, "logo", "previous.json"))).mode & 0o077).toBe(0);
        expect(await Bun.file(join(root, tempName, "logo", "previous.json")).json()).toEqual({});
        expect(await Bun.file(join(root, tempName, "flags", "previous.json")).json()).toEqual({ logo: { color: colors } });
        expect((await Bun.file(configPath).json()).font.face).toBe("star");
        expect(await readlink(link)).toBe(path);
        await expectNoWorkingCopies();
    });

    test.each([
        ["presets.${missing}", "Missing reference 'missing'"],
        ["presets.${font.face}", "presets.unknown"],
        ["presets.${font.face", "Malformed placeholder"],
        ["presets.${font}", "nonblank string"],
        ["presets.${selected}", "Cannot convert the value for Ghostty"],
    ])("rejects %s on a later petal before changing files or backups", async (from, message) => {
        const first = join(cwd, "first.json");
        const second = join(cwd, "second.conf");
        const backup = join(root, tempName, "first", "previous.json");
        const source = JSON.stringify({
            font: { face: "original" },
            presets: { star: { color: "blue" } },
            selected: "star",
            petals: [
                { name: "first", path: first, mappings: [{ from: "font.face", to: "family" }] },
                { name: "second", path: second, format: "ghostty", mappings: [{ from, to: "theme" }] },
            ],
        });
        await Bun.write(configPath, source);
        await Bun.write(first, "{}");
        await Bun.write(second, "theme = original\n");
        await mkdir(dirname(backup), { recursive: true, mode: 0o700 });
        await Bun.write(backup, "previous");
        const result = await runCli(["apply", "-f", "unknown"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain(message);
        expect(await Bun.file(first).text()).toBe("{}");
        expect(await Bun.file(second).text()).toBe("theme = original\n");
        expect(await Bun.file(backup).text()).toBe("previous");
        expect(await Bun.file(configPath).text()).toBe(source);
        await expectNoWorkingCopies();
    });

    test.each([
        ["starship.toml", undefined, 'theme = "old"\n'],
        ["settings.local.TOML", undefined, 'theme = "old"\n'],
        ["settings.jsonc", undefined, '// Keep\n{"theme":"old"}\n'],
        ["terminal.ghostty", undefined, "theme = old\n"],
        ["config", undefined, '{"theme":"old"}\n'],
        ["config", "ghostty", "theme = old\n"],
        ["settings.toml", "json", '{"theme":"old"}\n'],
    ])("selects the editor for %s (case %#)", async (filename, format, original) => {
        const path = join(cwd, filename);
        await Bun.write(path, original);
        await Bun.write(configPath, JSON.stringify({
            theme: "new",
            petals: [{ name: "app", path, format, mappings: [{ from: "theme", to: "theme" }] }],
        }));

        const result = await runCli(["apply"]);
        expect(result.exitCode).toBe(0);
        expect(await Bun.file(path).text()).toBe(original.replace("old", "new"));
    });

    test.each([
        ["app.conf", undefined, "Unknown extension '.conf'"],
        ["app.json", "constructor", "Unknown format 'constructor'"],
    ])("reports an unsupported editor for %s", async (filename, format, message) => {
        const path = join(cwd, filename);
        await Bun.write(path, "{}");
        await Bun.write(configPath, JSON.stringify({
            theme: "new",
            petals: [{ name: "app", path, format, mappings: [{ from: "theme", to: "theme" }] }],
        }));

        const result = await runCli(["apply"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain(message);
        expect(await Bun.file(path).text()).toBe("{}");
    });

    test("applies configured values through petal mappings", async () => {
        const settings = join(cwd, "settings.json");
        await Bun.write(settings, `{
  // This comment should survive targeted updates.
  "ui_font_family": "Old UI font",
  "buffer_font_family": "Old buffer font",
  "theme": "Old theme",
  "untouched": true,
}`);
        await Bun.write(configPath, JSON.stringify({
            values: {
                font: "SF Mono",
                theme: "Catppuccin Mocha",
            },
            petals: [{
                name: "test-editor",
                path: settings,
                format: "json",
                mappings: [
                    { from: "values.font", to: "ui_font_family" },
                    { from: "values.font", to: "buffer_font_family" },
                    { from: "values.theme", to: "theme" },
                ],
            }],
        }));

        const result = await runCli(["apply"]);

        expect(result.exitCode).toBe(0);
        expect(result.stderr).toBe("");

        const settingsText = await Bun.file(settings).text();
        expect(JSONC.parse(settingsText)).toEqual({
            ui_font_family: "SF Mono",
            buffer_font_family: "SF Mono",
            theme: "Catppuccin Mocha",
            untouched: true,
        });
        expect(settingsText).toContain("// This comment should survive targeted updates.");
    });


    test("applies and saves the configured font face", async () => {
        const settings = join(cwd, "settings.json");
        const configText = JSON.stringify({
            font: { face: "Configured font", size: 13 },
            petals: [{
                name: "test-editor",
                path: settings,
                mappings: [{ from: "font.face", to: "ui_font_family" }],
            }],
        });
        await Bun.write(settings, '{"ui_font_family":"Old font"}');
        await Bun.write(configPath, configText);

        const result = await runCli(["apply", "-f", "JetBrains Mono"]);

        expect(result.exitCode).toBe(0);
        expect(result.stderr).toBe("");
        expect(await Bun.file(settings).json()).toEqual({
            ui_font_family: "JetBrains Mono",
        });
        expect(await Bun.file(configPath).json()).toEqual({
            ...JSON.parse(configText),
            font: { face: "JetBrains Mono", size: 13 },
        });
    });

    test.each([
        { value: null, target: "theme" },
        { value: { colors: ["blue", null] }, target: "theme.colors[1]" },
    ])("rejects null at $target without rewriting the TOML file", async ({ value, target }) => {
        const path = join(cwd, "settings.toml");
        const original = 'theme = "old" # keep this\n';
        const backup = join(root, tempName, "test-toml", "previous.toml");
        await mkdir(dirname(backup), { recursive: true, mode: 0o700 });
        await Bun.write(backup, 'theme = "previous"\n');
        await Bun.write(path, original);
        await Bun.write(configPath, JSON.stringify({
            value,
            petals: [{
                name: "test-toml",
                path,
                format: "toml",
                mappings: [{ from: "value", to: "theme" }],
            }],
        }));

        const result = await runCli(["apply"]);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain(`TOML cannot represent null at '${target}'`);
        expect(await Bun.file(path).text()).toBe(original);
        expect(await Bun.file(backup).text()).toBe('theme = "previous"\n');
    });

    test("allows null in JSON mappings", async () => {
        const path = join(cwd, "settings.json");
        await Bun.write(path, '{"theme":"old"}');
        await Bun.write(configPath, JSON.stringify({
            theme: null,
            petals: [{
                name: "test-json",
                path,
                mappings: [{ from: "theme", to: "theme" }],
            }],
        }));

        expect((await runCli(["apply"])).exitCode).toBe(0);
        expect(await Bun.file(path).json()).toEqual({ theme: null });
    });

    test("repeated palette updates preserve Starship's multiline TOML strings", async () => {
        const path = join(cwd, "starship.toml");
        const original = String.raw`format = """
$os\
$directory\
$character"""

right_format = """
\n\
$time"""

palette = 'old' # active palette
`;
        await Bun.write(path, original);
        await Bun.write(configPath, JSON.stringify({
            themes: ["old", "new"],
            petals: [{
                name: `starship-${crypto.randomUUID()}`,
                path,
                format: "toml",
                mappings: [{ from: "themes[1]", to: "palette" }],
            }],
        }));

        for (let run = 0; run < 2; run++) {
            expect((await runCli(["apply"])).exitCode).toBe(0);
            expect(await Bun.file(path).text()).toBe(original.replace("'old'", "'new'"));
        }
    });

    test("applies a Ghostty petal without reformatting it", async () => {
        const settings = join(cwd, "ghostty-config");
        const original = "# Keep this comment\r\nfont-size  =  12\r\ntheme = Koda";
        const petalName = `ghostty-${crypto.randomUUID()}`;
        const petals = [{
            name: petalName,
            path: settings,
            format: "ghostty",
            mappings: [{ from: "size", to: "font-size" }, { from: "face", to: "font-family" }],
        }];
        await Bun.write(settings, original);
        await Bun.write(configPath, JSON.stringify({ size: 13, face: "JetBrains Mono", petals }));

        expect((await runCli(["apply"])).exitCode).toBe(0);
        const updated = `${original.replace("  12", "  13")}\r\nfont-family = JetBrains Mono`;
        expect(await Bun.file(settings).text()).toBe(updated);

        await Bun.write(configPath, JSON.stringify({ size: { points: 16 }, face: "JetBrains Mono", petals }));
        const rejected = await runCli(["apply"]);
        expect(rejected.exitCode).toBe(1);
        expect(rejected.stderr).toContain("Cannot convert the value for Ghostty setting 'font-size' to text.");
        expect(await Bun.file(settings).text()).toBe(updated);
    });

    test("does not modify petals when the config is invalid", async () => {
        const settings = join(cwd, "settings.json");
        const originalSettings = '{"ui_font_family":"Original"}';
        await Bun.write(settings, originalSettings);
        await Bun.write(configPath, JSON.stringify({
            petals: [{
                name: "test-editor",
                path: settings,
                mappings: [{ from: "missing", to: "ui_font_family" }],
            }],
        }));

        const result = await runCli(["apply"]);

        expect(result.exitCode).not.toBe(0);
        expect(result.stderr).toContain("config path 'missing' does not exist");
        expect(await Bun.file(settings).text()).toBe(originalSettings);
    });

    test("shows the same plain menu for bare bloom and help when piped", async () => {
        const result = await runCli([]);

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain("bloom <command> [options]");
        for (const command of ["edit", "peek", "apply"]) {
            expect(result.stdout).toContain(`bloom ${command}`);
        }
        expect(result.stdout).toContain("bloom peek -q font.face");
        expect(result.stdout).not.toContain("\x1b[");
        expect(result.stdout).not.toContain("█");
        expect(await runCli(["--help"])).toEqual(result);
        expect(await runCli(["-h"])).toEqual(result);
        expect(await Bun.file(configPath).exists()).toBe(false);
        expect(result.stderr).toBe("");
    });

    test("keeps command help separate from the main menu", async () => {
        const result = await runCli(["peek", "--help"]);
        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain("--petals");
        expect(result.stdout).toContain("--query");
        expect(result.stdout).not.toContain("bloom edit");
        expect(await Bun.file(configPath).exists()).toBe(false);
    });

    test("rejects a misspelled option without launching the editor", async () => {
        const result = await runCli(["--peke"], { VISUAL: "echo" });

        expect(result.exitCode).not.toBe(0);
        expect(result.stderr).toContain("Unknown argument: peke");
        expect(result.stdout.trim()).toBe("");
    });

    test("explains how to configure a missing editor", async () => {
        const result = await runCli(["edit"]);

        expect(result.exitCode).not.toBe(0);
        expect(result.stderr).toContain("Set VISUAL or EDITOR");
    });

    test("reports an unsuccessful editor exit", async () => {
        const result = await runCli(["edit"], { VISUAL: "false" });

        expect(result.exitCode).not.toBe(0);
        expect(result.stderr).toContain("exited with code 1");
    });
});
