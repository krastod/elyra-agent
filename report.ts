/*
 * REPORT · what the client receives.
 * The report is rendered as Markdown with a clear verdict first, followed by
 * the key numbers (profit/loss, time‑frames, market comparison) and finally
 * evidence links that back up each claim.
 */

export type Findings = {
  /**
   * A short headline that states the overall result.
   * Example: "Wallet gained $12,345 over the last 30 days (up 4.2 %)".
   */
  title: string;
  /**
   * A list of bullet points that summarise the main numbers.
   * Each point should be a short sentence.
   */
  points: string[];
  /**
   * A list of URLs or other evidence that the client can open to verify the
   * calculations.  The order should match the points list.
   */
  evidence: string[];
  /**
   * Optional raw data that the client might want to inspect.
   */
  data?: unknown;
};

/**
 * Render a Findings object into a Markdown string.
 *
 * The output format is:
 * 1. A level‑2 heading with the title (verdict).
 * 2. A blank line.
 * 3. A bullet list of the points.
 * 4. A blank line.
 * 5. A sub‑heading "Evidence" followed by a numbered list of links.
 * 6. If raw data is present, a collapsible section with a JSON dump.
 */
export function render(f: Findings): string {
  const lines: string[] = [];

  // Verdict
  lines.push(`## ${f.title}`);
  lines.push('');

  // Key numbers
  for (const p of f.points) {
    lines.push(`- ${p}`);
  }
  lines.push('');

  // Evidence section
  if (f.evidence.length > 0) {
    lines.push('### Evidence');
    lines.push('');
    f.evidence.forEach((link, idx) => {
      lines.push(`${idx + 1}. [${link}](${link})`);
    });
    lines.push('');
  }

  // Optional raw data for advanced users
  if (f.data !== undefined) {
    lines.push('<details>');
    lines.push('<summary>Raw data (JSON)</summary>');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(f.data, null, 2));
    lines.push('```');
    lines.push('</details>');
    lines.push('');
  }

  return lines.join('\n');
}
