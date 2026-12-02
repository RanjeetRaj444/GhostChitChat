// Lightweight Markdown-like rich text: **bold**, *italic*, __underline__,
// ~~strike~~, `code`, ```code block```, "> quote", "- bullet", "1. numbered",
// and [label](url) links. Parsed by hand (no markdown lib) so it stays in
// lockstep with the existing mention/search highlighting, which must apply
// inside formatted spans too (e.g. a bolded @mention).

export const MARKS = {
  bold: { open: "**", close: "**", label: "Bold" },
  italic: { open: "*", close: "*", label: "Italic" },
  underline: { open: "__", close: "__", label: "Underline" },
  strike: { open: "~~", close: "~~", label: "Strikethrough" },
  code: { open: "`", close: "`", label: "Code" },
};

export function wrapSelection(value, start, end, mark) {
  const { open, close } = mark;
  const before = value.slice(0, start);
  const selected = value.slice(start, end);
  const after = value.slice(end);
  const text = `${before}${open}${selected}${close}${after}`;
  return selected
    ? {
        text,
        selectionStart: start + open.length,
        selectionEnd: start + open.length + selected.length,
      }
    : {
        text,
        selectionStart: start + open.length,
        selectionEnd: start + open.length,
      };
}

// Applies a per-line prefix (bullet / numbered / quote) to every line that
// touches the current selection, toggling it off if already present.
export function toggleLinePrefix(value, start, end, prefixFor) {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const nextBreak = value.indexOf("\n", end);
  const blockEnd = nextBreak === -1 ? value.length : nextBreak;
  const block = value.slice(lineStart, blockEnd);
  const lines = block.split("\n");
  const newLines = lines.map((line, i) => prefixFor(line, i));
  const newBlock = newLines.join("\n");
  const text = value.slice(0, lineStart) + newBlock + value.slice(blockEnd);
  return {
    text,
    selectionStart: lineStart,
    selectionEnd: lineStart + newBlock.length,
  };
}

export function bulletPrefixFor(line) {
  return /^\s*[-*]\s+/.test(line) ? line.replace(/^(\s*)[-*]\s+/, "$1") : `- ${line}`;
}

export function numberedPrefixFor(line, i) {
  return /^\s*\d+\.\s+/.test(line)
    ? line.replace(/^(\s*)\d+\.\s+/, "$1")
    : `${i + 1}. ${line}`;
}

export function quotePrefixFor(line) {
  return /^>\s?/.test(line) ? line.replace(/^>\s?/, "") : `> ${line}`;
}

export function insertLink(value, start, end) {
  const before = value.slice(0, start);
  const selected = value.slice(start, end) || "link text";
  const after = value.slice(end);
  const insertedPrefix = `[${selected}](`;
  const text = `${before}${insertedPrefix}url)${after}`;
  const urlStart = before.length + insertedPrefix.length;
  return {
    text,
    selectionStart: urlStart,
    selectionEnd: urlStart + 3, // selects the "url" placeholder
  };
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function applyHighlights(text, mentions, searchQuery) {
  if (typeof text !== "string" || !text) return text;

  const mentionUsernames = mentions.map((m) => m.username).filter(Boolean);
  const patterns = [];
  if (mentionUsernames.length > 0) {
    patterns.push(`@(?:${mentionUsernames.map(escapeRegExp).join("|")})\\b`);
  }
  if (searchQuery) {
    patterns.push(escapeRegExp(searchQuery));
  }
  if (patterns.length === 0) return text;

  const parts = text.split(new RegExp(`(${patterns.join("|")})`, "gi"));
  const mentionSet = new Set(mentionUsernames.map((u) => u.toLowerCase()));

  return parts.map((part, i) => {
    if (part.startsWith("@") && mentionSet.has(part.slice(1).toLowerCase())) {
      return (
        <span
          key={i}
          className="font-bold text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/30 rounded px-1"
        >
          {part}
        </span>
      );
    }
    if (searchQuery && part.toLowerCase() === searchQuery.toLowerCase()) {
      return (
        <mark
          key={i}
          className="bg-yellow-200 dark:bg-yellow-800/60 rounded-sm text-inherit px-0.5"
        >
          {part}
        </mark>
      );
    }
    return part;
  });
}

const INLINE_RE =
  /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\n]+\))/g;

