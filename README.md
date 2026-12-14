# [Flightlog](https://astra.saad.sh)

An hourly report on GPT-6.3 Astra in Codex and Pi CLI for December 11–14, 2026, ending just before 7:45 AM Monday (New York time). Explore commands, tool calls, token usage, and [estimated API costs](src/data/pricing.ts).

## Run locally

The bundled snapshot works without transcripts or credentials. Use Node.js 22.23+, 24.22+, or 26.12+.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Run `npm test` for unit tests. For browser tests, run `npx playwright install chromium firefox webkit` once, then `npm run test:browser`.

## Refresh the snapshot

Run `npm run snapshot` to scan active and archived Codex chats in `~/.codex`, including chats without a project. The same command scans Pi CLI sessions in `~/.pi/agent/sessions`. Set `CODEX_HOME` and `PI_CODING_AGENT_DIR` to override the respective roots. Missing directories are skipped.

Pi turns are grouped by user message. Only assistant responses labeled `gpt-6.3-astra` and their matched tool results qualify. Nested calls count once. Pi shell runs appear under `exec_command` and have no recorded exit code. File change totals require a successful patch with a diff for Pi edits. Writes without a diff appear only in Tools.

**Review [weekend.json](src/data/weekend.json) before publishing.** The public snapshot contains aggregate metrics, approved labels (including subcommands), and a timestamp. Prompts, free-form arguments, paths, and identifiers stay local.

## Deploy to Cloudflare

If you fork the project, replace `astra.saad.sh` in [site.ts](src/lib/site.ts). Check the target account with `npx cf auth whoami`.

- `npm run cf:check` validates the build and simulates deployment.
- `npm run deploy` publishes the current snapshot without rescanning transcripts.
