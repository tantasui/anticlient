import { Channel, invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AgentOption,
  AgyEvent,
  ImageAttachment,
  McpServerItem,
  ModelOption,
  PluginItem,
  QuotaGroup,
  SavedConversation,
  SessionConfig,
  TranscriptEntry,
  WorkspaceDiscoveryPayload,
} from "../types/agy";

export async function startAgySession(
  config: SessionConfig,
  initialPrompt: string | null,
  onEvent: (event: AgyEvent) => void
): Promise<void> {
  const channel = new Channel<AgyEvent>();
  channel.onmessage = onEvent;

  await invoke("start_agy_session", {
    config,
    initialPrompt,
    onEvent: channel,
  });
}

export async function sendAgyMessage(payload: Record<string, unknown>): Promise<void> {
  await invoke("send_agy_message", { payload });
}

export async function sendAgyUserTurn(content: string): Promise<void> {
  await sendAgyMessage({
    event: "user",
    message: {
      content,
    },
  });
}

export async function stopAgySession(): Promise<void> {
  await invoke("stop_agy_session");
}

export async function runAgySubcommand(args: string[]): Promise<string> {
  return invoke<string>("run_agy_subcommand", { args });
}

export async function listWorkspaceSessions(): Promise<WorkspaceDiscoveryPayload> {
  return invoke<WorkspaceDiscoveryPayload>("list_workspace_sessions");
}

export async function loadSessionTranscript(conversationId: string): Promise<TranscriptEntry[]> {
  return invoke<TranscriptEntry[]>("load_session_transcript", { conversationId });
}

export async function pasteClipboardImage(): Promise<ImageAttachment[]> {
  return invoke<ImageAttachment[]>("paste_clipboard_image");
}

export async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await invoke("write_clipboard_text", { text });
  } catch {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    }
  }
}

export function formatRelativeAge(rawTimestamp: string): string {
  if (!rawTimestamp) return "";
  const normalized = rawTimestamp.replace(" ", "T");
  const parsed = Date.parse(normalized);
  if (Number.isNaN(parsed)) {
    return rawTimestamp.split(" ")[0] ?? "";
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (diffSec < 60) return "now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  return `${months}mo`;
}

export function formatClockTime(rawTimestamp?: string): string {
  const date = rawTimestamp ? new Date(rawTimestamp.replace(" ", "T")) : new Date();
  const valid = Number.isNaN(date.getTime()) ? new Date() : date;
  return valid.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

export async function pickWorkspaceDirectory(title = "Select Workspace Directory"): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title,
  });

  if (typeof selected === "string" && selected.trim().length > 0) {
    return selected;
  }
  return null;
}

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "tiff", "tif"];

export async function pickImageAttachments(): Promise<ImageAttachment[]> {
  const selected = await open({
    directory: false,
    multiple: true,
    title: "Select Reference Images",
    filters: [
      {
        name: "Images",
        extensions: IMAGE_EXTENSIONS,
      },
    ],
  });

  if (!selected) {
    return [];
  }

  const paths = Array.isArray(selected) ? selected : [selected];
  return stageImagePaths(paths);
}

export async function stageImagePaths(paths: string[]): Promise<ImageAttachment[]> {
  const attachments: ImageAttachment[] = [];

  for (const p of paths) {
    if (typeof p === "string" && p.trim().length > 0) {
      const staged = await invoke<ImageAttachment>("prepare_image_attachment", { path: p });
      attachments.push(staged);
    }
  }

  return attachments;
}

export async function saveBrowserFileAsAttachment(file: File): Promise<ImageAttachment> {
  const dataUrl = await readFileAsDataUrl(file);
  return invoke<ImageAttachment>("save_pasted_image", {
    fileName: file.name || "pasted-image.png",
    mimeType: file.type || "image/png",
    dataBase64: dataUrl,
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Failed to read image data"));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("File read failed"));
    reader.readAsDataURL(file);
  });
}

/**
 * Parses `agy models` tabular output:
 * `gemini-4-carbon-medium\tGemini 4 Carbon (Medium)`
 */
