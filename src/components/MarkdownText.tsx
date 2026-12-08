import React, { useState } from "react";
import { copyTextToClipboard } from "../lib/tauri";
import { IconCheck, IconCopy } from "./Icons";

/**
 * Lightweight, safe React Markdown renderer for agent prose.
 * Renders every fenced block (` ```...``` `) in a dedicated Copyable Block Card
 * with a header bar and a top-right `Copy` button.
 */
export const MarkdownText: React.FC<{ text: string }> = ({ text }) => {
  const blocks = splitCodeFences(text);

  return (
    <div className="md-prose">
      {blocks.map((block, idx) => {
        if (block.kind === "code") {
          return (
            <CopyableCodeBlock
              key={idx}
              language={block.lang}
              content={block.content}
            />
          );
        }
        return <ProseChunk key={idx} text={block.content} />;
      })}
    </div>
  );
};

const CopyableCodeBlock: React.FC<{ language: string; content: string }> = ({
  language,
  content,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await copyTextToClipboard(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="copyable-block">
      <div className="copyable-block-header">
        <span className="copyable-block-lang">
          {language || "copyable"}
        </span>
        <button
          type="button"
          className={`copyable-btn ${copied ? "copied" : ""}`}
          onClick={() => void handleCopy()}
          title="Copy block contents"
        >
          {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="copyable-block-pre">{content}</pre>
    </div>
  );
};

interface Segment {
  kind: "prose" | "code";
  lang: string;
  content: string;
}

function splitCodeFences(raw: string): Segment[] {
  const parts: Segment[] = [];
  const regex = /```([^\n`]*)\n([\s\S]*?)```/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null = regex.exec(raw);

  while (match !== null) {
    if (match.index > lastIdx) {
      parts.push({
        kind: "prose",
        lang: "",
        content: raw.slice(lastIdx, match.index),
      });
    }
    parts.push({
      kind: "code",
      lang: (match[1] || "").trim(),
      content: match[2].replace(/\n$/, ""),
    });
    lastIdx = regex.lastIndex;
    match = regex.exec(raw);
  }

  if (lastIdx < raw.length) {
    parts.push({ kind: "prose", lang: "", content: raw.slice(lastIdx) });
  }

  return parts;
}

const ProseChunk: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      elements.push(
        <ul key={`ul-${i}`}>
          {items.map((item, k) => (
            <li key={k}>{renderInlineSpans(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      elements.push(
        <ol key={`ol-${i}`}>
          {items.map((item, k) => (
            <li key={k}>{renderInlineSpans(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      elements.push(
        <p key={`h-${i}`} style={{ fontWeight: 600, color: "var(--text-bright)" }}>
          {renderInlineSpans(headingMatch[2])}
        </p>
      );
      i += 1;
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^#{1,4}\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    elements.push(<p key={`p-${i}`}>{renderInlineSpans(paraLines.join("\n"))}</p>);
  }

  return <>{elements}</>;
};

function renderInlineSpans(text: string): React.ReactNode[] {
  // Tokenize `inline code`, **bold**, and [label](url) links
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return tokens.map((tok, idx) => {
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length >= 2) {
      return (
        <code key={idx} className="md-inline-code">
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length >= 4) {
      return <strong key={idx}>{renderInlineSpans(tok.slice(2, -2))}</strong>;
    }
    const linkMatch = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      return (
        <code key={idx} className="md-inline-code" title={linkMatch[2]}>
          {linkMatch[1]}
        </code>
      );
    }
    return <React.Fragment key={idx}>{tok}</React.Fragment>;
  });
}
