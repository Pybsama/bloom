function paint(text: string, shade: number): string {
    const color = process.stdout.isTTY && Bun.enableANSIColors && !process.env.NO_COLOR && process.env.TERM !== "dumb";
    return color ? `\x1b[38;5;${shade}m${text}\x1b[0m` : text;
}

/** Keep the banner out of pipes and narrow terminals. */
export function menu(): string {
    const { isTTY, columns } = process.stdout;
    const usage = paint("Usage", 120) + "  bloom <command> [options]";
    if (!isTTY || columns < 60) return usage;

    const wordmark = [
        paint("██████╗ ██╗      ██████╗  ██████╗ ███╗   ███╗", 225),
        paint("██╔══██╗██║     ██╔═══██╗██╔═══██╗████╗ ████║", 218),
        paint("██████╔╝██║     ██║   ██║██║   ██║██╔████╔██║", 212),
        paint("██╔══██╗██║     ██║   ██║██║   ██║██║╚██╔╝██║", 211),
        paint("██████╔╝███████╗╚██████╔╝╚██████╔╝██║ ╚═╝ ██║", 205),
        paint("╚═════╝ ╚══════╝ ╚═════╝  ╚═════╝ ╚═╝     ╚═╝", 204),
    ];

    const blossom = [
        paint("    ▟█▄█▙", 225) + paint("   ✧", 223),
        paint(" ▄▄ ", 225) + paint("▜███▛", 218) + paint(" ▄▄", 225),
        paint("▟██", 218) + paint("█▙▝█▘▟█", 211) + paint("██▙", 218),
        paint("▝▀█", 218) + paint("█▀▘", 205) + paint("✦", 221) + paint("▝▀█", 205) + paint("█▀▘", 218),
        paint("  ▟█", 218) + paint("██▀██", 211) + paint("█▙", 218),
        paint("✧ ", 223) + paint("▝▀▀▘ ▝▀▀▘", 225),
    ];

    const banner = wordmark.map((line, i) => `${line}  ${blossom[i]}`).join("\n");
    return `${banner}\n${usage}`;
}

/** Keep scripts and redirected output quiet after a successful apply. */
export function reportApplied(count: number): void {
    if (!process.stdin.isTTY || !process.stdout.isTTY) return;
    console.log(count === 0
        ? "No petals configured. Run bloom edit to add one."
        : `Applied ${count} ${count === 1 ? "petal" : "petals"}.`);
}

/** Reports a CLI failure without exposing an internal stack trace. */
export function report(error: unknown): void {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${detail}`);
    process.exitCode = 1;
}

/** Runs a CLI action and converts rejected operations into user-facing errors. */
export async function run(action: () => Promise<unknown>): Promise<void> {
    try {
        await action();
    } catch (error) {
        report(error);
    }
}
