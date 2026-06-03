import type { docs_v1 } from "googleapis";

export type RelativeStyle =
  | { kind: "bold"; start: number; end: number }
  | { kind: "italic"; start: number; end: number }
  | { kind: "code"; start: number; end: number }
  | { kind: "heading1"; start: number; end: number }
  | { kind: "heading2"; start: number; end: number }
  | { kind: "heading3"; start: number; end: number };

export type DocSegment =
  | { type: "text"; text: string; styles: RelativeStyle[] }
  | {
      type: "image";
      uri: string;
      widthPt?: number;
      heightPt?: number;
    };

export class DocTextBuilder {
  private segments: DocSegment[] = [];
  private buf = "";
  private styles: RelativeStyle[] = [];
  pos = 0;
  private lineStart = 0;

  private flushText(): void {
    if (!this.buf) return;
    this.segments.push({
      type: "text",
      text: this.buf,
      styles: [...this.styles],
    });
    this.buf = "";
    this.styles = [];
  }

  write(text: string): number {
    const start = this.buf.length;
    this.buf += text;
    this.pos += text.length;
    return start;
  }

  lastLineStart(): number {
    return this.lineStart;
  }

  writeBold(text: string): void {
    const start = this.buf.length;
    this.buf += text;
    this.pos += text.length;
    this.styles.push({ kind: "bold", start, end: start + text.length });
  }

  writeBoldLabel(label: string): void {
    this.writeBold(label);
  }

  writeItalic(text: string): void {
    const start = this.buf.length;
    this.buf += text;
    this.pos += text.length;
    this.styles.push({ kind: "italic", start, end: start + text.length });
  }

  writeItalicInline(text: string): void {
    this.writeItalic(text);
  }

  writeCode(text: string): void {
    const start = this.buf.length;
    this.buf += text;
    this.pos += text.length;
    this.styles.push({ kind: "code", start, end: start + text.length });
  }

  writeCodeBlock(text: string): void {
    const start = this.buf.length;
    this.buf += text;
    this.pos += text.length;
    this.styles.push({ kind: "code", start, end: start + text.length });
  }

  writeHeading2(line: string): void {
    const start = this.buf.length;
    this.buf += line;
    this.pos += line.length;
    this.styles.push({ kind: "heading2", start, end: start + line.length });
    this.lineStart = this.pos;
  }

  strengthenBold(start: number, end: number): void {
    this.styles.push({ kind: "bold", start, end });
  }

  applyHeading1(start: number, end: number): void {
    this.styles.push({ kind: "heading1", start, end });
    this.lineStart = this.pos;
  }

  applyHeading2(start: number, end: number): void {
    this.styles.push({ kind: "heading2", start, end });
    this.lineStart = this.pos;
  }

  applyHeading3(start: number, end: number): void {
    this.styles.push({ kind: "heading3", start, end });
    this.lineStart = this.pos;
  }

  queueImage(uri: string, opts?: { widthPt?: number; heightPt?: number }): void {
    this.flushText();
    this.segments.push({
      type: "image",
      uri,
      widthPt: opts?.widthPt ?? 468,
      heightPt: opts?.heightPt ?? 300,
    });
    this.pos += 1;
  }

  build(): DocSegment[] {
    this.flushText();
    return this.segments;
  }

  /** @deprecated use build() segments */
  buildLegacy(): { text: string; styles: RelativeStyle[] } {
    const segments = this.build();
    let text = "";
    const styles: RelativeStyle[] = [];
    let offset = 0;
    for (const seg of segments) {
      if (seg.type === "text") {
        for (const s of seg.styles) {
          styles.push({
            ...s,
            start: s.start + offset,
            end: s.end + offset,
          });
        }
        text += seg.text;
        offset += seg.text.length;
      } else {
        text += "\n";
        offset += 1;
      }
    }
    return { text, styles };
  }
}

export function styleRequests(
  baseIndex: number,
  styles: RelativeStyle[],
): docs_v1.Schema$Request[] {
  const requests: docs_v1.Schema$Request[] = [];
  for (const s of styles) {
    const start = baseIndex + s.start;
    const end = baseIndex + s.end;
    if (end <= start) continue;

    if (s.kind === "bold") {
      requests.push({
        updateTextStyle: {
          range: { startIndex: start, endIndex: end },
          textStyle: { bold: true },
          fields: "bold",
        },
      });
    } else if (s.kind === "italic") {
      requests.push({
        updateTextStyle: {
          range: { startIndex: start, endIndex: end },
          textStyle: { italic: true },
          fields: "italic",
        },
      });
    } else if (s.kind === "code") {
      requests.push({
        updateTextStyle: {
          range: { startIndex: start, endIndex: end },
          textStyle: {
            weightedFontFamily: { fontFamily: "Consolas" },
            backgroundColor: {
              color: { rgbColor: { red: 0.95, green: 0.95, blue: 0.95 } },
            },
          },
          fields: "weightedFontFamily,backgroundColor",
        },
      });
    } else if (
      s.kind === "heading1" ||
      s.kind === "heading2" ||
      s.kind === "heading3"
    ) {
      const namedStyleType =
        s.kind === "heading1"
          ? "HEADING_1"
          : s.kind === "heading2"
            ? "HEADING_2"
            : "HEADING_3";
      requests.push({
        updateParagraphStyle: {
          range: { startIndex: start, endIndex: end },
          paragraphStyle: { namedStyleType },
          fields: "namedStyleType",
        },
      });
    }
  }
  return requests;
}

export function segmentRequests(
  baseIndex: number,
  segments: DocSegment[],
): docs_v1.Schema$Request[] {
  const requests: docs_v1.Schema$Request[] = [];
  let index = baseIndex;

  for (const seg of segments) {
    if (seg.type === "text") {
      if (!seg.text) continue;
      requests.push({
        insertText: { location: { index }, text: seg.text },
      });
      requests.push(...styleRequests(index, seg.styles));
      index += seg.text.length;
    } else if (seg.type === "image") {
      requests.push({
        insertInlineImage: {
          location: { index },
          uri: seg.uri,
          objectSize: {
            width: { magnitude: seg.widthPt ?? 468, unit: "PT" },
            height: { magnitude: seg.heightPt ?? 300, unit: "PT" },
          },
        },
      });
      index += 1;
    }
  }

  return requests;
}