export function parseModelsOutput(output: string): ModelOption[] {
  const items: ModelOption[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.toLowerCase().startsWith("fetching ")) {
      continue;
    }
    const tabParts = line.split("\t").map((p) => p.trim()).filter(Boolean);
    if (tabParts.length >= 2) {
      items.push({ slug: tabParts[0], label: `${tabParts[1]} (${tabParts[0]})` });
      continue;
    }
    const spaceMatch = line.match(/^(\S+)\s{2,}(.+)$/);
    if (spaceMatch) {
      items.push({ slug: spaceMatch[1], label: `${spaceMatch[2].trim()} (${spaceMatch[1]})` });
    } else if (!line.includes(" ")) {
      items.push({ slug: line, label: line });
    }
  }
  return items;
}

/**
 * Parses `agy agents` output into selectable agent options.
 */
export function parseAgentsOutput(output: string): AgentOption[] {
  const items: AgentOption[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (
      !line ||
      line.toLowerCase().startsWith("fetching ") ||
      line.toLowerCase().startsWith("no agents") ||
      line.toUpperCase().startsWith("NAME ")
    ) {
      continue;
    }
    const cols = line.split(/\t|\s{2,}/).map((c) => c.trim()).filter(Boolean);
    if (cols.length >= 2) {
      items.push({ slug: cols[0], label: `${cols[0]} — ${cols[1]}` });
    } else if (cols.length === 1) {
      items.push({ slug: cols[0], label: cols[0] });
    }
  }
  return items;
}

/**
 * Parses `agy conversations list` output:
 * ID                                    SIZE    MODIFIED          STATUS  TITLE
 * 6c3c4833-2bcc-4165-9b15-2b9659512a8f  2.4 MB  2026-12-07 20:36  active  Resuming From Context File
 */
export function parseConversationsOutput(output: string): {
  summary: string;
  conversations: SavedConversation[];
} {
  let summary = "";
  const conversations: SavedConversation[] = [];

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("Saved conversations:")) {
      summary = line;
      continue;
    }
    if (line.startsWith("ID ")) {
      continue;
    }
    const match = line.match(
      /^([0-9a-fA-F-]{8,})\s{2,}(\S+(?:\s+[KMGT]?B)?)\s{2,}(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s{2,}(\S+)\s{2,}(.+)$/
    );
    if (match) {
      conversations.push({
        id: match[1],
        size: match[2],
        modified: match[3],
        status: match[4],
        title: match[5].trim(),
      });
    } else {
      const cols = line.split(/\s{2,}/);
      if (cols.length >= 5) {
        conversations.push({
          id: cols[0],
          size: cols[1],
          modified: cols[2],
          status: cols[3],
          title: cols.slice(4).join(" "),
        });
      }
    }
  }

  return { summary, conversations };
}

/**
 * Parses `agy mcp list` output:
 * NAME    TYPE  STATUS   COMMAND/URL
 * linear  http  enabled  https://mcp.linear.app/mcp
 */
export function parseMcpListOutput(output: string): McpServerItem[] {
  const servers: McpServerItem[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (
      !line ||
      line.toLowerCase().includes("no mcp") ||
      line.toUpperCase().startsWith("NAME ")
    ) {
      continue;
    }
    const cols = line.split(/\s{2,}|\t/).map((c) => c.trim()).filter(Boolean);
    if (cols.length >= 4) {
      servers.push({
        name: cols[0],
        transport: cols[1],
        status: cols[2],
        target: cols.slice(3).join(" "),
      });
    } else if (cols.length === 3) {
      servers.push({
        name: cols[0],
        transport: cols[1],
        status: cols[2],
        target: "",
      });
    }
  }
  return servers;
}

/**
 * Parses `agy plugin list --json` (or plain text fallback).
 */
