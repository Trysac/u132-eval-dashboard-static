import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Builds the package and runs the compiled CLI as a separate process, the way `bin` installs it.
const root = fileURLToPath(new URL("..", import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  bin?: Record<string, string>;
};
const bin = join(root, pkg.bin?.["eval-dashboard-static"] ?? "missing-bin-field");
let dir = "";

beforeAll(() => {
  const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
  const built = spawnSync(process.execPath, [tsc, "-p", "tsconfig.build.json"], {
    cwd: root,
    encoding: "utf8",
  });
  expect(built.status, built.stdout).toBe(0);
  dir = mkdtempSync(join(tmpdir(), "bin-test-"));
}, 120_000);

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

interface Result {
  status: number | null;
  stdout: string;
  stderr: string;
}

function cli(args: string[], input = ""): Promise<Result> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin, ...args], { cwd: dir, timeout: 20_000 });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (status) => {
      resolve({ status, stdout, stderr });
    });
    child.stdin.end(input);
  });
}

function write(name: string, content: string): void {
  writeFileSync(join(dir, name), content);
}

describe("compiled CLI", () => {
  it("is installed by the bin field and starts with a shebang", () => {
    expect(existsSync(bin)).toBe(true);
    expect(readFileSync(bin, "utf8").startsWith("#!/usr/bin/env node\n")).toBe(true);
  });

  it("prints the HTML dashboard", async () => {
    write(
      "runs.json",
      '[{"run_id": "r1", "model": "m1", "created_at": "2026-01-01T00:00:00Z", "metrics": {"acc": 0.9}}]',
    );
    const r = await cli(["--baseline", "m1", "runs.json"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("<!doctype html>");
  });

  it("exits 2 on invalid JSON", async () => {
    write("bad.json", "{");
    const r = await cli(["--baseline", "m1", "bad.json"]);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toContain("invalid JSON");
  });
});
