import bash from "@ast-grep/lang-bash"
import { parse, registerDynamicLanguage } from "@ast-grep/napi"
import { commandGroups } from "../src/data/catalog"

registerDynamicLanguage({ bash })

const packageTasks =
  "add build check ci create dev dlx exec format init install lint list outdated preview publish remove run start test typecheck uninstall update view"
const subcommands: Record<string, string> = {
  git: "add branch checkout cherry-pick clone commit config diff fetch grep init log merge mv pull push rebase remote reset restore rev-parse rm show stash status switch tag worktree",
  gh: "api auth issue pr release repo run search workflow",
  pnpm: packageTasks,
  npm: packageTasks,
  yarn: packageTasks,
  bun: packageTasks,
  cargo: "build check clippy fmt run test",
  swift: "build package run test",
  go: "build fmt get mod run test",
  npx: "eslint playwright prettier shadcn tsc tsx vite vitest wrangler",
  docker: "build compose exec images ps run",
  cf: "build deploy dev",
}

export const publicSubcommands = Object.entries(subcommands).flatMap(
  ([name, actions]) => actions.split(" ").map((sub) => name + " " + sub)
)

function unquote(s: string) {
  return s.replace(
    /^(?:"([^"]*)"|'([^']*)')$/,
    (_, double, single) => double ?? single
  )
}

function basename(raw: string) {
  return unquote(raw).split("/").pop() ?? ""
}

function shellScript(argv: string[]) {
  if (!/^(ba|z|da|k)?sh$/.test(basename(argv[0] ?? ""))) return
  for (let i = 1; i < argv.length; i++) {
    const flag = argv[i] ?? ""
    if (["--norc", "--noprofile", "--login"].includes(flag)) continue
    if (!/^-[a-zA-Z]+$/.test(flag)) return
    if (flag.includes("c")) return argv[i + 1]
    if (/[oO]$/.test(flag)) i++
  }
}

function action(name: string, args: string[]) {
  if (!Object.hasOwn(subcommands, name)) return
  for (let i = 0; i < args.length; i++) {
    const word = args[i] ?? ""
    if (
      name === "git" &&
      ["-C", "-c", "--git-dir", "--work-tree"].includes(word)
    ) {
      i++
      continue
    }
    if (word.startsWith("-")) continue
    const label = name + " " + (name === "npx" ? word.split("@")[0] : word)
    if (publicSubcommands.includes(label)) return label
    break
  }
}

// Parse shell syntax without running it. Keep only approved program names and subcommands.
export function analyzeShell(argv: string[]) {
  const commands: { name: string; action?: string }[] = []
  const add = (programName: string, words: string[]) => {
    const base = basename(programName)
    const name = Object.hasOwn(commandGroups, base) ? base : "other"
    const args = words.map(unquote)
    commands.push({ name, action: action(name, args) })
  }
  const [executable] = argv
  const input = shellScript(argv)
  if (input !== undefined) {
    const root = parse("bash", input).root()
    for (const node of root.findAll({ rule: { kind: "command" } })) {
      const command = node.field("name")
      if (!command) continue
      add(
        command.text(),
        node.fieldChildren("argument").map((arg) => arg.text())
      )
    }
  } else if (executable) add(executable, argv.slice(1))
  return commands
}
