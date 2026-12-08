import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { EventStream } from "./components/EventStream";
import {
  IconBookmark,
  IconClock,
  IconClose,
  IconCompose,
  IconFolder,
  IconLayers,
  IconPlus,
  IconSliders,
  IconMark,
} from "./components/Icons";
import { PromptComposer } from "./components/PromptComposer";
import { SignInDialog } from "./components/SignInDialog";
import { SessionsPopover } from "./components/SessionsPopover";
import { UtilityPopover, type UtilityTab } from "./components/UtilityPopover";
import {
  formatClockTime,
  listWorkspaceSessions,
  loadSessionTranscript,
  parseAgentsOutput,
  parseMcpListOutput,
  listSlashSkills,
  isSignedOutError,
  copyTextToClipboard,
  parseModelsOutput,
  pasteClipboardImage,
  parsePluginListOutput,
  parseUsageOutput,
  pickImageAttachments,
  pickWorkspaceDirectory,
  runAgySubcommand,
  saveBrowserFileAsAttachment,
  sendAgyMessage,
  sendAgyUserTurn,
  stageImagePaths,
  startAgySession,
  stopAgySession,
  type SkillEntry,
} from "./lib/tauri";
import type {
  AgentOption,
  AgyEvent,
  FeedItem,
  FolderSessionItem,
  ImageAttachment,
  McpServerItem,
  ModelOption,
  PermissionPromptEvent,
  PluginItem,
  QuotaGroup,
  ReasoningEffort,
  SessionConfig,
  SessionStatus,
  TranscriptEntry,
  WorkspaceFolderSummary,
} from "./types/agy";

interface OpenTab {
  tabId: string;
  title: string;
  folderPath: string | null;
  conversationId: string | null;
  feed: FeedItem[];
  inputTokens: number;
  outputTokens: number;
  idleNote: string | null;
}

const DEFAULT_CONFIG: SessionConfig = {
  cwd: null,
  model: null,
  agent: null,
  mode: null,
  effort: null,
  addDirs: [],
  project: null,
  newProject: false,
  remoteAgent: false,
  continueSession: false,
  conversation: null,
  sandbox: false,
  dangerouslySkipPermissions: false,
  disableSlashCommands: false,
};

const EFFORT_LEVELS: ReasoningEffort[] = ["low", "medium", "high", "xhigh", "max"];

const STORAGE_LAST_FOLDER = "anticlient.selectedFolder";

let idSeq = 1;
function uid(prefix: string): string {
  idSeq += 1;
  return `${prefix}-${Date.now()}-${idSeq}`;
}

