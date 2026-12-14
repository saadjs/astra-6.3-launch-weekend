import { defineConfig } from "cf/config"
import { siteHost } from "./src/lib/site.ts"

export default defineConfig({
  worker: {
    name: "astra-weekend",
    domains: [siteHost],
    workersDev: false,
    entrypoint: "@tanstack/react-start/server-entry",
    compatibilityDate: "2026-12-08",
    compatibilityFlags: ["nodejs_compat"],
    observability: { enabled: false },
  },
})
