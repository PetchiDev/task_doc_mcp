import type { DocTextBuilder } from "./doc-builder.js";
import { mermaidEnabled, mermaidInkImageUrl } from "./mermaid.js";

/** Parse **bold**, *italic*, `code` into the builder. */
function writeInline(b: DocTextBuilder, line: string): void {
  const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`)/g;
  let last = 0;
  let m: RegExpExecArray | null;

  while ((m = re.exec(line)) !== null) {
    if (m.index > last) {
      b.write(line.slice(last, m.index));
    }
    if (m[2] !== undefined) {
      b.writeBold(m[2]);
    } else if (m[3] !== undefined) {
      b.writeItalicInline(m[3]);
    } else if (m[4] !== undefined) {
      b.writeCode(m[4]);
    }
    last = m.index + m[0].length;
  }

  if (last < line.length) {
    b.write(line.slice(last));
  }
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s|:-]+\|?$/.test(line.trim()) && line.includes("-");
}

function writeTable(b: DocTextBuilder, tableLines: string[]): void {
  const rows = tableLines
    .filter((l) => !isTableSeparator(l))
    .map(parseTableRow)
    .filter((r) => r.some((c) => c.length > 0));

  if (rows.length === 0) return;

  const [header, ...body] = rows;
  if (header.length) {
    b.write("\n");
    writeInline(b, header.join("  ·  "));
    b.write("\n");
    const headerStart = b.lastLineStart();
    b.strengthenBold(headerStart, b.pos);
    b.write("\n");
  }

  for (const row of body) {
    b.write("  • ");
    writeInline(b, row.join(" — "));
    b.write("\n");
  }
  b.write("\n");
}

/** Render markdown-ish agent text as formatted Google Doc content. */
export function writeMarkdown(b: DocTextBuilder, md: string): void {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  let inCode = false;
  let codeLang = "";
  const codeBuf: string[] = [];

  while (i < lines.length) {
    const line = lines[i] ?? "";

    if (line.trim().startsWith("```")) {
      if (inCode) {
        const body = codeBuf.join("\n");
        if (codeLang === "mermaid" && mermaidEnabled() && body.trim()) {
          b.writeItalic("Diagram\n\n");
          b.queueImage(mermaidInkImageUrl(body), { widthPt: 468, heightPt: 320 });
          b.write("\n\n");
        } else {
          b.writeCodeBlock(`${body}\n\n`);
        }
        codeBuf.length = 0;
        inCode = false;
        codeLang = "";
      } else {
        inCode = true;
        codeLang = line.trim().slice(3).trim().toLowerCase();
      }
      i += 1;
      continue;
    }

    if (inCode) {
      codeBuf.push(line);
      i += 1;
      continue;
    }

    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? "")) {
      const tableLines: string[] = [];
      while (i < lines.length && (lines[i]?.includes("|") ?? false)) {
        tableLines.push(lines[i]!);
        i += 1;
      }
      writeTable(b, tableLines);
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2];
      b.write("\n");
      const start = b.pos;
      writeInline(b, text);
      b.write("\n\n");
      if (level === 1) b.applyHeading1(start, b.pos);
      else if (level === 2) b.applyHeading2(start, b.pos);
      else b.applyHeading3(start, b.pos);
      i += 1;
      continue;
    }

    if (/^---+$/.test(line.trim()) || /^\*\*\*+$/.test(line.trim())) {
      b.write("────────────────────────────────\n\n");
      i += 1;
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      b.write("  • ");
      writeInline(b, line.replace(/^[-*]\s+/, ""));
      b.write("\n");
      i += 1;
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      b.write("  ");
      writeInline(b, line);
      b.write("\n");
      i += 1;
      continue;
    }

    if (!line.trim()) {
      b.write("\n");
      i += 1;
      continue;
    }

    writeInline(b, line);
    b.write("\n");
    i += 1;
  }
}
