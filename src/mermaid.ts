/** Render Mermaid diagrams as images via mermaid.ink (public URL for Google Docs). */

/** Off by default: Google Docs often cannot fetch mermaid.ink URLs. Set DOC_MERMAID_IMAGES=1 to try. */
export function mermaidEnabled(): boolean {
  const v = process.env.DOC_MERMAID_IMAGES?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

export function mermaidInkImageUrl(source: string): string {
  const diagram = source.trim();
  const base64 = Buffer.from(diagram, "utf8").toString("base64");
  return `https://mermaid.ink/img/${base64}`;
}

/** Recover Mermaid source from a mermaid.ink image URL (for fallback text). */
export function diagramFromMermaidInkUrl(uri: string): string | null {
  const prefix = "https://mermaid.ink/img/";
  if (!uri.startsWith(prefix)) return null;
  const encoded = uri.slice(prefix.length);
  try {
    return Buffer.from(encoded, "base64").toString("utf8");
  } catch {
    return null;
  }
}
