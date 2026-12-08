import React, { useState } from "react";
import type {
  McpServerItem,
  PluginItem,
  QuotaGroup,
  SessionConfig,
  WorkspaceFolderSummary,
} from "../types/agy";
import { IconClose, IconFolder } from "./Icons";

export type UtilityTab = "folders" | "mcp" | "plugins" | "quota";

interface UtilityPopoverProps {
  initialTab?: UtilityTab;
  onClose: () => void;
  selectedFolder: string | null;
  knownFolders: WorkspaceFolderSummary[];
  onSelectFolder: (folderPath: string) => void;
  onBrowseNewFolder: () => void;
  config: SessionConfig;
  onAddExtraDir: () => void;
  onRemoveExtraDir: (dir: string) => void;
  mcpServers: McpServerItem[];
  onRefreshMcp: () => void;
  onToggleMcpServer: (name: string, enable: boolean) => void;
  onAddMcpServer: (name: string, target: string) => void;
  onRemoveMcpServer: (name: string) => void;
  plugins: PluginItem[];
  onRefreshPlugins: () => void;
  onTogglePlugin: (name: string, enable: boolean) => void;
  onInstallPlugin: (target: string) => void;
  onUninstallPlugin: (name: string) => void;
  quotaGroups: QuotaGroup[];
  quotaRawText: string;
  onRefreshQuota: () => void;
  busy: boolean;
}

