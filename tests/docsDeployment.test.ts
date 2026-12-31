import { expect, test } from "bun:test";

const workflow = Bun.YAML.parse(await Bun.file(".github/workflows/deploy-docs.yml").text()) as {
    on: unknown;
    jobs: { rebuild: { steps: { run: string }[] } };
};

test("only documentation changes pushed to main trigger the website", () => {
    expect(workflow.on).toEqual({ push: { branches: ["main"], paths: ["docs/**"] } });
});

const hook = "https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/test-only";
const build = { build_uuid: "11eaf86b-8a22-4b8b-8ac5-7206129f29e7", status: "running", already_exists: false };
const targetedBuild = { branch: "main", worker: "bloom-website", build_uuid: build.build_uuid };

function request(result: object, url = hook, success = true) {
    const mock = `
        curl() {
            echo called >&2
            [[ "$*" == *"--request POST $HOOK" ]] || return 1
            echo "$RESPONSE"
        }
    `;
    return Bun.spawnSync(["bash", "-c", mock + workflow.jobs.rebuild.steps[0]!.run], {
        env: { PATH: process.env.PATH, HOOK: url, RESPONSE: JSON.stringify({ success, result }) },
    });
}

test("accept Cloudflare build IDs with or without target metadata", () => {
    for (const result of [build, { ...build, already_exists: true }, targetedBuild]) {
        const run = request(result);
        expect(run.exitCode).toBe(0);
        expect(run.stdout.toString()).toContain(build.build_uuid);
        expect(run.stdout.toString() + run.stderr.toString()).not.toContain(hook);
    }
});

test("reject missing hooks before sending and fail on unexpected responses", () => {
    for (const url of ["", "https://example.com/"]) {
        const run = request(build, url);
        expect(run.exitCode).not.toBe(0);
        expect(run.stderr.toString()).not.toContain("called");
    }
    for (const result of [
        {}, { ...build, build_uuid: "" }, { ...build, build_uuid: 1 },
        { ...build, branch: "dev" }, { ...build, worker: "other" },
        { ...targetedBuild, branch: "dev" }, { ...targetedBuild, worker: "other" },
    ]) {
        const run = request(result);
        expect(run.exitCode).not.toBe(0);
        expect(run.stderr.toString()).toContain("::error::");
        expect(run.stdout.toString() + run.stderr.toString()).not.toContain(hook);
    }
    expect(request(build, hook, false).exitCode).not.toBe(0);
});
