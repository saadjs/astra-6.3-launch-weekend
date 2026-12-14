import { defineConfig } from "vite"
import { cloudflare } from "@cloudflare/vite-plugin"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { siteUrl } from "./src/lib/site.ts"

export default defineConfig({
  define: { "import.meta.env.VITE_SITE_URL": JSON.stringify(siteUrl) },
  resolve: { tsconfigPaths: true },
  plugins: [
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
    {
      name: "relative-route-manifest",
      apply: "build",
      enforce: "post",
      transform(code, id) {
        if (!id.includes("tanstack-start-manifest:")) return
        // TanStack resolves routes with absolute paths, which are unnecessary in the deployed manifest.
        const root = this.environment.config.root + "/"
        return code.replaceAll(JSON.stringify(root).slice(1, -1), "")
      },
    },
  ],
})
