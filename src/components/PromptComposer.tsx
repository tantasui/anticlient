import React, { useEffect, useMemo, useRef, useState } from "react";
import type { SkillEntry } from "../lib/tauri";
import {
  buildCatalog,
  filterCatalog,
  findAppCommand,
  parseSlashInput,
  type SlashKind,
} from "../lib/slashCommands";
import type {
  AgentOption,
  ExecutionMode,
  ImageAttachment,
  ModelOption,
  ReasoningEffort,
  SessionConfig,
  SessionStatus,
} from "../types/agy";
import {
  IconArrowUp,
  IconBolt,
  IconClock,
  IconClose,
  IconPlus,
  IconSlashBox,
  IconStop,
} from "./Icons";

interface PromptComposerProps {
  disabledNoFolder: boolean;
  selectedFolderName: string | null;
  sessionsOpen: boolean;
  status: SessionStatus;
  config: SessionConfig;
  onChangeConfig: (updater: (prev: SessionConfig) => SessionConfig) => void;
  models: ModelOption[];
  agents: AgentOption[];
  attachments: ImageAttachment[];
  onPickImages: () => Promise<void>;
  onPasteOrDropFiles: (files: File[]) => Promise<void>;
  onPasteNativeClipboardImage: () => Promise<void>;
  skills: SkillEntry[];
  onRunAppCommand: (name: string, args: string) => Promise<void>;
  onRemoveAttachment: (path: string) => void;
  onToggleSessionsPopover: () => void;
  onStopSession: () => void;
  onSubmitPrompt: (text: string, asRawJson: boolean) => Promise<void>;
}

const EFFORTS: ReasoningEffort[] = ["low", "medium", "high", "xhigh", "max"];

type ModePreset =
  | "default"
  | "auto"
  | "accept-edits"
  | "plan"
  | "skip-permissions";

function currentModePreset(cfg: SessionConfig): ModePreset {
  if (cfg.dangerouslySkipPermissions) return "skip-permissions";
  if (cfg.mode === "accept-edits") return "accept-edits";
  if (cfg.mode === "plan") return "plan";
  if (cfg.mode === "auto") return "auto";
  return "default";
}