export function parsePluginListOutput(output: string): PluginItem[] {
  const trimmed = output.trim();
  if (!trimmed || trimmed.toLowerCase().includes("no plugins installed")) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed.map((entry, idx) => {
        if (typeof entry === "object" && entry !== null) {
          const rec = entry as Record<string, unknown>;
          const enabledVal = rec.enabled;
          const statusStr =
            typeof rec.status === "string"
              ? rec.status
              : typeof enabledVal === "boolean"
                ? enabledVal
                  ? "enabled"
                  : "disabled"
                : "installed";
          return {
            name: typeof rec.name === "string" ? rec.name : `plugin-${idx + 1}`,
            status: statusStr,
            version: typeof rec.version === "string" ? rec.version : undefined,
            description: typeof rec.description === "string" ? rec.description : undefined,
            raw: rec,
          };
        }
        return { name: String(entry), status: "installed" };
      });
    }
  } catch {
    // Fallback to plain line parsing
  }

  return trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.toUpperCase().startsWith("NAME "))
    .map((line) => {
      const cols = line.split(/\s{2,}|\t/);
      return {
        name: cols[0] ?? line,
        status: cols[1] ?? "installed",
        description: cols.slice(2).join(" ") || undefined,
      };
    });
}

/**
 * Parses `agy usage --json` (or plain tabular quota output fallback).
 */
export function parseUsageOutput(output: string): {
  description: string;
  groups: QuotaGroup[];
  rawText: string;
} {
  const trimmed = output.trim();
  try {
    const jsonLine = trimmed
      .split(/\r?\n/)
      .find((line) => line.trim().startsWith("{"));
    if (jsonLine) {
      const parsed = JSON.parse(jsonLine) as Record<string, unknown>;
      const cmd = parsed.command as Record<string, unknown> | undefined;
      const data = cmd?.data as Record<string, unknown> | undefined;
      const rawGroups = Array.isArray(data?.groups) ? data.groups : [];

      const groups: QuotaGroup[] = rawGroups
        .filter((g): g is Record<string, unknown> => typeof g === "object" && g !== null)
        .map((g) => {
          const rawBuckets = Array.isArray(g.buckets) ? g.buckets : [];
          return {
            name: typeof g.name === "string" ? g.name : "Models",
            description: typeof g.description === "string" ? g.description : undefined,
            buckets: rawBuckets
              .filter((b): b is Record<string, unknown> => typeof b === "object" && b !== null)
              .map((b, idx) => ({
                id: typeof b.id === "string" ? b.id : `bucket-${idx}`,
                name: typeof b.name === "string" ? b.name : "Quota",
                description: typeof b.description === "string" ? b.description : undefined,
                window: typeof b.window === "string" ? b.window : "",
                remainingFraction:
                  typeof b.remaining_fraction === "number" ? b.remaining_fraction : 0,
                resetTime: typeof b.reset_time === "string" ? b.reset_time : "",
              })),
          };
        });

      return {
        description: typeof data?.description === "string" ? data.description : "",
        groups,
        rawText: typeof parsed.response === "string" ? parsed.response : trimmed,
      };
    }
  } catch {
    // Fallback to raw text display
  }

  return {
    description: "",
    groups: [],
    rawText: trimmed,
  };
}

export interface SkillEntry {
  name: string;
  description: string;
  source: "workspace" | "global" | "builtin";
}

export async function listSlashSkills(workspace: string | null): Promise<SkillEntry[]> {
  try {
    return await invoke<SkillEntry[]>("list_slash_skills", { workspace });
  } catch {
    return [];
  }
}

export type AuthEvent =
  | { type: "url"; url: string }
  | { type: "signed_in" }
  | { type: "failed"; message: string };

export async function startSignIn(onEvent: (event: AuthEvent) => void): Promise<void> {
  const channel = new Channel<AuthEvent>();
  channel.onmessage = onEvent;
  await invoke("agy_sign_in_start", { onEvent: channel });
}

export async function submitSignInCode(code: string): Promise<void> {
  await invoke("agy_sign_in_submit_code", { code });
}

export async function cancelSignIn(): Promise<void> {
  await invoke("agy_sign_in_cancel");
}

export async function openSignInPage(url: string): Promise<void> {
  await invoke("open_sign_in_page", { url });
}

/** True when an `agy` error message means the CLI is not signed in. */
export function isSignedOutError(message: string): boolean {
  return /please sign in|authentication required|authentication failed/i.test(message);
}
