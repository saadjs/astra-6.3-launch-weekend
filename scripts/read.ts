import { existsSync, createReadStream } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import { join } from "node:path"
import { cutoff } from "./window"
import { PiHistory, PiSession, type PiEntry } from "./pi"
import { Aggregator, type RecordLine } from "./aggregate"

async function* listFiles(dir: string): AsyncGenerator<string> {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const file = join(dir, entry.name)
    if (entry.isDirectory()) yield* listFiles(file)
    else if (entry.isFile() && entry.name.endsWith(".jsonl")) yield file
  }
}

// JSON strings may contain Unicode line separators. Only LF delimits JSONL records.
async function* records(file: string, size: number) {
  const partial: string[] = []
  for await (const chunk of createReadStream(file, {
    end: size - 1,
    encoding: "utf8",
  })) {
    const parts = chunk.split("\n")
    if (parts.length === 1) {
      partial.push(chunk)
      continue
    }
    parts[0] = partial.join("") + parts[0]
    partial.length = 0
    partial.push(parts.pop() ?? "")
    for (const line of parts) if (line.trim()) yield { line, tail: false }
  }
  const tail = partial.join("")
  if (tail.trim()) yield { line: tail, tail: true }
}

function parseRecord(line: string): RecordLine | null {
  const x: unknown = JSON.parse(line)
  if (
    !x ||
    typeof x !== "object" ||
    !("payload" in x) ||
    !x.payload ||
    typeof x.payload !== "object"
  )
    return null
  return x as RecordLine
}

export async function collect(
  source: string,
  generatedAt = Date.now(),
  piHome?: string
) {
  generatedAt = Math.min(generatedAt, cutoff)
  const aggregator = new Aggregator()
  const history = new PiHistory()
  const files: { file: string; size: number; active: boolean; pi: boolean }[] =
    []
  for (const [home, name, pi] of [
    [source, "sessions", false],
    [source, "archived_sessions", false],
    [piHome, "sessions", true],
  ] as const) {
    if (!home) continue
    const dir = join(home, name)
    if (!existsSync(dir)) continue
    for await (const file of listFiles(dir)) {
      const { size } = await stat(file)
      if (size) files.push({ file, size, pi, active: name === "sessions" })
    }
  }

  let incomplete = 0
  for (const indexing of [true, false]) {
    for (const { file, size, active, pi } of files) {
      history.reset()
      aggregator.reset()
      const session =
        pi && !indexing ? new PiSession(aggregator, history) : undefined
      const lines = records(file, size)
      for await (const { line, tail } of lines) {
        if (
          indexing &&
          !pi &&
          !line.includes('"session_meta"') &&
          !line.includes('"turn_context"')
        )
          continue
        let entry: RecordLine | PiEntry | null
        try {
          entry = pi ? JSON.parse(line) : parseRecord(line)
        } catch {
          // Only an active file's final, unterminated line can still be in progress.
          if (!active || !tail)
            throw Error(
              "Invalid transcript record. The previous snapshot has been preserved."
            )
          if (!indexing) incomplete++
          continue
        }
        // Active files can grow while the directory is being scanned. Use one cutoff across both passes.
        if (!entry) continue
        const time = Date.parse(entry.timestamp)
        if (!Number.isFinite(time) || time >= generatedAt) continue
        if (pi && indexing) history.index(entry as PiEntry)
        else if (session) session.consume(entry as PiEntry)
        else if (indexing) aggregator.index(entry as RecordLine)
        else aggregator.consume(entry as RecordLine)
      }
    }
  }

  return { report: aggregator.finish(generatedAt), incomplete }
}
