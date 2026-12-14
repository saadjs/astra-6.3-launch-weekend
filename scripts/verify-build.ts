import { resolve } from "node:path"
import { siteHost } from "../src/lib/site"
import { verifyBuild } from "./production"

await verifyBuild(resolve(".cloudflare/output"), resolve("public"))
console.log("Verified the production domain", siteHost)
console.log("Checked public assets, Worker settings and bundle privacy.")
