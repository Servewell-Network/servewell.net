import assert from 'node:assert/strict';
import test from 'node:test';
import { composeUpstreamEmail } from '../scripts/send-upstream-report-email.mjs';

test('email headline reflects each outcome', () => {
  assert.match(composeUpstreamEmail({ jobStatus: 'failure', changed: '', reviewItems: '0' }).subject, /FAILED/);
  assert.match(composeUpstreamEmail({ jobStatus: 'success', changed: 'false', reviewItems: '0' }).subject, /No upstream changes/);
  assert.match(composeUpstreamEmail({ jobStatus: 'success', changed: 'true', reviewItems: '3' }).subject, /3 item\(s\) need review/);
  assert.match(composeUpstreamEmail({ jobStatus: 'success', changed: 'true', reviewItems: '0' }).subject, /ready for you to approve/);
});

test('report text is escaped in HTML', () => {
  const email = composeUpstreamEmail({ jobStatus: 'success', changed: 'true', reviewItems: '0', report: '<script>x</script>', prUrl: 'https://example.test/pr/1' });
  assert.ok(!email.html.includes('<script>'));
  assert.ok(email.text.includes('https://example.test/pr/1'));
});
