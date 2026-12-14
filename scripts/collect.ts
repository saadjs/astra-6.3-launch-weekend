import { rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { collect } from "./read"
import { serializeSnapshot } from "./schema"

const source = process.env.CODEX_HOME ?? join(homedir(), ".codex")
const pi = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent")
const output = new URL("../src/data/weekend.json", import.meta.url)
const { report, incomplete } = await collect(source, Date.now(), pi)
const temp = new URL("weekend.json.local", output)
await writeFile(temp, serializeSnapshot(report))
await rename(temp, output)
const { sessions, turns, tools, commands, tokens } = report.weekend
console.log("Aggregate snapshot validated.", {
  sessions,
  turns,
  tools: Object.values(tools).reduce((sum, r) => sum + r.count, 0),
  commands: Object.values(commands).reduce((sum, r) => sum + r.count, 0),
  tokens: tokens.input + tokens.output,
  incomplete,
})