function renderInline(text, mentions, searchQuery) {
  if (!text) return null;
  const parts = text.split(INLINE_RE).filter((p) => p !== undefined && p !== "");

  return parts.map((part, i) => {
    if (/^`[^`]+`$/.test(part)) {
      return (
        <code
          key={i}
          className="px-1 py-0.5 rounded bg-black/10 dark:bg-white/10 text-[0.85em] font-mono"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (/^\*\*[^*]+\*\*$/.test(part)) {
      return <strong key={i}>{applyHighlights(part.slice(2, -2), mentions, searchQuery)}</strong>;
    }
    if (/^__[^_]+__$/.test(part)) {
      return <u key={i}>{applyHighlights(part.slice(2, -2), mentions, searchQuery)}</u>;
    }
    if (/^~~[^~]+~~$/.test(part)) {
      return <s key={i}>{applyHighlights(part.slice(2, -2), mentions, searchQuery)}</s>;
    }
    if (/^\*[^*]+\*$/.test(part)) {
      return <em key={i}>{applyHighlights(part.slice(1, -1), mentions, searchQuery)}</em>;
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const [, label, url] = linkMatch;
      // Only allow http(s) targets — never let a message body render a
      // javascript:/data: link that would execute on click.
      const safeUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;
      return (
        <a
          key={i}
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="underline text-primary-600 dark:text-primary-400 break-all"
        >
          {label}
        </a>
      );
    }
    return <span key={i}>{applyHighlights(part, mentions, searchQuery)}</span>;
  });
}

function renderBlock(block, key, mentions, searchQuery) {
  if (block.type === "codeblock") {
    return (
      <pre
        key={key}
        className="my-1 p-2 rounded-lg bg-black/10 dark:bg-white/10 text-[0.85em] font-mono whitespace-pre-wrap break-words overflow-x-auto"
      >
        <code>{block.content}</code>
      </pre>
    );
  }
  if (block.type === "quote") {
    return (
      <div
        key={key}
        className="my-1 pl-2 border-l-2 border-current/40 opacity-80 italic"
      >
        {renderInline(block.content, mentions, searchQuery)}
      </div>
    );
  }
  if (block.type === "bullet") {
    return (
      <ul key={key} className="my-1 ml-4 list-disc space-y-0.5">
        {block.items.map((item, i) => (
          <li key={i}>{renderInline(item, mentions, searchQuery)}</li>
        ))}
      </ul>
    );
  }
  if (block.type === "numbered") {
    return (
      <ol key={key} className="my-1 ml-4 list-decimal space-y-0.5">
        {block.items.map((item, i) => (
          <li key={i}>{renderInline(item, mentions, searchQuery)}</li>
        ))}
      </ol>
    );
  }
  return (
    <span key={key} className="block">
      {renderInline(block.content, mentions, searchQuery)}
    </span>
  );
}

// Parses `text` into block-level elements (paragraph/code block/quote/list)
// and renders inline marks + mention/search highlighting inside each.
export function renderRichText(text, { mentions = [], searchQuery = "" } = {}) {
  if (typeof text !== "string" || !text) return text;

  const lines = text.split("\n");
  const blocks = [];
  let listBuffer = null;
  let i = 0;

  const flushList = () => {
    if (listBuffer) {
      blocks.push(listBuffer);
      listBuffer = null;
    }
  };

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith("```")) {
      const codeLines = [];
      let j = i + 1;
      while (j < lines.length && !lines[j].trim().startsWith("```")) {
        codeLines.push(lines[j]);
        j++;
      }
      flushList();
      blocks.push({ type: "codeblock", content: codeLines.join("\n") });
      i = j + 1;
      continue;
    }

    const bulletMatch = line.match(/^\s*[-*]\s+(.*)$/);
    const numberedMatch = line.match(/^\s*\d+\.\s+(.*)$/);
    const quoteMatch = line.match(/^>\s?(.*)$/);

    if (bulletMatch) {
      if (!listBuffer || listBuffer.type !== "bullet") {
        flushList();
        listBuffer = { type: "bullet", items: [] };
      }
      listBuffer.items.push(bulletMatch[1]);
      i++;
      continue;
    }
    if (numberedMatch) {
      if (!listBuffer || listBuffer.type !== "numbered") {
        flushList();
        listBuffer = { type: "numbered", items: [] };
      }
      listBuffer.items.push(numberedMatch[1]);
      i++;
      continue;
    }
    flushList();
    blocks.push(
      quoteMatch
        ? { type: "quote", content: quoteMatch[1] }
        : { type: "line", content: line },
    );
    i++;
  }
  flushList();

  return blocks.map((block, idx) => renderBlock(block, idx, mentions, searchQuery));
}
