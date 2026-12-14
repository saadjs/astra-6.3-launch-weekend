import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, expect } from "vitest"
import { verifyBuild } from "../scripts/production"
import { siteHost } from "../src/lib/site"

test("only publishes reviewed static files, generated assets and the intended Worker", async () => {
  const root = await mkdtemp(join(tmpdir(), "report-build-"))
  const output = join(root, "output")
  const source = join(root, "public")
  const worker = join(output, "v1/workers/default")
  const assets = join(worker, "assets")
  const script = join(assets, "assets/index-abcdefgh.js")
  const config = join(worker, "worker.config.json")
  const expected = {
    domains: [siteHost],
    workersDev: false,
    observability: { enabled: false },
  }
  const check = () => verifyBuild(output, source)
  try {
    for (const dir of [
      source,
      join(assets, "assets"),
      join(worker, "bundle/assets"),
    ])
      await mkdir(dir, { recursive: true })
    for (const name of [
      "robots.txt",
      "dawn.webp",
      "flightlog.svg",
      "manifest.json",
    ])
      for (const dir of [source, assets])
        await writeFile(join(dir, name), "public")
    await writeFile(join(output, "v1/config.json"), "{}")
    await writeFile(join(worker, "bundle/index.js"), "")
    await writeFile(join(worker, "bundle/assets/start-abcdefgh.js"), "")
    await writeFile(config, JSON.stringify(expected))
    await expect(check()).rejects.toThrow("missing public assets")
    await writeFile(script, "export {}")
    await expect(check()).resolves.toBeUndefined()
    for (const name of [
      "notes.txt",
      "extra.csv",
      "extra.html",
      "notes.zip",
      "data.json",
      "info.js.map",
    ]) {
      const extra = join(assets, name)
      await writeFile(extra, "unreviewed")
      await expect(check()).rejects.toThrow("Unexpected build artifact")
      await rm(extra)
    }
    const unexpected = join(source, "extra.txt")
    await writeFile(unexpected, "")
    await expect(check()).rejects.toThrow("public directory")
    await rm(unexpected)
    for (const settings of [
      { domains: [siteHost, "extra.invalid"] },
      { workersDev: true },
      { observability: { enabled: true } },
      { routes: ["extra.invalid/*"] },
    ]) {
      await writeFile(config, JSON.stringify({ ...expected, ...settings }))
      await expect(check()).rejects.toThrow("Unexpected production Worker")
    }
    await writeFile(config, JSON.stringify(expected))
    for (const marker of [
      "session_meta",
      "PI_CODING_AGENT_DIR",
      "nestedCalls",
      "toolCallId",
      process.cwd(),
      "ghp_" + "x".repeat(36),
    ]) {
      await writeFile(script, marker)
      await expect(check()).rejects.toThrow("Potential private data")
    }
    await writeFile(script, "export {}")
    await writeFile(join(assets, "robots.txt"), "changed")
    await expect(check()).rejects.toThrow("differs")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
