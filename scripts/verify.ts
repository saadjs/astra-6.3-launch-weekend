import { readFileSync } from "node:fs"
import { verifySnapshotText } from "./schema"

const file = new URL("../src/data/weekend.json", import.meta.url)
verifySnapshotText(readFileSync(file, "utf8"))
console.log("Snapshot verified. All labels are approved and totals reconcile.")