export const UtilityPopover: React.FC<UtilityPopoverProps> = ({
  initialTab = "folders",
  onClose,
  selectedFolder,
  knownFolders,
  onSelectFolder,
  onBrowseNewFolder,
  config,
  onAddExtraDir,
  onRemoveExtraDir,
  mcpServers,
  onRefreshMcp,
  onToggleMcpServer,
  onAddMcpServer,
  onRemoveMcpServer,
  plugins,
  onRefreshPlugins,
  onTogglePlugin,
  onInstallPlugin,
  onUninstallPlugin,
  quotaGroups,
  quotaRawText,
  onRefreshQuota,
  busy,
}) => {
  const [tab, setTab] = useState<UtilityTab>(initialTab);
  const [mcpName, setMcpName] = useState("");
  const [mcpTarget, setMcpTarget] = useState("");
  const [pluginTarget, setPluginTarget] = useState("");

  return (
    <div className="utility-popover" onClick={(e) => e.stopPropagation()}>
      <div className="utility-tabs">
        <div className="utility-tab-group">
          <button
            type="button"
            className={`utility-tab ${tab === "folders" ? "active" : ""}`}
            onClick={() => setTab("folders")}
          >
            Folders
          </button>
          <button
            type="button"
            className={`utility-tab ${tab === "mcp" ? "active" : ""}`}
            onClick={() => {
              setTab("mcp");
              onRefreshMcp();
            }}
          >
            MCP
          </button>
          <button
            type="button"
            className={`utility-tab ${tab === "plugins" ? "active" : ""}`}
            onClick={() => {
              setTab("plugins");
              onRefreshPlugins();
            }}
          >
            Plugins
          </button>
          <button
            type="button"
            className={`utility-tab ${tab === "quota" ? "active" : ""}`}
            onClick={() => {
              setTab("quota");
              onRefreshQuota();
            }}
          >
            Quota
          </button>
        </div>

        <button
          type="button"
          className="popover-close-btn"
          style={{ marginBottom: 4 }}
          onClick={onClose}
          title="Close"
        >
          <IconClose size={14} />
        </button>
      </div>

      <div className="utility-body">
        {tab === "folders" && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "var(--text-secondary)", fontWeight: 600 }}>
                Primary Workspace Folder
              </span>
              <button type="button" className="subtle-action-btn" onClick={onBrowseNewFolder}>
                + Browse folder…
              </button>
            </div>

            {knownFolders.map((f) => {
              const isCurrent = selectedFolder === f.path;
              return (
                <div
                  key={f.path}
                  className={`session-list-item ${isCurrent ? "selected" : ""}`}
                  onClick={() => onSelectFolder(f.path)}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <span style={{ color: "var(--accent-plum-bright)", display: "inline-flex" }}>
                      <IconFolder size={14} />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, color: "var(--text-bright)" }}>{f.name}</div>
                      <div
                        style={{
                          fontSize: 11,
                          color: "var(--text-muted)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          maxWidth: 280,
                        }}
                      >
                        {f.path}
                      </div>
                    </div>
                  </div>
                  <span className="session-item-age">{f.sessionCount} sessions</span>
                </div>
              );
            })}

            <div
              style={{
                marginTop: 6,
                paddingTop: 8,
                borderTop: "1px solid var(--border-hairline)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                Extra --add-dir folders ({config.addDirs.length})
              </span>
              <button type="button" className="subtle-action-btn" onClick={onAddExtraDir}>
                + Add --add-dir
              </button>
            </div>

            {config.addDirs.map((dir) => (
              <div
                key={dir}
                className="utility-card"
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
              >
                <span style={{ fontSize: 11.5, fontFamily: "var(--font-mono)", wordBreak: "break-all" }}>
                  {dir}
                </span>
                <button
                  type="button"
                  className="subtle-action-btn"
                  onClick={() => onRemoveExtraDir(dir)}
                >
                  Remove
                </button>
              </div>
            ))}
          </>
        )}

        {tab === "mcp" && (
          <>
            <form
              className="utility-card"
              onSubmit={(e) => {
                e.preventDefault();
                if (!mcpName.trim() || !mcpTarget.trim()) return;
                onAddMcpServer(mcpName.trim(), mcpTarget.trim());
                setMcpName("");
                setMcpTarget("");
              }}
            >
              <input
                className="utility-input"
                placeholder="MCP server name"
                value={mcpName}
                onChange={(e) => setMcpName(e.target.value)}
              />
              <input
                className="utility-input"
                placeholder="URL or command"
                value={mcpTarget}
                onChange={(e) => setMcpTarget(e.target.value)}
              />
              <button
                type="submit"
                className="subtle-action-btn"
                disabled={busy || !mcpName.trim() || !mcpTarget.trim()}
              >
                + Add MCP Server
              </button>
            </form>

            {mcpServers.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No MCP servers configured.</div>
            ) : (
              mcpServers.map((srv) => {
                const enabled = srv.status.toLowerCase() === "enabled";
                return (
                  <div key={srv.name} className="utility-card">
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 600 }}>
                      <span>{srv.name}</span>
                      <span style={{ fontSize: 11, color: "var(--accent-plum-bright)" }}>{srv.status}</span>
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", wordBreak: "break-all" }}>
                      {srv.transport} · {srv.target}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="subtle-action-btn"
                        disabled={busy}
                        onClick={() => onToggleMcpServer(srv.name, !enabled)}
                      >
                        {enabled ? "Disable" : "Enable"}
                      </button>
                      <button
                        type="button"
                        className="subtle-action-btn"
                        disabled={busy}
                        onClick={() => onRemoveMcpServer(srv.name)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {tab === "plugins" && (
          <>
            <form
              className="utility-card"
              onSubmit={(e) => {
                e.preventDefault();
                if (!pluginTarget.trim()) return;
                onInstallPlugin(pluginTarget.trim());
                setPluginTarget("");
              }}
            >
              <input
                className="utility-input"
                placeholder="plugin[@marketplace] or path"
                value={pluginTarget}
                onChange={(e) => setPluginTarget(e.target.value)}
              />
              <button
                type="submit"
                className="subtle-action-btn"
                disabled={busy || !pluginTarget.trim()}
              >
                + Install Plugin
              </button>
            </form>

            {plugins.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No plugins installed.</div>
            ) : (
              plugins.map((plg) => {
                const enabled = plg.status.toLowerCase() !== "disabled";
                return (
                  <div key={plg.name} className="utility-card">
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, fontWeight: 600 }}>
                      <span>{plg.name}</span>
                      <span style={{ fontSize: 11, color: "var(--accent-plum-bright)" }}>{plg.status}</span>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="subtle-action-btn"
                        disabled={busy}
                        onClick={() => onTogglePlugin(plg.name, !enabled)}
                      >
                        {enabled ? "Disable" : "Enable"}
                      </button>
                      <button
                        type="button"
                        className="subtle-action-btn"
                        disabled={busy}
                        onClick={() => onUninstallPlugin(plg.name)}
                      >
                        Uninstall
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {tab === "quota" && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Account Quota</span>
              <button type="button" className="subtle-action-btn" disabled={busy} onClick={onRefreshQuota}>
                Refresh
              </button>
            </div>
            {quotaGroups.length > 0 ? (
              quotaGroups.map((g) => (
                <div key={g.name} className="utility-card">
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{g.name}</div>
                  {g.buckets.map((b) => {
                    const pct = Math.max(0, Math.min(100, Math.round(b.remainingFraction * 100)));
                    return (
                      <div key={b.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}>
                          <span>{b.name}</span>
                          <span style={{ color: "var(--accent-plum-bright)" }}>{pct}%</span>
                        </div>
                        <div className="quota-bar">
                          <div className="quota-bar-inner" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            ) : (
              <pre style={{ margin: 0, fontSize: 11.5, fontFamily: "var(--font-mono)", whiteSpace: "pre-wrap" }}>
                {quotaRawText || "Click Refresh to query `agy usage`."}
              </pre>
            )}
          </>
        )}
      </div>
    </div>
  );
};
