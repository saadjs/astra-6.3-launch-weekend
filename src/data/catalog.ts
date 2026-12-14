export const dates = {
  weekend: "Dec 11 – 14, 2026",
  friday: "Fri, Dec 11",
  saturday: "Sat, Dec 12",
  sunday: "Sun, Dec 13",
  monday: "Mon, Dec 14",
} as const

export type Period = keyof typeof dates
export const days = ["friday", "saturday", "sunday", "monday"] as const
export const sections = {
  overview: "Overview",
  commands: "Commands",
  tools: "Tools",
  usage: "Usage",
} as const
export type Section = keyof typeof sections
export type Directory = Exclude<Section, "overview" | "usage">

export const commandsByGroup = {
  Files:
    "cat ls sed head tail find fd tree pwd cd mkdir cp mv rm touch ln chmod basename dirname realpath readlink stat du wc file diff sort uniq cut awk tr tee xargs printf echo paste column less more nl split comm cmp dd strings",
  Search: "rg grep ag fzf which whereis type command",
  "Version control": "git gh svn hg",
  "Build & test":
    "npm npx pnpm pnpx yarn bun bunx tsc vite vitest eslint prettier biome playwright playwright-cli jest webpack make cmake ninja cargo go rustc swift swiftc xcodebuild xcrun pod gradle mvn pip pip3 uv pytest ruff composer bundle gem dotnet deno corepack cf wrangler docker",
  Runtime:
    "node nodejs python python3 ruby perl sh bash zsh tsx lua java php env time timeout sleep wait true false test export source date seq yes open kill ps lsof pgrep osascript",
  "Data & media":
    "jq yq sqlite3 plutil zip unzip tar gzip base64 shasum sha256sum openssl iconv ffmpeg ffprobe convert magick sips cwebp identify bc",
  Network: "curl wget dig ssh scp rsync ping nc",
  Other: "other",
}

export const commandGroups = Object.fromEntries(
  Object.entries(commandsByGroup).flatMap(([group, words]) =>
    words.split(" ").map((name) => [name, group])
  )
)

export const toolCatalog = {
  exec_command: [
    "Shell",
    "Runs a shell command. A single run can include several programs, pipes or chained steps.",
  ],
  read: ["Files", "Reads a file in Pi CLI."],
  edit: ["File edits", "Replaces text in a file in Pi CLI."],
  write: ["File edits", "Creates or overwrites a file in Pi CLI."],
  apply_patch: [
    "File edits",
    "Applies one patch, which may add, change or remove several files.",
  ],
  view_image: ["Images", "Opens an image for visual inspection."],
  image_gen: ["Images", "Generates or edits an image."],
  "web.search": ["Web & browser", "Runs a web search or opens a web result."],
  browse: ["Web & browser", "Interacts with a page in a browser."],
  computer_use: [
    "Web & browser",
    "Operates a browser or application through its interface.",
  ],
  docs: ["Web & browser", "Looks up developer documentation."],
  codex_app: ["Integrations", "Performs an action in the Codex app."],
  connectors: [
    "Integrations",
    "Uses a connected service. All service and action names in this group are withheld.",
  ],
  spawn_agent: ["Agents", "Starts a new agent to work on part of a task."],
  send_message: ["Agents", "Sends an update to another agent."],
  followup_task: ["Agents", "Gives an existing agent another task."],
  wait_agent: ["Agents", "Waits for an agent to report back."],
  list_agents: ["Agents", "Lists agents in the current task."],
  list_agent_models: ["Agents", "Checks available agent models."],
  interrupt_agent: ["Agents", "Stops an agent’s current action."],
  request_user_input_async: [
    "Interaction",
    "Asks for a decision while work continues.",
  ],
  send_message_to_user_async: [
    "Interaction",
    "Sends an update while work continues.",
  ],
  sleep: ["Interaction", "Pauses until a deadline or new input."],
  other: ["Interaction", "Other recorded tool activity."],
} as const

export const languages = [
  "TypeScript",
  "JavaScript",
  "Styles",
  "Markup",
  "Markdown",
  "Data",
  "Python",
  "Swift",
  "Rust",
  "Go",
  "Shell",
  "Other",
] as const

export function describe(directory: Directory, name: string) {
  if (directory === "commands")
    return { group: commandGroups[name] ?? "Other", description: "" }
  const catalog: Record<string, readonly [string, string]> = toolCatalog
  const [group, description] = catalog[name] ?? ["Other", ""]
  return {
    group:
      group === "Agents" || group === "Interaction" ? "Coordination" : group,
    description,
  }
}
