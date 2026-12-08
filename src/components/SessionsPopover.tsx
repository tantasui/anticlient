import React, { useMemo, useState } from "react";
import { formatRelativeAge } from "../lib/tauri";
import type { FolderSessionItem } from "../types/agy";
import { IconClose, IconFolder, IconSearch } from "./Icons";

interface SessionsPopoverProps {
  selectedFolder: string | null;
  onChooseFolder: () => void;
  onClose: () => void;
  sessions: FolderSessionItem[];
  activeConversationId: string | null;
  onSelectSession: (session: FolderSessionItem) => void;
  onRefresh: () => void;
  onCompact: () => void;
  onClean: () => void;
  busy: boolean;
}

export const SessionsPopover: React.FC<SessionsPopoverProps> = ({
  selectedFolder,
  onChooseFolder,
  onClose,
  sessions,
  activeConversationId,
  onSelectSession,
  onRefresh,
  onCompact,
  onClean,
  busy,
}) => {
  const [query, setQuery] = useState("");
  const [showAllFolders, setShowAllFolders] = useState(false);

  const filteredSessions = useMemo(() => {
    const normFolder = selectedFolder ? normalizePath(selectedFolder) : null;

    return sessions.filter((s) => {
      if (normFolder && !showAllFolders) {
        const belongsToFolder = s.workspacePaths.some(
          (wp) => normalizePath(wp) === normFolder
        );
        if (!belongsToFolder) return false;
      }

      const q = query.trim().toLowerCase();
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.preview.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
      );
    });
  }, [sessions, selectedFolder, showAllFolders, query]);

  const folderLabel = selectedFolder
    ? selectedFolder.split("/").filter(Boolean).pop() || selectedFolder
    : "No folder selected";

  return (
    <div className="sessions-popover" onClick={(e) => e.stopPropagation()}>
      {/* Top Folder Scope + Close Button (No Cloud Tab) */}
      <div className="popover-top-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <button
            type="button"
            className="subtle-action-btn"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              maxWidth: 215,
            }}
            onClick={onChooseFolder}
            title={selectedFolder ?? "Select workspace folder"}
          >
            <IconFolder size={13} />
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {folderLabel}
            </span>
            <span style={{ opacity: 0.6 }}>▾</span>
          </button>

          {selectedFolder && (
            <button
              type="button"
              className="subtle-action-btn"
              onClick={() => setShowAllFolders((v) => !v)}
            >
              {showAllFolders ? "This folder" : "All folders"}
            </button>
          )}
        </div>

        <button
          type="button"
          className="popover-close-btn"
          onClick={onClose}
          title="Close sessions list"
        >
          <IconClose size={14} />
        </button>
      </div>

      {/* Search Sessions Input */}
      <div className="popover-search">
        <IconSearch size={13} />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            selectedFolder && !showAllFolders
              ? `Search sessions in ${folderLabel}...`
              : "Search sessions..."
          }
        />
      </div>

      {/* Session List */}
      <div className="sessions-list">
        {!selectedFolder && !showAllFolders ? (
          <div
            style={{
              padding: "18px 10px",
              textAlign: "center",
              color: "var(--text-muted)",
              fontSize: 12.5,
            }}
          >
            Select a folder first to view its sessions.
          </div>
        ) : filteredSessions.length === 0 ? (
          <div
            style={{
              padding: "18px 10px",
              textAlign: "center",
              color: "var(--text-muted)",
              fontSize: 12.5,
            }}
          >
            {query
              ? "No matching sessions"
              : `No saved sessions in ${folderLabel} yet`}
          </div>
        ) : (
          filteredSessions.map((session) => {
            const isSelected = activeConversationId === session.id;
            return (
              <div
                key={session.id}
                className={`session-list-item ${isSelected ? "selected" : ""}`}
                onClick={() => onSelectSession(session)}
                title={session.preview || session.title}
              >
                <span className="session-item-title">{session.title}</span>
                <span className="session-item-age">
                  {formatRelativeAge(session.lastModified)}
                </span>
              </div>
            );
          })
        )}
      </div>

      <div className="popover-footer">
        <span>
          {filteredSessions.length}{" "}
          {filteredSessions.length === 1 ? "session" : "sessions"}
        </span>
        <div style={{ display: "flex", gap: 5 }}>
          <button
            type="button"
            className="subtle-action-btn"
            disabled={busy}
            onClick={onRefresh}
          >
            Refresh
          </button>
          <button
            type="button"
            className="subtle-action-btn"
            disabled={busy}
            onClick={onCompact}
          >
            Compact
          </button>
          <button
            type="button"
            className="subtle-action-btn"
            disabled={busy}
            onClick={onClean}
          >
            Clean
          </button>
        </div>
      </div>
    </div>
  );
};

function normalizePath(p: string): string {
  return p.replace(/^file:\/\//, "").replace(/\/+$/, "");
}
