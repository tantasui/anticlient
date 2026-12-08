export type ExecutionMode = "accept-edits" | "auto" | "plan";
export type ReasoningEffort = "low" | "medium" | "high" | "xhigh" | "max";
export type SessionStatus = "IDLE" | "STREAMING" | "EXITED";

export interface SessionConfig {
  cwd?: string | null;
  model?: string | null;
  agent?: string | null;
  mode?: ExecutionMode | null;
  effort?: ReasoningEffort | null;
  addDirs: string[];
  project?: string | null;
  newProject: boolean;
  remoteAgent: boolean;
  continueSession: boolean;
  conversation?: string | null;
  sandbox: boolean;
  dangerouslySkipPermissions: boolean;
  disableSlashCommands: boolean;
}

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  cache_read_tokens: number;
  total_tokens: number;
  [key: string]: unknown;
}

export interface InitDetails {
  cwd: string;
  tools: string[];
  permission_mode: string;
  model?: string | null;
  agent?: string | null;
  json_schema?: unknown;
  [key: string]: unknown;
}

export interface InitEvent {
  conversation_id: string;
  init: InitDetails;
  [key: string]: unknown;
}

export interface ToolErrorInfo {
  type?: string | null;
  message?: string | null;
  [key: string]: unknown;
}

export interface ToolInfo {
  name: string;
  parameters?: unknown;
  output?: unknown;
  error?: ToolErrorInfo | null;
  [key: string]: unknown;
}

export interface SubagentRecord {
  type_name?: string | null;
  role?: string | null;
  conversation_id?: string | null;
  log_uri?: string | null;
  workspace_uris?: string[] | null;
  [key: string]: unknown;
}

export interface SubagentInfo {
  subagents: SubagentRecord[];
  [key: string]: unknown;
}

export interface StepUpdateDetails {
  conversation_id: string;
  step_index: number;
  state: string;
  step_type: string;
  tool_name?: string | null;
  text_delta?: string | null;
  duration_seconds?: number | null;
  usage?: TokenUsage | null;
  tool_info?: ToolInfo | null;
  subagent_info?: SubagentInfo | null;
  [key: string]: unknown;
}

export interface StepUpdateEvent {
  step_update: StepUpdateDetails;
  [key: string]: unknown;
}

export interface ResultDetails {
  conversation_id: string;
  status: string;
  response: string;
  error?: string | null;
  finished_reason?: string | null;
  duration_seconds?: number | null;
  num_turns?: number | null;
  structured_output?: unknown;
  json_schema?: unknown;
  usage?: TokenUsage | null;
  [key: string]: unknown;
}

export interface ResultEvent {
  result: ResultDetails;
  [key: string]: unknown;
}

export interface PermissionPromptEvent {
  request_id?: string | null;
  tool_name?: string | null;
  description?: string | null;
  parameters?: unknown;
  [key: string]: unknown;
}

export type AgyEvent =
  | { kind: "init"; payload: InitEvent }
  | { kind: "step_update"; payload: StepUpdateEvent }
  | { kind: "result"; payload: ResultEvent }
  | { kind: "permission_request"; payload: PermissionPromptEvent }
  | { kind: "log"; payload: string }
  | { kind: "stderr"; payload: string }
  | { kind: "exited"; payload: { code: number | null } }
  | { kind: "raw"; payload: unknown };

export interface ImageAttachment {
  path: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
}

export interface WorkspaceFolderSummary {
  path: string;
  name: string;
  sessionCount: number;
  lastModified: string;
}

export interface FolderSessionItem {
  id: string;
  title: string;
  preview: string;
  workspacePaths: string[];
  lastModified: string;
  status: string;
  stepCount: number;
}

export interface WorkspaceDiscoveryPayload {
  folders: WorkspaceFolderSummary[];
  sessions: FolderSessionItem[];
}

export type TranscriptEntry =
  | {
      kind: "user";
      step_index: number;
      timestamp: string;
      content: string;
    }
  | {
      kind: "thinking";
      step_index: number;
      timestamp: string;
    }
  | {
      kind: "tool";
      step_index: number;
      timestamp: string;
      tool: {
        name: string;
        target: string;
        preview?: string | null;
        args: unknown;
        output?: string | null;
      };
    }
  | {
      kind: "agent";
      step_index: number;
      timestamp: string;
      content: string;
      input_tokens: number;
      output_tokens: number;
    };

export type FeedItem =
  | {
      id: string;
      type: "user";
      timestamp: string;
      content: string;
      attachments?: ImageAttachment[];
    }
  | {
      id: string;
      type: "thinking";
      timestamp: string;
    }
  | {
      id: string;
      type: "init";
      timestamp: string;
      data: InitEvent;
    }
  | {
      id: string;
      type: "agent_text";
      timestamp: string;
      stepIndex: number;
      state: string;
      text: string;
      durationSeconds?: number | null;
      usage?: TokenUsage | null;
    }
  | {
      id: string;
      type: "tool";
      timestamp: string;
      stepIndex: number;
      state: string;
      toolName: string;
      target?: string;
      previewLine?: string | null;
      lineCountLabel?: string | null;
      durationSeconds?: number | null;
      toolInfo?: ToolInfo | null;
      subagentInfo?: SubagentInfo | null;
      rawStep?: StepUpdateDetails | unknown;
    }
  | {
      id: string;
      type: "permission";
      timestamp: string;
      request: PermissionPromptEvent;
      decision?: "approved" | "denied";
    }
  | {
      id: string;
      type: "result";
      timestamp: string;
      data: ResultDetails;
    }
  | {
      id: string;
      type: "stderr";
      timestamp: string;
      line: string;
      isPermissionNotice: boolean;
    }
  | {
      id: string;
      type: "log";
      timestamp: string;
      line: string;
    }
  | {
      id: string;
      type: "raw";
      timestamp: string;
      label: string;
      payload: unknown;
    }
  | {
      id: string;
      type: "exited";
      timestamp: string;
      code: number | null;
    };

export interface ModelOption {
  slug: string;
  label: string;
}

export interface AgentOption {
  slug: string;
  label: string;
}

export interface SavedConversation {
  id: string;
  size: string;
  modified: string;
  status: string;
  title: string;
}

export interface McpServerItem {
  name: string;
  transport: string;
  status: string;
  target: string;
}

export interface PluginItem {
  name: string;
  status: string;
  version?: string;
  description?: string;
  raw?: unknown;
}

export interface QuotaBucket {
  id: string;
  name: string;
  description?: string;
  window: string;
  remainingFraction: number;
  resetTime: string;
}

export interface QuotaGroup {
  name: string;
  description?: string;
  buckets: QuotaBucket[];
}
