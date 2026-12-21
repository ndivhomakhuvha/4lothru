import type { EvidenceRun } from "@4lothru/guide-schema";

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function downloadFile(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Self-contained evidence report that can be attached to any ticket system. */
export function buildEvidenceReportHtml(runs: EvidenceRun[]): string {
  const title = runs[0]?.title ?? runs[0]?.guideId ?? "4lothru evidence";
  const ticket = runs.find((run) => run.ticket?.url || run.ticket?.id)?.ticket;
  const sections = runs
    .map((run) => {
      const steps = run.steps
        .map(
          (step) => `
          <article class="step">
            <header>
              <strong>${escapeHtml(step.stepId)}</strong>
              <span class="status status-${escapeHtml(step.status)}">${escapeHtml(step.status)}</span>
              ${step.healed ? '<span class="healed">self-healed target</span>' : ""}
            </header>
            ${step.detail ? `<p>${escapeHtml(step.detail)}</p>` : ""}
            ${
              step.screenshot
                ? `<img src="${escapeHtml(step.screenshot)}" alt="Screenshot for ${escapeHtml(step.stepId)}" />`
                : ""
            }
          </article>`,
        )
        .join("\n");
      const completion = run.completionScreenshot
        ? `
          <article class="step">
            <header>
              <strong>Completion</strong>
              <span class="status status-passed">passed</span>
            </header>
            <img src="${escapeHtml(run.completionScreenshot)}" alt="Screenshot of the completion and exit screen" />
          </article>`
        : "";
      return `
        <section class="run">
          <h2>${escapeHtml(run.title ?? run.guideId)} <small>${escapeHtml(run.release)} / ${escapeHtml(run.guideId)}</small></h2>
          <p>
            Run <code>${escapeHtml(run.id)}</code> ·
            <span class="status status-${escapeHtml(run.status)}">${escapeHtml(run.status)}</span> ·
            ${escapeHtml(new Date(run.startedAt).toLocaleString())}
          </p>
          ${run.feature ? `<p>Feature: ${escapeHtml(run.feature)}</p>` : ""}
          ${run.url ? `<p>Application URL: <a href="${escapeHtml(run.url)}">${escapeHtml(run.url)}</a></p>` : ""}
          ${steps}
          ${completion}
        </section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)} — test evidence</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 32px; color: #16181d; }
  h1 { margin: 0 0 8px; }
  h2 small { color: #667085; font-weight: 500; }
  .meta { color: #475467; margin-bottom: 24px; }
  .run, .step { border: 1px solid #d0d5dd; border-radius: 10px; padding: 16px; margin: 16px 0; }
  .step header { display: flex; gap: 10px; align-items: center; margin-bottom: 8px; }
  .status { border-radius: 999px; padding: 2px 9px; font-size: 12px; font-weight: 700; background: #f2f4f7; }
  .status-passed { background: #d1fadf; color: #05603a; }
  .status-failed { background: #fee4e2; color: #b42318; }
  .status-running { background: #dbeafe; color: #1d4ed8; }
  .healed { border-radius: 999px; padding: 2px 9px; font-size: 12px; background: #fef0c7; color: #93370d; }
  img { max-width: 100%; border: 1px solid #d0d5dd; border-radius: 8px; margin-top: 10px; }
  a { color: #155eef; }
</style>
</head>
<body>
<h1>${escapeHtml(title)} — test evidence</h1>
<p class="meta">
  Exported ${escapeHtml(new Date().toLocaleString())} ·
  ${runs.length} run(s) ·
  ${ticket?.url ? `Ticket: <a href="${escapeHtml(ticket.url)}">${escapeHtml(ticket.label || ticket.id || ticket.url)}</a>` : ticket?.id ? `Ticket: ${escapeHtml(ticket.id)}` : "No ticket linked"}
</p>
${sections}
</body>
</html>
`;
}