function normalizePath(p: string): string {
  return p.replace(/^file:\/\//, "").replace(/\/+$/, "");
}

function folderBasename(p: string | null): string | null {
  if (!p) return null;
  const parts = p.split("/").filter(Boolean);
  return parts[parts.length - 1] || p;
}

function composePromptWithAttachments(
  userText: string,
  attachments: ImageAttachment[]
): string {
  if (attachments.length === 0) return userText;
  const refs = attachments.map((att) => `@${att.path}`).join("\n");
  const body = userText.trim() || "Please inspect the attached reference image(s).";
  return `${refs}\n\n${body}`;
}

function transcriptToFeed(entries: TranscriptEntry[]): {
  feed: FeedItem[];
  inTok: number;
  outTok: number;
} {
  const items: FeedItem[] = [];
  let inTok = 0;
  let outTok = 0;

  for (const entry of entries) {
    const clock = formatClockTime(entry.timestamp);
    switch (entry.kind) {
      case "user":
        items.push({
          id: uid("tr-user"),
          type: "user",
          timestamp: clock,
          content: entry.content,
        });
        break;
      case "thinking":
        items.push({
          id: uid("tr-think"),
          type: "thinking",
          timestamp: clock,
        });
        break;
      case "tool":
        items.push({
          id: uid("tr-tool"),
          type: "tool",
          timestamp: clock,
          stepIndex: entry.step_index,
          state: "DONE",
          toolName: entry.tool.name,
          target: entry.tool.target,
          previewLine: entry.tool.preview ?? null,
          toolInfo: {
            name: entry.tool.name,
            parameters: entry.tool.args,
            output: entry.tool.output ?? undefined,
          },
        });
        break;
      case "agent":
        inTok += entry.input_tokens;
        outTok += entry.output_tokens;
        items.push({
          id: uid("tr-agent"),
          type: "agent_text",
          timestamp: clock,
          stepIndex: entry.step_index,
          state: "DONE",
          text: entry.content,
        });
        break;
    }
  }

  return { feed: items, inTok, outTok };
}

export const App: React.FC = () => {
  const initialSavedFolder = (() => {
    try {
      return localStorage.getItem(STORAGE_LAST_FOLDER);
    } catch {
      return null;
    }
  })();

  const initialTabId = "tab-1";
  const [tabs, setTabs] = useState<OpenTab[]>([
    {
      tabId: initialTabId,
      title: initialSavedFolder
        ? `${folderBasename(initialSavedFolder)} · New`
        : "New Session",
      folderPath: initialSavedFolder,
      conversationId: null,
      feed: [],
      inputTokens: 0,
      outputTokens: 0,
      idleNote: null,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(initialTabId);

  const [status, setStatus] = useState<SessionStatus>("IDLE");
  const [config, setConfig] = useState<SessionConfig>({
    ...DEFAULT_CONFIG,
    cwd: initialSavedFolder,
    remoteAgent: false,
  });
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [showSessionsPopover, setShowSessionsPopover] = useState(false);
  const [utilityPopoverTab, setUtilityPopoverTab] = useState<UtilityTab | null>(null);
  const [copiedIdToast, setCopiedIdToast] = useState(false);

  const [knownFolders, setKnownFolders] = useState<WorkspaceFolderSummary[]>([]);
  const [allSessions, setAllSessions] = useState<FolderSessionItem[]>([]);

  const [models, setModels] = useState<ModelOption[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServerItem[]>([]);
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [quotaGroups, setQuotaGroups] = useState<QuotaGroup[]>([]);
  const [skills, setSkills] = useState<SkillEntry[]>([]);
  const [signedOut, setSignedOut] = useState(false);
  const [showSignIn, setShowSignIn] = useState(false);
  const [quotaRawText, setQuotaRawText] = useState("");
  const [busySubcommand, setBusySubcommand] = useState(false);

  const sessionEpochRef = useRef(0);
  const streamingTabIdRef = useRef<string>(initialTabId);
  const dragDepthRef = useRef(0);

  const activeTab = useMemo(
    () => tabs.find((t) => t.tabId === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  const selectedFolder = activeTab?.folderPath ?? null;

  const folderSessions = useMemo(() => {
    if (!selectedFolder) return [];
    const norm = normalizePath(selectedFolder);
    return allSessions.filter((s) =>
      s.workspacePaths.some((wp) => normalizePath(wp) === norm)
    );
  }, [allSessions, selectedFolder]);

  const updateTab = useCallback(
    (tabId: string, updater: (prev: OpenTab) => OpenTab) => {
      setTabs((prev) =>
        prev.map((t) => (t.tabId === tabId ? updater(t) : t))
      );
    },
    []
  );

  const refreshWorkspacesAndSessions = useCallback(async () => {
    try {
      const data = await listWorkspaceSessions();
      setKnownFolders(data.folders);
      setAllSessions(data.sessions);
    } catch {
      // Fallback gracefully if no conversations DB exists yet
    }
  }, []);

  const refreshModelsAndAgents = useCallback(async () => {
    const [modelsRes, agentsRes] = await Promise.allSettled([
      runAgySubcommand(["models"]),
      runAgySubcommand(["agents"]),
    ]);
    if (modelsRes.status === "fulfilled") {
      setModels(parseModelsOutput(modelsRes.value));
      setSignedOut(false);
    } else if (isSignedOutError(String(modelsRes.reason))) {
      setSignedOut(true);
      setShowSignIn(true);
    }
    if (agentsRes.status === "fulfilled") {
      setAgents(parseAgentsOutput(agentsRes.value));
    }
  }, []);

  const refreshMcp = useCallback(async () => {
    setBusySubcommand(true);
    try {
      const out = await runAgySubcommand(["mcp", "list"]);
      setMcpServers(parseMcpListOutput(out));
    } catch (err) {
      setBannerError(`MCP error: ${String(err)}`);
    } finally {
      setBusySubcommand(false);
    }
  }, []);

  const refreshPlugins = useCallback(async () => {
    setBusySubcommand(true);
    try {
      const out = await runAgySubcommand(["plugin", "list", "--json"]);
      setPlugins(parsePluginListOutput(out));
    } catch (err) {
      setBannerError(`Plugin error: ${String(err)}`);
    } finally {
      setBusySubcommand(false);
    }
  }, []);

  const refreshQuota = useCallback(async () => {
    setBusySubcommand(true);
    try {
      const out = await runAgySubcommand(["usage", "--json"]);
      const parsed = parseUsageOutput(out);
      setQuotaGroups(parsed.groups);
      setQuotaRawText(parsed.rawText);
    } catch (err) {
      setBannerError(`Quota error: ${String(err)}`);
    } finally {
      setBusySubcommand(false);
    }
  }, []);

  useEffect(() => {
    void refreshModelsAndAgents();
    void refreshWorkspacesAndSessions();
  }, [refreshModelsAndAgents, refreshWorkspacesAndSessions]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let mounted = true;

    void (async () => {
      try {
        const stop = await getCurrentWebview().onDragDropEvent((event) => {
          if (!mounted) return;
          const payload = event.payload;
          if (payload.type === "enter" || payload.type === "over") {
            setIsDraggingFiles(true);
          } else if (payload.type === "leave") {
            setIsDraggingFiles(false);
          } else if (payload.type === "drop") {
            setIsDraggingFiles(false);
            if (payload.paths.length > 0) {
              void (async () => {
                try {
                  const staged = await stageImagePaths(payload.paths);
                  if (staged.length > 0) {
                    setAttachments((prev) => [...prev, ...staged]);
                  }
                } catch (err) {
                  setBannerError(`Could not attach dropped image: ${String(err)}`);
                }
              })();
            }
          }
        });
        if (mounted) unlisten = stop;
        else stop();
      } catch {
        // Ignore outside Tauri runtime
      }
    })();

    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, []);

  useEffect(() => {
    if (!activeTab) return;
    setConfig((prev) => ({
      ...prev,
      cwd: activeTab.folderPath,
      conversation: activeTab.conversationId,
      remoteAgent: false,
    }));
  }, [activeTab]);

  const handleSelectFolder = useCallback(
    async (folderPath: string) => {
      const norm = normalizePath(folderPath);
      try {
        localStorage.setItem(STORAGE_LAST_FOLDER, norm);
      } catch {
        // Ignore storage errors
      }

      if (status === "STREAMING") {
        try {
          await stopAgySession();
        } catch {
          // Ignore
        }
        setStatus("IDLE");
      }

      updateTab(activeTab.tabId, (prev) => ({
        ...prev,
        folderPath: norm,
        conversationId: null,
        title: `${folderBasename(norm) ?? "Workspace"} · New`,
        feed: [],
        inputTokens: 0,
        outputTokens: 0,
        idleNote: null,
      }));

      setConfig((prev) => ({
        ...prev,
        cwd: norm,
        conversation: null,
        continueSession: false,
        remoteAgent: false,
      }));

      setKnownFolders((prev) => {
        if (prev.some((f) => normalizePath(f.path) === norm)) return prev;
        return [
          {
            path: norm,
            name: folderBasename(norm) ?? norm,
            sessionCount: 0,
            lastModified: new Date().toISOString(),
          },
          ...prev,
        ];
      });

      setUtilityPopoverTab(null);
    },
    [activeTab.tabId, status, updateTab]
  );

  const handleBrowseFolder = useCallback(async () => {
    try {
      const picked = await pickWorkspaceDirectory("Select Workspace Folder");
      if (picked) {
        await handleSelectFolder(picked);
      }
    } catch (err) {
      setBannerError(`Folder picker error: ${String(err)}`);
    }
  }, [handleSelectFolder]);

  const handleSelectSession = useCallback(
    async (session: FolderSessionItem) => {
      setShowSessionsPopover(false);
      setBannerError(null);

      if (status === "STREAMING") {
        try {
          await stopAgySession();
        } catch {
          // Ignore
        }
      }
      setStatus("IDLE");

      const sessionFolder = session.workspacePaths[0]
        ? normalizePath(session.workspacePaths[0])
        : selectedFolder;

      const existingTab = tabs.find((t) => t.conversationId === session.id);
      if (existingTab) {
        setActiveTabId(existingTab.tabId);
        return;
      }

      let loadedFeed: FeedItem[] = [];
      let inTok = 0;
      let outTok = 0;
      try {
        const entries = await loadSessionTranscript(session.id);
        const converted = transcriptToFeed(entries);
        loadedFeed = converted.feed;
        inTok = converted.inTok;
        outTok = converted.outTok;
      } catch {
        // Transcript may not exist for empty sessions
      }

      updateTab(activeTab.tabId, (prev) => ({
        ...prev,
        title: session.title,
        folderPath: sessionFolder,
        conversationId: session.id,
        feed: loadedFeed,
        inputTokens: inTok,
        outputTokens: outTok,
        idleNote: `Loaded session ${session.id.slice(0, 8)}… · Send a message below to continue.`,
      }));

      setConfig((prev) => ({
        ...prev,
        cwd: sessionFolder,
        conversation: session.id,
        continueSession: false,
        remoteAgent: false,
      }));
    },
    [activeTab.tabId, selectedFolder, status, tabs, updateTab]
  );

  const handleNewSessionInFolder = useCallback(async () => {
    setShowSessionsPopover(false);
    setBannerError(null);

    if (status === "STREAMING") {
      try {
        await stopAgySession();
      } catch {
        // Ignore
      }
      setStatus("IDLE");
    }

    const newTabId = uid("tab");
    const newTab: OpenTab = {
      tabId: newTabId,
      title: selectedFolder
        ? `${folderBasename(selectedFolder)} · New`
        : "New Session",
      folderPath: selectedFolder,
      conversationId: null,
      feed: [],
      inputTokens: 0,
      outputTokens: 0,
      idleNote: null,
    };

    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTabId);
    setAttachments([]);
  }, [selectedFolder, status]);

  const handleCloseTab = useCallback(
    async (tabId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (tabs.length <= 1) {
        if (status === "STREAMING") {
          try {
            await stopAgySession();
          } catch {
            // Ignore
          }
          setStatus("IDLE");
        }
        updateTab(tabId, (prev) => ({
          ...prev,
          title: prev.folderPath
            ? `${folderBasename(prev.folderPath)} · New`
            : "New Session",
          conversationId: null,
          feed: [],
          inputTokens: 0,
          outputTokens: 0,
          idleNote: null,
        }));
        return;
      }

      if (streamingTabIdRef.current === tabId && status === "STREAMING") {
        try {
          await stopAgySession();
        } catch {
          // Ignore
        }
        setStatus("IDLE");
      }

      setTabs((prev) => {
        const remaining = prev.filter((t) => t.tabId !== tabId);
        if (activeTabId === tabId && remaining.length > 0) {
          setActiveTabId(remaining[remaining.length - 1].tabId);
        }
        return remaining;
      });
    },
    [activeTabId, status, tabs.length, updateTab]
  );

  const handleAgyEvent = useCallback(
    (event: AgyEvent) => {
      const targetTabId = streamingTabIdRef.current;
      const clock = formatClockTime();
      const epoch = sessionEpochRef.current;

      switch (event.kind) {
        case "init": {
          const cid = event.payload.conversation_id;
          if (cid) {
            updateTab(targetTabId, (prev) => ({ ...prev, conversationId: cid }));
          }
          break;
        }

        case "step_update": {
          const step = event.payload.step_update;
          if (step.conversation_id) {
            updateTab(targetTabId, (prev) => ({
              ...prev,
              conversationId: step.conversation_id,
            }));
          }

          if (step.step_type === "agent_response") {
            const blockId = `agent-${epoch}-${step.step_index}`;
            const delta = step.text_delta ?? "";

            updateTab(targetTabId, (prev) => {
              const idx = prev.feed.findIndex((it) => it.id === blockId);
              if (idx !== -1) {
                const cur = prev.feed[idx];
                if (cur.type === "agent_text") {
                  const copy = [...prev.feed];
                  copy[idx] = {
                    ...cur,
                    state: step.state || cur.state,
                    text: cur.text + delta,
                    durationSeconds: step.duration_seconds ?? cur.durationSeconds,
                    usage: step.usage ?? cur.usage,
                  };
                  return { ...prev, feed: copy };
                }
              }
              if (!delta && step.state === "DONE") return prev;
              return {
                ...prev,
                feed: [
                  ...prev.feed,
                  {
                    id: blockId,
                    type: "agent_text",
                    timestamp: clock,
                    stepIndex: step.step_index,
                    state: step.state,
                    text: delta,
                    durationSeconds: step.duration_seconds,
                    usage: step.usage,
                  },
                ],
              };
            });
            break;
          }

          if (
            step.tool_name === "ask_permission" ||
            step.tool_name === "ask_custom_permission"
          ) {
            updateTab(targetTabId, (prev) => ({
              ...prev,
              feed: [
                ...prev.feed,
                {
                  id: uid("perm-step"),
                  type: "permission",
                  timestamp: clock,
                  request: {
                    request_id: `${step.conversation_id}:${step.step_index}`,
                    tool_name: step.tool_name,
                    description: "Tool requested interactive permission approval",
                    parameters: step.tool_info?.parameters,
                  },
                },
              ],
            }));
            break;
          }

          if (step.step_type === "tool" || step.tool_info || step.subagent_info) {
            const cardId = `tool-${epoch}-${step.step_index}`;
            const name =
              step.tool_name ||
              step.tool_info?.name ||
              (step.subagent_info ? "Subagent" : step.step_type || "Tool");

            updateTab(targetTabId, (prev) => {
              const card: FeedItem = {
                id: cardId,
                type: "tool",
                timestamp: clock,
                stepIndex: step.step_index,
                state: step.state,
                toolName: name,
                durationSeconds: step.duration_seconds,
                toolInfo: step.tool_info,
                subagentInfo: step.subagent_info,
                rawStep: step,
              };
              const idx = prev.feed.findIndex((it) => it.id === cardId);
              if (idx !== -1) {
                const copy = [...prev.feed];
                copy[idx] = card;
                return { ...prev, feed: copy };
              }
              return { ...prev, feed: [...prev.feed, card] };
            });
            break;
          }

          break;
        }

        case "result": {
          const res = event.payload.result;
          if (res.error && isSignedOutError(res.error)) {
            setSignedOut(true);
            setShowSignIn(true);
          }
          updateTab(targetTabId, (prev) => {
            const hasText = prev.feed.some(
              (it) => it.type === "agent_text" && it.id.startsWith(`agent-${epoch}-`)
            );
            const nextFeed = [...prev.feed];
            if (!hasText && res.response && res.response.trim().length > 0) {
              nextFeed.push({
                id: uid("agent-res"),
                type: "agent_text",
                timestamp: clock,
                stepIndex: 0,
                state: "DONE",
                text: res.response,
                durationSeconds: res.duration_seconds,
                usage: res.usage,
              });
            }
            nextFeed.push({
              id: uid("result"),
              type: "result",
              timestamp: clock,
              data: res,
            });

            const totalTok = res.usage?.total_tokens ?? 0;
            const dur =
              typeof res.duration_seconds === "number"
                ? `${res.duration_seconds.toFixed(1)}s`
                : "";
            const note =
              totalTok > 0
                ? `Idle · ${dur ? `${dur} · ` : ""}${totalTok.toLocaleString()} cumulative tokens.`
                : null;

            return {
              ...prev,
              conversationId: res.conversation_id || prev.conversationId,
              feed: nextFeed,
              inputTokens: res.usage?.input_tokens ?? prev.inputTokens,
              outputTokens: res.usage?.output_tokens ?? prev.outputTokens,
              idleNote: note,
            };
          });

          sessionEpochRef.current += 1;
          void refreshWorkspacesAndSessions();
          break;
        }

        case "permission_request": {
          updateTab(targetTabId, (prev) => ({
            ...prev,
            feed: [
              ...prev.feed,
              {
                id: uid("perm"),
                type: "permission",
                timestamp: clock,
                request: event.payload,
              },
            ],
          }));
          break;
        }

        case "stderr": {
          if (isSignedOutError(event.payload)) {
            setSignedOut(true);
            setShowSignIn(true);
          }
          const lower = event.payload.toLowerCase();
          const isPerm =
            lower.includes("permission") ||
            lower.includes("approval") ||
            lower.includes("dangerously-skip-permissions");
          updateTab(targetTabId, (prev) => ({
            ...prev,
            feed: [
              ...prev.feed,
              {
                id: uid("stderr"),
                type: "stderr",
                timestamp: clock,
                line: event.payload,
                isPermissionNotice: isPerm,
              },
            ],
          }));
          break;
        }

        case "log": {
          if (!event.payload.trim()) break;
          updateTab(targetTabId, (prev) => ({
            ...prev,
            feed: [
              ...prev.feed,
              {
                id: uid("log"),
                type: "log",
                timestamp: clock,
                line: event.payload,
              },
            ],
          }));
          break;
        }

        case "raw": {
          updateTab(targetTabId, (prev) => ({
            ...prev,
            feed: [
              ...prev.feed,
              {
                id: uid("raw"),
                type: "raw",
                timestamp: clock,
                label: "Event payload",
                payload: event.payload,
              },
            ],
          }));
          break;
        }

        case "exited": {
          setStatus("EXITED");
          void refreshWorkspacesAndSessions();
          break;
        }
      }
    },
    [refreshWorkspacesAndSessions, updateTab]
  );

  const handleSubmitPrompt = async (text: string, asRawJson: boolean) => {
    if (!selectedFolder) {
      setBannerError("Please select a workspace folder first.");
      return;
    }

    setBannerError(null);
    const turnAttachments = asRawJson ? [] : [...attachments];
    const promptForAgy = asRawJson
      ? text
      : composePromptWithAttachments(text, turnAttachments);
    const clock = formatClockTime();

    if (activeTab.feed.length === 0 && text.trim()) {
      const cleanTitle = text.trim().split(/\r?\n/)[0].slice(0, 48);
      updateTab(activeTab.tabId, (prev) => ({ ...prev, title: cleanTitle }));
    }

    if (status === "STREAMING" && streamingTabIdRef.current === activeTab.tabId) {
      try {
        if (asRawJson) {
          const parsedPayload = JSON.parse(text) as Record<string, unknown>;
          updateTab(activeTab.tabId, (prev) => ({
            ...prev,
            feed: [
              ...prev.feed,
              {
                id: uid("user-raw"),
                type: "user",
                timestamp: clock,
                content: JSON.stringify(parsedPayload, null, 2),
              },
            ],
          }));
          await sendAgyMessage(parsedPayload);
        } else {
          updateTab(activeTab.tabId, (prev) => ({
            ...prev,
            feed: [
              ...prev.feed,
              {
                id: uid("user"),
                type: "user",
                timestamp: clock,
                content: text,
                attachments: turnAttachments,
              },
            ],
          }));
          setAttachments([]);
          await sendAgyUserTurn(promptForAgy);
        }
      } catch (err) {
        setBannerError(`Failed to send message: ${String(err)}`);
      }
      return;
    }

    sessionEpochRef.current += 1;
    streamingTabIdRef.current = activeTab.tabId;

    updateTab(activeTab.tabId, (prev) => ({
      ...prev,
      feed: [
        ...prev.feed,
        {
          id: uid("user"),
          type: "user",
          timestamp: clock,
          content: text,
          attachments: turnAttachments,
        },
      ],
    }));
    setAttachments([]);
    setStatus("STREAMING");

    const launchConfig: SessionConfig = {
      ...config,
      cwd: selectedFolder,
      conversation: activeTab.conversationId,
      remoteAgent: false,
    };

    try {
      await startAgySession(launchConfig, promptForAgy, handleAgyEvent);
    } catch (err) {
      setStatus("EXITED");
      setBannerError(`Failed to launch agy: ${String(err)}`);
    }
  };

  const handleStopSession = async () => {
    try {
      await stopAgySession();
      setStatus("EXITED");
    } catch (err) {
      setBannerError(`Failed to stop session: ${String(err)}`);
    }
  };

  const handlePickImages = async () => {
    setBannerError(null);
    try {
      const picked = await pickImageAttachments();
      if (picked.length > 0) {
        setAttachments((prev) => [...prev, ...picked]);
      }
    } catch (err) {
      setBannerError(`Could not attach image: ${String(err)}`);
    }
  };

  const handlePasteOrDropFiles = async (files: File[]) => {
    setBannerError(null);
    const imageFiles = files.filter((f) => f.type.startsWith("image/"));
    if (imageFiles.length === 0) {
      setBannerError("Only image files (PNG, JPEG, WebP, GIF, BMP, SVG, TIFF) are supported.");
      return;
    }
    try {
      const saved: ImageAttachment[] = [];
      for (const file of imageFiles) {
        saved.push(await saveBrowserFileAsAttachment(file));
      }
      setAttachments((prev) => [...prev, ...saved]);
    } catch (err) {
      setBannerError(`Failed to attach image: ${String(err)}`);
    }
  };

  const handlePasteNativeClipboardImage = async () => {
    try {
      const saved = await pasteClipboardImage();
      if (saved.length > 0) {
        setBannerError(null);
        setAttachments((prev) => [...prev, ...saved]);
      }
    } catch (err) {
      setBannerError(`Could not paste image: ${String(err)}`);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void listSlashSkills(selectedFolder).then((list) => {
      if (!cancelled) setSkills(list);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedFolder]);

  const handleRunAppCommand = async (name: string, args: string) => {
    setBannerError(null);
    const appliesNextSession =
      status === "STREAMING" ? " It applies when the next session starts." : "";
    switch (name) {
      case "new":
        await handleNewSessionInFolder();
        return;
      case "model": {
        const q = args.toLowerCase();
        const match =
          models.find((m) => m.slug.toLowerCase() === q) ??
          models.find((m) => m.label.toLowerCase().includes(q) || m.slug.toLowerCase().includes(q));
        if (!q || !match) {
          setBannerError(q ? `No model matches "${args}".` : "Usage: /model <model>");
          return;
        }
        setConfig((p) => ({ ...p, model: match.slug }));
        if (appliesNextSession) setBannerError(`Model set to ${match.label}.${appliesNextSession}`);
        return;
      }
      case "effort": {
        const level = EFFORT_LEVELS.find((e) => e === args.toLowerCase());
        if (!level) {
          setBannerError(`Usage: /effort <${EFFORT_LEVELS.join("|")}>`);
          return;
        }
        setConfig((p) => ({ ...p, effort: level }));
        if (appliesNextSession) setBannerError(`Effort set to ${level}.${appliesNextSession}`);
        return;
      }
      case "add-dir": {
        const dir = args || (await pickWorkspaceDirectory("Add directory to workspace"));
        if (!dir) return;
        setConfig((p) =>
          p.addDirs.includes(dir) ? p : { ...p, addDirs: [...p.addDirs, dir] }
        );
        return;
      }
      case "resume":
        toggleSessionsPopover();
        return;
      case "mcp":
        setShowSessionsPopover(false);
        setUtilityPopoverTab("mcp");
        return;
      case "plugin":
        setShowSessionsPopover(false);
        setUtilityPopoverTab("plugins");
        return;
      case "usage":
        setShowSessionsPopover(false);
        setUtilityPopoverTab("quota");
        return;
      case "login":
        setShowSignIn(true);
        return;
      case "copy": {
        const last = [...activeTab.feed].reverse().find((it) => it.type === "agent_text");
        if (!last || last.type !== "agent_text") {
          setBannerError("No agent response to copy yet.");
          return;
        }
        await copyTextToClipboard(last.text);
        return;
      }
      default:
        return;
    }
  };

  const handleApprovePermission = async (
    itemId: string,
    request: PermissionPromptEvent,
    approved: boolean
  ) => {
    try {
      await sendAgyMessage({
        event: "permission_response",
        request_id: request.request_id ?? null,
        tool_name: request.tool_name ?? null,
        approved,
      });
      updateTab(activeTab.tabId, (prev) => ({
        ...prev,
        feed: prev.feed.map((it) =>
          it.id === itemId && it.type === "permission"
            ? { ...it, decision: approved ? "approved" : "denied" }
            : it
        ),
      }));
    } catch (err) {
      setBannerError(`Failed to send approval: ${String(err)}`);
    }
  };

  const toggleSessionsPopover = useCallback(() => {
    setUtilityPopoverTab(null);
    setShowSessionsPopover((prev) => {
      const next = !prev;
      if (next) {
        void refreshWorkspacesAndSessions();
      }
      return next;
    });
  }, [refreshWorkspacesAndSessions]);

  const formatTokenCompact = (n: number): string => {
    if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
    return String(n);
  };

  return (
    <div
      className="session-app"
      onClick={() => {
        setShowSessionsPopover(false);
        setUtilityPopoverTab(null);
      }}
      onDragEnter={(e) => {
        if (!e.dataTransfer?.types.includes("Files")) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDraggingFiles(true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!e.dataTransfer?.types.includes("Files")) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDraggingFiles(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDraggingFiles(false);
        void handlePasteOrDropFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {isDraggingFiles && (
        <div className="drop-zone-overlay">Drop reference image(s) to attach</div>
      )}

      {/* ROW 1: Top Session Tabs Strip */}
      <div className="top-tabbar">
        <div className="tabs-scroll">
          {tabs.map((tab) => {
            const isActive = tab.tabId === activeTab.tabId;
            return (
              <div
                key={tab.tabId}
                className={`session-tab ${isActive ? "active" : ""}`}
                onClick={async () => {
                  if (tab.tabId === activeTab.tabId) return;
                  if (status === "STREAMING") {
                    try {
                      await stopAgySession();
                    } catch {
                      // Ignore
                    }
                    setStatus("IDLE");
                  }
                  setActiveTabId(tab.tabId);
                }}
              >
                <span className="session-tab-mark">
                  <IconMark size={12} />
                </span>
                <span className="session-tab-title">{tab.title}</span>
                <button
                  type="button"
                  className="session-tab-close"
                  onClick={(e) => void handleCloseTab(tab.tabId, e)}
                  title="Close session tab"
                >
                  <IconClose size={13} />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            className="tab-new-btn"
            onClick={() => void handleNewSessionInFolder()}
            title="New session tab"
          >
            <IconPlus size={15} />
          </button>
        </div>

        <div className="tabbar-right" onClick={(e) => e.stopPropagation()}>
          {signedOut && (
            <button type="button" className="signin-pill" onClick={() => setShowSignIn(true)}>
              Sign in
            </button>
          )}
          <button
            type="button"
            className={`header-icon-btn ${utilityPopoverTab === "folders" ? "active" : ""}`}
            onClick={() => {
              setShowSessionsPopover(false);
              setUtilityPopoverTab((cur) => (cur === "folders" ? null : "folders"));
            }}
            title="Switch workspace folder"
          >
            <IconFolder size={15} />
          </button>

          <button
            type="button"
            className={`header-icon-btn ${
              utilityPopoverTab && utilityPopoverTab !== "folders" ? "active" : ""
            }`}
            onClick={() => {
              setShowSessionsPopover(false);
              setUtilityPopoverTab((cur) => (cur === "mcp" ? null : "mcp"));
              void refreshMcp();
            }}
            title="MCP Servers, Plugins & Quota"
          >
            <IconSliders size={15} />
          </button>
        </div>
      </div>

      {/* ROW 2: Active Session Sub-Header */}
      <div className="subheader" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <button
            type="button"
            className="subtle-action-btn"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              color: selectedFolder ? "var(--text-bright)" : "var(--accent-plum-bright)",
            }}
            onClick={() => {
              setShowSessionsPopover(false);
              setUtilityPopoverTab((cur) => (cur === "folders" ? null : "folders"));
            }}
            title={selectedFolder ?? "Click to select workspace folder"}
          >
            <IconFolder size={13} />
            <span>{folderBasename(selectedFolder) ?? "Select Folder"}</span>
            <span style={{ opacity: 0.6 }}>▾</span>
          </button>

          <span className="subheader-title">{activeTab.title}</span>
        </div>

        <div className="subheader-actions">
          {(activeTab.inputTokens > 0 || activeTab.outputTokens > 0) && (
            <div className="token-stats" title="Session input / output tokens">
              <span className="token-stat-in">
                +{formatTokenCompact(activeTab.inputTokens)}
              </span>
              <span className="token-stat-out">
                -{formatTokenCompact(activeTab.outputTokens)}
              </span>
            </div>
          )}

          <button
            type="button"
            className={`header-icon-btn ${utilityPopoverTab === "folders" ? "active" : ""}`}
            onClick={() => {
              setShowSessionsPopover(false);
              setUtilityPopoverTab((cur) => (cur === "folders" ? null : "folders"));
            }}
            title="Workspace folders & --add-dir"
          >
            <IconLayers size={15} />
            {config.addDirs.length > 0 && <span className="icon-badge-dot" />}
          </button>

          <button
            type="button"
            className="header-icon-btn"
            onClick={() => {
              if (activeTab.conversationId) {
                void navigator.clipboard?.writeText(activeTab.conversationId);
                setCopiedIdToast(true);
                setTimeout(() => setCopiedIdToast(false), 1600);
              }
            }}
            title={
              copiedIdToast
                ? "Copied conversation ID!"
                : activeTab.conversationId
                  ? `Copy session ID (${activeTab.conversationId})`
                  : "No active session ID yet"
            }
          >
            <IconBookmark size={15} />
          </button>

          <button
            type="button"
            className={`header-icon-btn ${showSessionsPopover ? "active" : ""}`}
            onClick={toggleSessionsPopover}
            title="Sessions in this folder"
          >
            <IconClock size={15} />
          </button>

          <button
            type="button"
            className="header-icon-btn"
            onClick={() => void handleNewSessionInFolder()}
            title="New session in this folder"
          >
            <IconCompose size={15} />
          </button>
        </div>

        {showSessionsPopover && (
          <SessionsPopover
            selectedFolder={selectedFolder}
            onChooseFolder={() => {
              setShowSessionsPopover(false);
              setUtilityPopoverTab("folders");
            }}
            onClose={() => setShowSessionsPopover(false)}
            sessions={allSessions}
            activeConversationId={activeTab.conversationId}
            onSelectSession={(s) => void handleSelectSession(s)}
            onRefresh={() => void refreshWorkspacesAndSessions()}
            onCompact={() => {
              void (async () => {
                setBusySubcommand(true);
                try {
                  await runAgySubcommand(["conversations", "compact"]);
                  await refreshWorkspacesAndSessions();
                } catch (err) {
                  setBannerError(`Compact error: ${String(err)}`);
                } finally {
                  setBusySubcommand(false);
                }
              })();
            }}
            onClean={() => {
              void (async () => {
                setBusySubcommand(true);
                try {
                  await runAgySubcommand(["conversations", "clean"]);
                  await refreshWorkspacesAndSessions();
                } catch (err) {
                  setBannerError(`Clean error: ${String(err)}`);
                } finally {
                  setBusySubcommand(false);
                }
              })();
            }}
            busy={busySubcommand}
          />
        )}

        {utilityPopoverTab && (
          <UtilityPopover
            initialTab={utilityPopoverTab}
            onClose={() => setUtilityPopoverTab(null)}
            selectedFolder={selectedFolder}
            knownFolders={knownFolders}
            onSelectFolder={(fp) => void handleSelectFolder(fp)}
            onBrowseNewFolder={() => void handleBrowseFolder()}
            config={config}
            onAddExtraDir={() => {
              void (async () => {
                const dir = await pickWorkspaceDirectory("Add Extra --add-dir Folder");
                if (dir) {
                  setConfig((p) =>
                    p.addDirs.includes(dir)
                      ? p
                      : { ...p, addDirs: [...p.addDirs, dir] }
                  );
                }
              })();
            }}
            onRemoveExtraDir={(dir) =>
              setConfig((p) => ({
                ...p,
                addDirs: p.addDirs.filter((d) => d !== dir),
              }))
            }
            mcpServers={mcpServers}
            onRefreshMcp={() => void refreshMcp()}
            onToggleMcpServer={(name, enable) => {
              void (async () => {
                setBusySubcommand(true);
                try {
                  await runAgySubcommand(["mcp", enable ? "enable" : "disable", name]);
                  await refreshMcp();
                } catch (err) {
                  setBannerError(`MCP error: ${String(err)}`);
                } finally {
                  setBusySubcommand(false);
                }
              })();
            }}
            onAddMcpServer={(name, target) => {
              void (async () => {
                setBusySubcommand(true);
                try {
                  await runAgySubcommand(["mcp", "add", name, target]);
                  await refreshMcp();
                } catch (err) {
                  setBannerError(`MCP error: ${String(err)}`);
                } finally {
                  setBusySubcommand(false);
                }
              })();
            }}
            onRemoveMcpServer={(name) => {
              void (async () => {
                setBusySubcommand(true);
                try {
                  await runAgySubcommand(["mcp", "remove", name]);
                  await refreshMcp();
                } catch (err) {
                  setBannerError(`MCP error: ${String(err)}`);
                } finally {
                  setBusySubcommand(false);
                }
              })();
            }}
            plugins={plugins}
            onRefreshPlugins={() => void refreshPlugins()}
            onTogglePlugin={(name, enable) => {
              void (async () => {
                setBusySubcommand(true);
                try {
                  await runAgySubcommand([
                    "plugin",
                    enable ? "enable" : "disable",
                    name,
                  ]);
                  await refreshPlugins();
                } catch (err) {
                  setBannerError(`Plugin error: ${String(err)}`);
                } finally {
                  setBusySubcommand(false);
                }
              })();
            }}
            onInstallPlugin={(target) => {
              void (async () => {
                setBusySubcommand(true);
                try {
                  await runAgySubcommand(["plugin", "install", target]);
                  await refreshPlugins();
                } catch (err) {
                  setBannerError(`Plugin error: ${String(err)}`);
                } finally {
                  setBusySubcommand(false);
                }
              })();
            }}
            onUninstallPlugin={(name) => {
              void (async () => {
                setBusySubcommand(true);
                try {
                  await runAgySubcommand(["plugin", "uninstall", name]);
                  await refreshPlugins();
                } catch (err) {
                  setBannerError(`Plugin error: ${String(err)}`);
                } finally {
                  setBusySubcommand(false);
                }
              })();
            }}
            quotaGroups={quotaGroups}
            quotaRawText={quotaRawText}
            onRefreshQuota={() => void refreshQuota()}
            busy={busySubcommand}
          />
        )}
      </div>

      {showSignIn && (
        <SignInDialog
          onClose={() => setShowSignIn(false)}
          onSignedIn={() => {
            setSignedOut(false);
            setShowSignIn(false);
            setBannerError(null);
            void refreshModelsAndAgents();
          }}
        />
      )}

      {bannerError && (
        <div className="error-strip">
          <span>{bannerError}</span>
          <button
            type="button"
            className="subtle-action-btn"
            onClick={() => setBannerError(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* MAIN TIMELINE CANVAS */}
      <EventStream
        items={activeTab.feed}
        status={status}
        selectedFolder={selectedFolder}
        knownFolders={knownFolders}
        folderSessions={folderSessions}
        onSelectFolder={(fp) => void handleSelectFolder(fp)}
        onBrowseFolder={() => void handleBrowseFolder()}
        onSelectSession={(s) => void handleSelectSession(s)}
        onApprovePermission={(id, req, ok) =>
          void handleApprovePermission(id, req, ok)
        }
        onEnableSkipPermissions={() =>
          setConfig((p) => ({ ...p, dangerouslySkipPermissions: true }))
        }
        idleSummaryNote={activeTab.idleNote}
      />

      {/* BOTTOM CENTERED COMPOSER */}
      <PromptComposer
        disabledNoFolder={!selectedFolder}
        selectedFolderName={folderBasename(selectedFolder)}
        sessionsOpen={showSessionsPopover}
        status={status}
        config={config}
        onChangeConfig={setConfig}
        models={models}
        agents={agents}
        attachments={attachments}
        onPickImages={handlePickImages}
        onPasteOrDropFiles={handlePasteOrDropFiles}
        onPasteNativeClipboardImage={handlePasteNativeClipboardImage}
        skills={skills}
        onRunAppCommand={handleRunAppCommand}
        onRemoveAttachment={(path) =>
          setAttachments((prev) => prev.filter((a) => a.path !== path))
        }
        onToggleSessionsPopover={toggleSessionsPopover}
        onStopSession={() => void handleStopSession()}
        onSubmitPrompt={handleSubmitPrompt}
      />
    </div>
  );
};
