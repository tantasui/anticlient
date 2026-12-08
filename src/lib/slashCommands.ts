import type { SkillEntry } from "./tauri";

/**
 * `app` commands are handled by Anticlient itself (they map to TUI panels that
 * have a GUI equivalent here). `agent` commands and skills are sent to `agy`
 * as typed, which expands them in print mode unless slash commands are disabled.
 */
export type SlashKind = "app" | "agent" | "skill";

export interface SlashCommand {
  name: string;
  aliases?: string[];
  args?: string;
  description: string;
  kind: SlashKind;
}

export const APP_COMMANDS: SlashCommand[] = [
  { name: "new", aliases: ["clear"], description: "Start a new chat in this folder", kind: "app" },
  { name: "model", args: "<model>", description: "Switch the model for the next session", kind: "app" },
  { name: "effort", args: "<level>", description: "Set reasoning effort (low to max)", kind: "app" },
  { name: "add-dir", args: "[path]", description: "Add a directory to the workspace", kind: "app" },
  { name: "resume", aliases: ["switch", "conversation"], description: "Pick a previous conversation", kind: "app" },
  { name: "mcp", description: "Manage MCP servers", kind: "app" },
  { name: "plugin", aliases: ["plugins"], description: "Manage plugins", kind: "app" },
  { name: "usage", aliases: ["quota"], description: "Show model quota usage", kind: "app" },
  { name: "login", description: "Sign in to Antigravity", kind: "app" },
  { name: "copy", description: "Copy the last agent response", kind: "app" },
  { name: "help", description: "List available slash commands", kind: "app" },
];

export const AGENT_COMMANDS: SlashCommand[] = [
  { name: "plan", args: "[task]", description: "Explore the code and draft an implementation plan", kind: "agent" },
  { name: "goal", args: "<objective>", description: "Work autonomously until the goal is verified", kind: "agent" },
  { name: "grill-me", args: "[task]", description: "Get interviewed one question at a time first", kind: "agent" },
  { name: "browser", args: "<task>", description: "Delegate browsing and UI checks to a browser subagent", kind: "agent" },
  { name: "boost", args: "<task>", description: "Multi-agent deep reasoning", kind: "agent" },
  { name: "swarm", args: "<task>", description: "Run named workers with a verifier", kind: "agent" },
  { name: "teamwork", args: "<task>", description: "Long-horizon multi-agent teams (paid plans)", kind: "agent" },
  { name: "compact", args: "[message]", description: "Summarize the conversation into a checkpoint", kind: "agent" },
  { name: "learn", args: "[instruction]", description: "Turn corrections into rules or skills", kind: "agent" },
  { name: "schedule", args: "<when> <task>", description: "Wake the agent on a timer or cron", kind: "agent" },
  { name: "btw", args: "<query>", description: "Ask a side question", kind: "agent" },
  { name: "agy-customizations", args: "[request]", description: "Create or fix rules, skills, hooks, MCP", kind: "agent" },
  { name: "antigravity-guide", args: "[question]", description: "Ask how to use or configure agy", kind: "agent" },
];

export function buildCatalog(skills: SkillEntry[]): SlashCommand[] {
  const taken = new Set<string>();
  for (const c of [...APP_COMMANDS, ...AGENT_COMMANDS]) {
    taken.add(c.name);
    c.aliases?.forEach((a) => taken.add(a));
  }
  const skillCmds: SlashCommand[] = skills
    .filter((s) => !taken.has(s.name))
    .map((s) => ({
      name: s.name,
      description: s.description || `${s.source} skill`,
      kind: "skill" as const,
    }));
  return [...APP_COMMANDS, ...AGENT_COMMANDS, ...skillCmds];
}

/** Ranks commands for a typed prefix: name prefix, then alias prefix, then substring. */
export function filterCatalog(catalog: SlashCommand[], query: string): SlashCommand[] {
  const q = query.toLowerCase();
  if (!q) return catalog;
  const score = (c: SlashCommand): number => {
    if (c.name.startsWith(q)) return 0;
    if (c.aliases?.some((a) => a.startsWith(q))) return 1;
    if (c.name.includes(q)) return 2;
    if (c.description.toLowerCase().includes(q)) return 3;
    return -1;
  };
  return catalog
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s)
    .map((x) => x.c);
}

/** Resolves a typed command name (or alias) to an app-handled command. */
export function findAppCommand(name: string): SlashCommand | undefined {
  const n = name.toLowerCase();
  return APP_COMMANDS.find((c) => c.name === n || c.aliases?.includes(n));
}

export function parseSlashInput(text: string): { name: string; args: string } | null {
  const m = text.match(/^\/([A-Za-z0-9:_-]+)(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  return { name: m[1], args: (m[2] ?? "").trim() };
}
