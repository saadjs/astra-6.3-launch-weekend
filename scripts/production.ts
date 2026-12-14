import { readdir, readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join, relative, sep } from "node:path"
import { siteHost } from "../src/lib/site"

const publicFiles = new Set([
  "dawn.webp",
  "flightlog.svg",
  "manifest.json",
  "robots.txt",
])
const worker = "v1/workers/default/"
const publicRoot = worker + "assets/"
const generated = /^assets\/[\w.-]+-[\w-]{8,}\.(?:js|css|woff2)$/
const credentials =
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[\w-]{40,}|sk-[\w-]{32,}|AKIA[A-Z0-9]{16}|xox[baprs]-[\w-]{12,})\b/

const blocked = [process.cwd(), homedir()]
  .filter((path) => path.length > 1)
  .flatMap((path) => [
    path,
    path.replaceAll("\\", "/"),
    JSON.stringify(path).slice(1, -1),
  ])
blocked.push(
  "CODEX_HOME",
  "PI_CODING_AGENT_DIR",
  "nestedCalls",
  "toolCallId",
  "archived_sessions",
  "last_token_usage",
  "session_meta",
  "turn_context",
  "root_turn_id"
)

function checkContents(content: Buffer) {
  if (
    blocked.some((value) => content.includes(value)) ||
    credentials.test(content.toString("latin1"))
  )
    throw Error("Potential private data in production output.")
}

function checkWorker(content: Buffer) {
  let config
  try {
    config = JSON.parse(content.toString("utf8"))
  } catch {
    throw Error("Invalid production Worker configuration.")
  }
  if (
    !Array.isArray(config?.domains) ||
    config.domains.length !== 1 ||
    config.domains[0] !== siteHost ||
    config.workersDev !== false ||
    config.observability?.enabled !== false ||
    (config.routes !== undefined &&
      (!Array.isArray(config.routes) || config.routes.length))
  )
    throw Error(
      "Unexpected production Worker domains, routes or logging settings."
    )
}

export async function verifyBuild(directory: string, publicDirectory: string) {
  const sources = await readdir(publicDirectory, { withFileTypes: true })
  if (
    sources.length !== publicFiles.size ||
    sources.some((file) => !file.isFile() || !publicFiles.has(file.name))
  )
    throw Error("Unexpected files in the public directory.")

  const files = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  })
  const required = new Set([
    "v1/config.json",
    worker + "worker.config.json",
    worker + "bundle/index.js",
    ...Array.from(publicFiles, (name) => publicRoot + name),
  ])
  let clientScript = false
  for (const file of files) {
    if (file.isDirectory()) continue
    if (!file.isFile()) throw Error("Unexpected build artifact.")
    const path = join(file.parentPath, file.name)
    const name = relative(directory, path).split(sep).join("/")
    const asset = name.startsWith(publicRoot)
      ? name.slice(publicRoot.length)
      : ""
    const chunk = name.startsWith(worker + "bundle/")
      ? name.slice((worker + "bundle/").length)
      : ""
    if (
      !required.delete(name) &&
      !generated.test(asset) &&
      !(generated.test(chunk) && chunk.endsWith(".js"))
    )
      throw Error("Unexpected build artifact.")
    const content = await readFile(path)
    checkContents(content)
    if (name === worker + "worker.config.json") checkWorker(content)
    if (
      publicFiles.has(asset) &&
      !(await readFile(join(publicDirectory, asset))).equals(content)
    )
      throw Error("Public asset differs from its reviewed source.")
    if (asset.endsWith(".js")) clientScript = true
  }
  if (required.size || !clientScript)
    throw Error("Incomplete production Worker or missing public assets.")
}
