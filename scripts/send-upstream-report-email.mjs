// Emails the quarterly review through Resend: the result of the Bible upstream update (good or bad) and the retrospective.
// Used by .github/workflows/bible-upstream-update.yml. Configuration (never hard-code addresses here):
//   RESEND_API_KEY  repository secret (same Resend account the site uses)
//   REPORT_TO       repository variable UPSTREAM_REPORT_EMAIL (comma-separated)
//   REPORT_FROM     optional; defaults to no-reply@updates.servewell.net
//   JOB_STATUS, CHANGED, REVIEW_ITEMS, REPORT_FILE, RETROSPECTIVE_FILE, PR_URL, RUN_URL  set by the workflow
import fs from 'node:fs';
import path from 'node:path';

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

// The retrospective uses only headings, tables, lists, and paragraphs, with an empty line between them.
export function retrospectiveHtml(markdown) {
  const cell = 'style="border:1px solid #ccc;padding:4px 8px;text-align:left"';
  return markdown.trim().split(/\n{2,}/).map(block => {
    const heading = block.match(/^(#{1,2}) (.*)$/);
    if (heading) return `<h${heading[1].length + 1}>${escapeHtml(heading[2])}</h${heading[1].length + 1}>`;
    const lines = block.split('\n');
    if (block.startsWith('|')) {
      const rows = lines.filter((_, index) => index !== 1).map(line => line.slice(2, -2).split(' | '));
      return `<table style="border-collapse:collapse">${rows.map((row, index) => `<tr>${row.map(value => index === 0 ? `<th ${cell}>${escapeHtml(value)}</th>` : `<td ${cell}>${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</table>`;
    }
    if (block.startsWith('- ')) return `<ul>${lines.map(line => `<li>${escapeHtml(line.slice(2))}</li>`).join('')}</ul>`;
    return `<p>${escapeHtml(block)}</p>`;
  }).join('');
}

export function composeUpstreamEmail({ jobStatus, changed, reviewItems, report, retrospective, prUrl, runUrl }) {
  let headline;
  if (jobStatus !== 'success' || changed === 'error') headline = 'FAILED: the update did not complete';
  else if (changed !== 'true') headline = 'No upstream changes this quarter';
  else if (Number(reviewItems) > 0) headline = `${reviewItems} item(s) need review before merging`;
  else headline = 'Upstream changes merged automatically and ready for you to approve';
  const links = [prUrl && `Pull request: ${prUrl}`, runUrl && `Workflow run: ${runUrl}`].filter(Boolean);
  const updateReport = report || '(No report was written. See the workflow run log.)';
  const review = retrospective || '(No retrospective was written. See the workflow run log.)';
  const text = [`Bible upstream update: ${headline}`, '', ...links, '', review, '', updateReport].join('\n');
  const html = `<p><strong>Bible upstream update: ${escapeHtml(headline)}</strong></p>`
    + links.map(link => `<p>${escapeHtml(link)}</p>`).join('')
    + retrospectiveHtml(review)
    + `<hr><pre style="white-space:pre-wrap;font-family:monospace">${escapeHtml(updateReport)}</pre>`;
  return { subject: `ServeWell.Net quarterly review: ${headline}`, text, html };
}

async function main() {
  const { RESEND_API_KEY, REPORT_TO, REPORT_FROM, JOB_STATUS, CHANGED, REVIEW_ITEMS, REPORT_FILE, RETROSPECTIVE_FILE, PR_URL, RUN_URL } = process.env;
  const read = file => file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8').slice(0, 200_000) : '';
  const email = composeUpstreamEmail({ jobStatus: JOB_STATUS, changed: CHANGED, reviewItems: REVIEW_ITEMS ?? '0', report: read(REPORT_FILE), retrospective: read(RETROSPECTIVE_FILE), prUrl: PR_URL, runUrl: RUN_URL });
  console.log(email.subject);
  if (!RESEND_API_KEY || !REPORT_TO) {
    console.log('RESEND_API_KEY secret or UPSTREAM_REPORT_EMAIL variable not set; skipping email (GitHub still notifies on failures and pull requests).');
    return;
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: REPORT_FROM || 'no-reply@updates.servewell.net',
      to: REPORT_TO.split(',').map(address => address.trim()).filter(Boolean),
      subject: email.subject, text: email.text, html: email.html,
    }),
  });
  if (!response.ok) {
    console.error(`Resend error ${response.status}: ${await response.text()}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) await main();
