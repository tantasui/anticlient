import React, { useEffect, useMemo, useRef, useState } from "react";
import { formatRelativeAge } from "../lib/tauri";
import type {
  FeedItem,
  FolderSessionItem,
  ImageAttachment,
  PermissionPromptEvent,
  SessionStatus,
  WorkspaceFolderSummary,
} from "../types/agy";
import { IconFolder, IconPlus, IconSparkAsterisk } from "./Icons";
import { MarkdownText } from "./MarkdownText";

interface EventStreamProps {
  items: FeedItem[];
  status: SessionStatus;
  selectedFolder: string | null;
  knownFolders: WorkspaceFolderSummary[];
  folderSessions: FolderSessionItem[];
  onSelectFolder: (folderPath: string) => void;
  onBrowseFolder: () => void;
  onSelectSession: (session: FolderSessionItem) => void;
  onApprovePermission: (
    itemId: string,
    request: PermissionPromptEvent,
    approved: boolean
  ) => void;
  onEnableSkipPermissions: () => void;
  idleSummaryNote: string | null;
}

export const EventStream: React.FC<EventStreamProps> = ({
  items,
  status,
  selectedFolder,
  knownFolders,
  folderSessions,
  onSelectFolder,
  onBrowseFolder,
  onSelectSession,
  onApprovePermission,
  onEnableSkipPermissions,
  idleSummaryNote,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [previewImage, setPreviewImage] = useState<ImageAttachment | null>(null);

  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [items, autoScroll]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAutoScroll(distance < 52);
  };

  const folderBasename = useMemo(() => {
    if (!selectedFolder) return "";
    return selectedFolder.split("/").filter(Boolean).pop() || selectedFolder;
  }, [selectedFolder]);

  return (
    <section className="timeline-viewport">
      <div className="timeline-scroll" ref={scrollRef} onScroll={handleScroll}>
        {!selectedFolder ? (
          <div
            style={{
              maxWidth: 540,
              margin: "10vh auto 0",
              display: "flex",
              flexDirection: "column",
              gap: 16,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ color: "var(--accent-plum)", display: "inline-flex" }}>
                <IconSparkAsterisk size={20} />
              </span>
              <div>
                <div style={{ fontSize: 16, fontWeight: 600, color: "var(--text-bright)" }}>
                  Select a workspace folder
                </div>
                <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                  Sessions are scoped to a folder. Pick a folder below to view and resume its sessions.
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onBrowseFolder}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                padding: "10px 14px",
                borderRadius: 9,
                border: "1px solid var(--accent-plum)",
                background: "var(--accent-plum-soft)",
                color: "var(--text-bright)",
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              <IconPlus size={15} />
              <span>Open Folder…</span>
            </button>

            {knownFolders.length > 0 && (
              <div
                style={{
                  background: "var(--bg-subheader)",
                  border: "1px solid var(--border-hairline)",
                  borderRadius: 10,
                  padding: 8,
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                }}
              >
                <div
                  style={{
                    padding: "4px 8px 6px",
                    fontSize: 11,
                    fontWeight: 600,
                    color: "var(--text-muted)",
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                  }}
                >
                  Recent Workspace Folders
                </div>
                {knownFolders.map((folder) => (
                  <div
                    key={folder.path}
                    className="session-list-item"
                    onClick={() => onSelectFolder(folder.path)}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        minWidth: 0,
                      }}
                    >
                      <span style={{ color: "var(--accent-plum-bright)", display: "inline-flex" }}>
                        <IconFolder size={15} />
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, color: "var(--text-bright)", fontWeight: 500 }}>
                          {folder.name}
                        </div>
                        <div
                          style={{
                            fontSize: 11.5,
                            color: "var(--text-muted)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            maxWidth: 360,
                          }}
                        >
                          {folder.path}
                        </div>
                      </div>
                    </div>
                    <span className="session-item-age">
                      {folder.sessionCount}{" "}
                      {folder.sessionCount === 1 ? "session" : "sessions"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : items.length === 0 ? (
          <div
            style={{
              maxWidth: 560,
              margin: "9vh auto 0",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                <span style={{ color: "var(--accent-plum-bright)", display: "inline-flex" }}>
                  <IconFolder size={18} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15.5, fontWeight: 600, color: "var(--text-bright)" }}>
                    {folderBasename}
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: "var(--text-muted)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {selectedFolder}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="subtle-action-btn"
                onClick={onBrowseFolder}
              >
                Switch folder…
              </button>
            </div>

            {folderSessions.length > 0 ? (
              <div
                style={{
                  background: "var(--bg-subheader)",
                  border: "1px solid var(--border-hairline)",
                  borderRadius: 10,
                  padding: 8,
                  display: "flex",
                  flexDirection: "column",
                  gap: 2,
                }}
              >
                <div
                  style={{
                    padding: "4px 10px 6px",
                    fontSize: 11.5,
                    fontWeight: 500,
                    color: "var(--text-muted)",
                    display: "flex",
                    justifyContent: "space-between",
                  }}
                >
                  <span>Sessions in {folderBasename}</span>
                  <span>{folderSessions.length}</span>
                </div>
                {folderSessions.map((s) => (
                  <div
                    key={s.id}
                    className="session-list-item"
                    onClick={() => onSelectSession(s)}
                  >
                    <span className="session-item-title">{s.title}</span>
                    <span className="session-item-age">
                      {formatRelativeAge(s.lastModified)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div
                style={{
                  padding: "22px 16px",
                  borderRadius: 10,
                  border: "1px solid var(--border-hairline)",
                  background: "var(--bg-subheader)",
                  color: "var(--text-muted)",
                  fontSize: 12.5,
                  textAlign: "center",
                }}
              >
                No previous sessions in{" "}
                <strong style={{ color: "var(--text-secondary)" }}>
                  {folderBasename}
                </strong>
                . Send a prompt below to start the first session in this folder.
              </div>
            )}
          </div>
        ) : (
          <div className="timeline-container">
            {items.map((item) => (
              <TimelineRow
                key={item.id}
                item={item}
                onApprovePermission={onApprovePermission}
                onEnableSkipPermissions={onEnableSkipPermissions}
                onPreviewImage={setPreviewImage}
              />
            ))}

            {status === "STREAMING" && (
              <div className="timeline-node">
                <span className="timeline-dot pulse" />
                <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                  Working…
                </div>
              </div>
            )}

            {idleSummaryNote && status !== "STREAMING" && (
              <div className="session-idle-note">{idleSummaryNote}</div>
            )}
          </div>
        )}
      </div>

      {!autoScroll && items.length > 0 && (
        <button
          type="button"
          className="jump-bottom-btn"
          onClick={() => {
            if (scrollRef.current) {
              scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
              setAutoScroll(true);
            }
          }}
        >
          ↓ Latest
        </button>
      )}

      {previewImage && (
        <div
          className="lightbox-backdrop"
          onClick={() => setPreviewImage(null)}
          title="Click anywhere to close"
        >
          <img
            src={previewImage.dataUrl}
            alt={previewImage.name}
            className="lightbox-img"
          />
        </div>
      )}
    </section>
  );
};

const TimelineRow: React.FC<{
  item: FeedItem;
  onApprovePermission: (
    itemId: string,
    request: PermissionPromptEvent,
    approved: boolean
  ) => void;
  onEnableSkipPermissions: () => void;
  onPreviewImage: (att: ImageAttachment) => void;
}> = ({ item, onApprovePermission, onEnableSkipPermissions, onPreviewImage }) => {
  switch (item.type) {
    case "user":
      return (
        <div className="user-prompt-block">
          <span className="row-timestamp">{item.timestamp}</span>
          <div className="user-prompt-box">
            {item.attachments && item.attachments.length > 0 && (
              <div className="attached-thumbs-row">
                {item.attachments.map((att) => (
                  <img
                    key={att.path}
                    src={att.dataUrl}
                    alt={att.name}
                    title={`${att.name} — Click to enlarge`}
                    className="timeline-image-thumb"
                    onClick={() => onPreviewImage(att)}
                  />
                ))}
              </div>
            )}
            {item.content && <div>{item.content}</div>}
          </div>
        </div>
      );

    case "thinking":
      return (
        <div className="timeline-node">
          <span className="timeline-dot" />
          <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>Thinking</div>
        </div>
      );

    case "tool":
      return <ToolTimelineNode item={item} />;

    case "agent_text":
      return (
        <div className="timeline-node">
          <span
            className={`timeline-dot ${item.state === "ACTIVE" ? "pulse" : "agent"}`}
          />
          <div className="agent-header-row">
            <span className="row-timestamp">{item.timestamp}</span>
          </div>
          <MarkdownText text={item.text} />
        </div>
      );

    case "permission":
      return (
        <div className="timeline-node">
          <span className="timeline-dot pulse" />
          <div className="permission-inline">
            <div style={{ fontWeight: 600, fontSize: 12.5 }}>
              Approval requested: {item.request.tool_name || "tool"}
            </div>
            {item.request.description && (
              <div style={{ fontSize: 12 }}>{item.request.description}</div>
            )}
            {item.request.parameters !== undefined && (
              <pre className="tool-expanded-json">
                {JSON.stringify(item.request.parameters, null, 2)}
              </pre>
            )}
            {item.decision ? (
              <div style={{ fontSize: 11.5 }}>Decision sent: {item.decision}</div>
            ) : (
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="subtle-action-btn"
                  style={{ borderColor: "var(--dot-green)", color: "var(--dot-green)" }}
                  onClick={() => onApprovePermission(item.id, item.request, true)}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="subtle-action-btn"
                  style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
                  onClick={() => onApprovePermission(item.id, item.request, false)}
                >
                  Deny
                </button>
              </div>
            )}
          </div>
        </div>
      );

    case "stderr":
      return (
        <div className="timeline-node">
          <span className="timeline-dot red" />
          <div className="stderr-inline">
            <div>{item.line}</div>
            {item.isPermissionNotice && (
              <div
                style={{
                  marginTop: 6,
                  paddingTop: 6,
                  borderTop: "1px solid var(--danger-border)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  fontFamily: "var(--font-sans)",
                }}
              >
                <span>Tool action required permission in headless mode.</span>
                <button
                  type="button"
                  className="subtle-action-btn"
                  onClick={onEnableSkipPermissions}
                >
                  Switch mode to Skip permissions
                </button>
              </div>
            )}
          </div>
        </div>
      );

    case "result":
      if (item.data.status !== "SUCCESS" && item.data.error) {
        return (
          <div className="timeline-node">
            <span className="timeline-dot red" />
            <div className="stderr-inline">{item.data.error}</div>
          </div>
        );
      }
      return null;

    case "init":
    case "exited":
      return null;

    case "log":
      return (
        <div className="timeline-node">
          <span className="timeline-dot" />
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{item.line}</div>
        </div>
      );

    case "raw":
      return <RawJsonTimelineNode item={item} />;
  }
};

const ToolTimelineNode: React.FC<{
  item: Extract<FeedItem, { type: "tool" }>;
}> = ({ item }) => {
  const [expanded, setExpanded] = useState(Boolean(item.toolInfo?.error));
  const hasError = Boolean(item.toolInfo?.error);

  const { verb, target, lineCount, previewLine } = deriveToolSummary(item);

  return (
    <div className="timeline-node">
      <span
        className={`timeline-dot ${
          hasError ? "red" : item.state === "ACTIVE" ? "pulse" : "green"
        }`}
      />
      <div className="tool-step-head" onClick={() => setExpanded((v) => !v)}>
        <div className="tool-step-title">
          <span className="tool-verb">{verb}</span>
          {target && <span className="tool-target">{target}</span>}
        </div>
        {typeof item.durationSeconds === "number" && (
          <span className="row-timestamp">{item.durationSeconds.toFixed(2)}s</span>
        )}
      </div>

      {lineCount && <div className="tool-subline">{lineCount}</div>}

      {previewLine && !expanded && (
        <div
          className="tool-preview-box"
          onClick={() => setExpanded(true)}
          style={{ cursor: "pointer" }}
        >
          {previewLine}
        </div>
      )}

      {expanded && (
        <div className="tool-expanded-json">
          {item.toolInfo?.parameters !== undefined && (
            <div style={{ marginBottom: 8 }}>
              <div style={{ color: "var(--text-muted)", marginBottom: 3 }}>parameters:</div>
              {JSON.stringify(item.toolInfo.parameters, null, 2)}
            </div>
          )}
          {item.toolInfo?.output !== undefined && (
            <div>
              <div style={{ color: "var(--text-muted)", marginBottom: 3 }}>output:</div>
              {typeof item.toolInfo.output === "string"
                ? item.toolInfo.output
                : JSON.stringify(item.toolInfo.output, null, 2)}
            </div>
          )}
          {item.toolInfo?.error && (
            <div style={{ color: "var(--danger)", marginTop: 6 }}>
              {JSON.stringify(item.toolInfo.error, null, 2)}
            </div>
          )}
          {!item.toolInfo && item.rawStep !== undefined && (
            <div>{JSON.stringify(item.rawStep, null, 2)}</div>
          )}
        </div>
      )}
    </div>
  );
};

const RawJsonTimelineNode: React.FC<{
  item: Extract<FeedItem, { type: "raw" }>;
}> = ({ item }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="timeline-node">
      <span className="timeline-dot" />
      <div
        style={{ fontSize: 12, color: "var(--text-muted)", cursor: "pointer" }}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? "▾" : "▸"} {item.label}
      </div>
      {open && (
        <pre className="tool-expanded-json">
          {JSON.stringify(item.payload, null, 2)}
        </pre>
      )}
    </div>
  );
};

function deriveToolSummary(item: Extract<FeedItem, { type: "tool" }>): {
  verb: string;
  target: string;
  lineCount: string | null;
  previewLine: string | null;
} {
  if (item.target !== undefined) {
    return {
      verb: item.toolName,
      target: item.target,
      lineCount: item.lineCountLabel ?? null,
      previewLine: item.previewLine ?? null,
    };
  }

  const rawName = item.toolInfo?.name || item.toolName;
  const params =
    typeof item.toolInfo?.parameters === "object" && item.toolInfo?.parameters !== null
      ? (item.toolInfo.parameters as Record<string, unknown>)
      : {};

  const pickBase = (val: unknown): string => {
    if (typeof val !== "string") return "";
    const parts = val.split("/").filter(Boolean);
    return parts[parts.length - 1] || val;
  };

  if (rawName === "read_file" || rawName === "view_file") {
    return {
      verb: "Read",
      target: pickBase(params.Path ?? params.AbsolutePath),
      lineCount: null,
      previewLine: null,
    };
  }

  if (rawName === "write_file" || rawName === "write_to_file") {
    const content =
      typeof params.Content === "string"
        ? params.Content
        : typeof params.CodeContent === "string"
          ? params.CodeContent
          : "";
    const lines = content ? content.split(/\r?\n/) : [];
    const firstNonEmpty = lines.find((l) => l.trim().length > 0) ?? null;
    return {
      verb: "Write",
      target: pickBase(params.Path ?? params.TargetFile),
      lineCount:
        lines.length > 0
          ? `${lines.length} ${lines.length === 1 ? "line" : "lines"}`
          : null,
      previewLine: firstNonEmpty ? firstNonEmpty.slice(0, 110) : null,
    };
  }

  if (
    rawName === "edit_file" ||
    rawName === "replace_file_content" ||
    rawName === "multi_replace_file_content"
  ) {
    return {
      verb: "Edit",
      target: pickBase(params.Path ?? params.TargetFile),
      lineCount: null,
      previewLine: null,
    };
  }

  if (rawName === "run_command") {
    const cmd = typeof params.CommandLine === "string" ? params.CommandLine : "";
    return {
      verb: "Bash",
      target: cmd.split(/\r?\n/)[0]?.slice(0, 72) ?? "",
      lineCount: null,
      previewLine: null,
    };
  }

  return {
    verb: rawName,
    target: "",
    lineCount: null,
    previewLine: null,
  };
}