export const PromptComposer: React.FC<PromptComposerProps> = ({
  disabledNoFolder,
  selectedFolderName,
  sessionsOpen,
  status,
  config,
  onChangeConfig,
  models,
  agents,
  attachments,
  onPickImages,
  onPasteOrDropFiles,
  onPasteNativeClipboardImage,
  skills,
  onRunAppCommand,
  onRemoveAttachment,
  onToggleSessionsPopover,
  onStopSession,
  onSubmitPrompt,
}) => {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [showFlagsPopover, setShowFlagsPopover] = useState(false);
  const [rawJsonMode, setRawJsonMode] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [menuDismissed, setMenuDismissed] = useState(false);
  const menuListRef = useRef<HTMLDivElement | null>(null);

  const catalog = useMemo(() => buildCatalog(skills), [skills]);

  const menuItems: MenuItem[] = useMemo(() => {
    if (rawJsonMode || disabledNoFolder || !text.startsWith("/") || text.includes("\n")) {
      return [];
    }
    const spaceIdx = text.indexOf(" ");
    if (spaceIdx === -1) {
      return filterCatalog(catalog, text.slice(1))
        .slice(0, 60)
        .map((c) => {
          const runsNow = c.kind === "app" && (!c.args || c.args.startsWith("["));
          return {
            key: `${c.kind}:${c.name}`,
            label: `/${c.name}`,
            argHint: c.args,
            aliasHint: c.aliases?.length ? c.aliases.map((a) => `/${a}`).join(" ") : undefined,
            description: c.description,
            kind: c.kind,
            text: runsNow ? `/${c.name}` : `/${c.name} `,
            submit: runsNow,
          };
        });
    }
    const cmd = findAppCommand(text.slice(1, spaceIdx));
    const argQuery = text.slice(spaceIdx + 1).trim().toLowerCase();
    if (cmd?.name === "model") {
      return models
        .filter(
          (m) =>
            !argQuery ||
            m.slug.toLowerCase().includes(argQuery) ||
            m.label.toLowerCase().includes(argQuery)
        )
        .map((m) => ({
          key: `model:${m.slug}`,
          label: shortModelName(m),
          description: m.slug,
          kind: "app" as const,
          text: `/model ${m.slug}`,
          submit: true,
        }));
    }
    if (cmd?.name === "effort") {
      return EFFORTS.filter((e) => e.startsWith(argQuery)).map((e) => ({
        key: `effort:${e}`,
        label: e,
        description: config.effort === e ? "current" : "",
        kind: "app" as const,
        text: `/effort ${e}`,
        submit: true,
      }));
    }
    return [];
  }, [text, catalog, models, config.effort, rawJsonMode, disabledNoFolder]);

  const menuOpen = menuItems.length > 0 && !menuDismissed;

  useEffect(() => {
    setMenuIndex(0);
  }, [text]);

  useEffect(() => {
    if (!text.startsWith("/")) setMenuDismissed(false);
  }, [text]);

  useEffect(() => {
    const el = menuListRef.current?.querySelector<HTMLElement>(`[data-idx="${menuIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [menuIndex]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isStreaming = status === "STREAMING";
  const canSend =
    !disabledNoFolder &&
    !sending &&
    (text.trim().length > 0 || (!rawJsonMode && attachments.length > 0));

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "Escape") {
        e.preventDefault();
        if (document.activeElement === textareaRef.current) {
          textareaRef.current?.blur();
        } else {
          textareaRef.current?.focus();
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(180, Math.max(38, el.scrollHeight))}px`;
  }, [text]);

  const submitText = async (raw: string) => {
    const trimmed = raw.trim();
    if (disabledNoFolder || sending) return;
    if (!trimmed && (rawJsonMode || attachments.length === 0)) return;

    if (!rawJsonMode) {
      const parsed = parseSlashInput(trimmed);
      const appCmd = parsed ? findAppCommand(parsed.name) : undefined;
      if (parsed && appCmd) {
        if (appCmd.name === "help") {
          setText("/");
          setMenuDismissed(false);
          textareaRef.current?.focus();
          return;
        }
        setText("");
        await onRunAppCommand(appCmd.name, parsed.args);
        return;
      }
    }

    setSending(true);
    try {
      await onSubmitPrompt(trimmed, rawJsonMode);
      setText("");
    } finally {
      setSending(false);
    }
  };

  const handleSend = async () => {
    if (!canSend) return;
    await submitText(text);
  };

  const pickMenuItem = (item: MenuItem) => {
    if (item.submit) {
      void submitText(item.text);
    } else {
      setText(item.text);
      textareaRef.current?.focus();
    }
  };

  // WebKitGTK often hides image-only clipboard contents from the DOM (and may
  // not fire `paste` at all), so Ctrl+V falls back to the native GTK reader.
  const pasteSeenRef = useRef(false);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "v") {
      pasteSeenRef.current = false;
      window.setTimeout(() => {
        if (!pasteSeenRef.current) void onPasteNativeClipboardImage();
      }, 120);
    }
    if (menuOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const dir = e.key === "ArrowDown" ? 1 : -1;
        setMenuIndex((i) => (i + dir + menuItems.length) % menuItems.length);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMenuDismissed(true);
        return;
      }
      const current = menuItems[menuIndex];
      if (e.key === "Tab" && current) {
        e.preventDefault();
        setText(current.text);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && current) {
        e.preventDefault();
        pickMenuItem(current);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    pasteSeenRef.current = true;
    const items = e.clipboardData?.items;
    const hasText = (e.clipboardData?.getData("text/plain") ?? "") !== "";
    if (!items || items.length === 0) {
      if (!hasText) {
        e.preventDefault();
        void onPasteNativeClipboardImage();
      }
      return;
    }
    const files: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (it && it.type.startsWith("image/")) {
        const f = it.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void onPasteOrDropFiles(files);
    } else if (!hasText) {
      e.preventDefault();
      void onPasteNativeClipboardImage();
    }
  };

  const applyModePreset = (preset: ModePreset) => {
    onChangeConfig((prev) => {
      if (preset === "skip-permissions") {
        return { ...prev, dangerouslySkipPermissions: true };
      }
      const nextMode: ExecutionMode | null =
        preset === "default" ? null : preset;
      return { ...prev, mode: nextMode, dangerouslySkipPermissions: false };
    });
  };

  return (
    <footer className="composer-area" onClick={(e) => e.stopPropagation()}>
      <div className="composer-box">
        {showFlagsPopover && (
          <div className="flags-popover" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: "var(--text-bright)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <span>Session CLI Options</span>
              <button
                type="button"
                className="popover-close-btn"
                onClick={() => setShowFlagsPopover(false)}
                title="Close options"
              >
                <IconClose size={13} />
              </button>
            </div>

            <label className="flag-toggle-row">
              <span>Terminal sandbox (--sandbox)</span>
              <input
                type="checkbox"
                checked={config.sandbox}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, sandbox: e.target.checked }))
                }
              />
            </label>

            <label className="flag-toggle-row">
              <span>Continue most recent (--continue)</span>
              <input
                type="checkbox"
                checked={config.continueSession}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    continueSession: e.target.checked,
                    conversation: e.target.checked ? null : p.conversation,
                  }))
                }
              />
            </label>

            <label className="flag-toggle-row">
              <span>Create new project (--new-project)</span>
              <input
                type="checkbox"
                checked={config.newProject}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, newProject: e.target.checked }))
                }
              />
            </label>

            <label className="flag-toggle-row">
              <span>Disable slash commands</span>
              <input
                type="checkbox"
                checked={config.disableSlashCommands}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    disableSlashCommands: e.target.checked,
                  }))
                }
              />
            </label>

            {agents.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Agent (--agent)</span>
                <select
                  className="utility-input"
                  value={config.agent ?? ""}
                  onChange={(e) =>
                    onChangeConfig((p) => ({ ...p, agent: e.target.value || null }))
                  }
                >
                  <option value="">Default agent</option>
                  {agents.map((a) => (
                    <option key={a.slug} value={a.slug}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Project (--project)</span>
              <input
                className="utility-input"
                placeholder="Optional project ID or name"
                value={config.project ?? ""}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, project: e.target.value || null }))
                }
              />
            </div>

            {isStreaming && (
              <label className="flag-toggle-row">
                <span>Send raw NDJSON to stdin</span>
                <input
                  type="checkbox"
                  checked={rawJsonMode}
                  onChange={(e) => setRawJsonMode(e.target.checked)}
                />
              </label>
            )}
          </div>
        )}

        {menuOpen && (
          <div className="slash-menu" ref={menuListRef} role="listbox">
            {menuItems.map((item, idx) => {
              const prevKind = idx > 0 ? menuItems[idx - 1].kind : null;
              const showGroup = !text.includes(" ") && item.kind !== prevKind;
              return (
                <React.Fragment key={item.key}>
                  {showGroup && <div className="slash-menu-group">{GROUP_LABEL[item.kind]}</div>}
                  <div
                    data-idx={idx}
                    role="option"
                    aria-selected={idx === menuIndex}
                    className={`slash-menu-item ${idx === menuIndex ? "active" : ""}`}
                    onMouseEnter={() => setMenuIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickMenuItem(item);
                    }}
                  >
                    <span className="slash-menu-name">
                      {item.label}
                      {item.argHint && <span className="slash-menu-args"> {item.argHint}</span>}
                    </span>
                    <span className="slash-menu-desc">
                      {item.description}
                      {item.aliasHint && <span className="slash-menu-alias"> · {item.aliasHint}</span>}
                    </span>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        )}

        {attachments.length > 0 && (
          <div className="composer-att-strip">
            {attachments.map((att) => (
              <div key={att.path} className="composer-att-chip" title={att.path}>
                <img src={att.dataUrl} alt={att.name} />
                <span>{att.name}</span>
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.path)}
                  title="Remove image"
                >
                  <IconClose size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        <textarea
          ref={textareaRef}
          className="composer-textarea"
          rows={1}
          disabled={disabledNoFolder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={
            disabledNoFolder
              ? "Select a workspace folder above to begin…"
              : rawJsonMode
                ? '{"event":"user","message":{"content":"..."}}'
                : `Ask in ${selectedFolderName ?? "folder"} · / for commands · ctrl esc to focus`
          }
        />

        <div className="composer-bottom-row">
          <div className="composer-left-controls">
            <button
              type="button"
              className="composer-tool-btn"
              disabled={disabledNoFolder}
              onClick={() => void onPickImages()}
              title="Attach reference image (or paste with Ctrl+V / drag & drop)"
            >
              <IconPlus size={16} />
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: "none" }}
              onChange={(e) => {
                const list = e.target.files;
                if (list && list.length > 0) {
                  void onPasteOrDropFiles(Array.from(list));
                }
                e.target.value = "";
              }}
            />

            <button
              type="button"
              className={`composer-tool-btn ${showFlagsPopover ? "active" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                setShowFlagsPopover((v) => !v);
              }}
              title="Session CLI flags & options"
            >
              <IconSlashBox size={15} />
            </button>

            <button
              type="button"
              className={`composer-tool-btn ${sessionsOpen ? "active" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                setShowFlagsPopover(false);
                onToggleSessionsPopover();
              }}
              title="Browse sessions in this folder"
            >
              <IconClock size={15} />
            </button>

            <div className="model-pill-wrap" title="Model & reasoning effort">
              <select
                className="model-pill-select"
                value={config.model ?? ""}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, model: e.target.value || null }))
                }
              >
                <option value="">Default Model</option>
                {models.map((m) => (
                  <option key={m.slug} value={m.slug}>
                    {shortModelName(m)}
                  </option>
                ))}
              </select>

              <select
                className="effort-pill-select"
                value={config.effort ?? ""}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    effort: (e.target.value || null) as ReasoningEffort | null,
                  }))
                }
                title="Reasoning effort (--effort)"
              >
                <option value="">Auto</option>
                {EFFORTS.map((ef) => (
                  <option key={ef} value={ef}>
                    {capitalize(ef)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="composer-right-controls">
            <label className="mode-selector-wrap" title="Execution mode (--mode)">
              <IconBolt size={13} />
              <select
                className="mode-select"
                value={currentModePreset(config)}
                onChange={(e) => applyModePreset(e.target.value as ModePreset)}
              >
                <option value="default">Auto</option>
                <option value="auto">Auto (pinned)</option>
                <option value="accept-edits">Accept edits</option>
                <option value="plan">Plan</option>
                <option value="skip-permissions">Skip perms</option>
              </select>
            </label>

            {isStreaming && !canSend ? (
              <button
                type="button"
                className="plum-send-btn plum-stop-btn"
                onClick={onStopSession}
                title="Stop active session"
              >
                <IconStop size={11} />
              </button>
            ) : (
              <>
                {isStreaming && (
                  <button
                    type="button"
                    className="composer-tool-btn"
                    style={{ color: "var(--danger)" }}
                    onClick={onStopSession}
                    title="Stop active session"
                  >
                    <IconStop size={11} />
                  </button>
                )}
                <button
                  type="button"
                  className="plum-send-btn"
                  disabled={!canSend}
                  onClick={() => void handleSend()}
                  title="Send prompt (Enter)"
                >
                  <IconArrowUp size={15} />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
};

interface MenuItem {
  key: string;
  label: string;
  argHint?: string;
  aliasHint?: string;
  description: string;
  kind: SlashKind;
  /** Text placed in the composer when picked. */
  text: string;
  /** Run immediately when picked instead of waiting for arguments. */
  submit: boolean;
}

const GROUP_LABEL: Record<SlashKind, string> = {
  app: "App",
  agent: "Agent workflows",
  skill: "Skills",
};

function shortModelName(m: ModelOption): string {
  const idx = m.label.lastIndexOf(" (");
  if (idx > 0 && m.label.endsWith(`(${m.slug})`)) {
    return m.label.slice(0, idx);
  }
  return m.label;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
