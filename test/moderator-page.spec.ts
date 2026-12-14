// @vitest-environment node

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync('public/moderator-page.html', 'utf8');

describe('Moderator Page', () => {
  it('uses the renamed route and exposes the role-selectable invite form', () => {
    expect(html).toContain('<title>Moderator Page | ServeWell.Net</title>');
    expect(html).toContain('<h1>Moderator Page</h1>');
    expect(html).toContain('name="email"');
    expect(html).toContain('name="grantAmbassador"');
    expect(html).toContain('/api/moderation/ambassador-invitations');
    expect(html).toContain('href="/moderation-processed"');
  });

  it('contains valid inline JavaScript and keeps invitation controls hidden until moderator auth resolves', () => {
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
    expect(scripts).toHaveLength(1);
    expect(() => new Function(scripts[0])).not.toThrow();
    expect(html).toMatch(/<section id="invitation-section" hidden>/);
    expect(html).toMatch(/<section id="ambassador-requests-section" hidden>/);
    expect(scripts[0]).toContain('section.hidden = !isModerator');
    expect(scripts[0]).toContain('requestsSection.hidden = !isModerator');
    expect(scripts[0]).toContain("data.roles.includes('moderator')");
  });

  it('lists pending Ambassador access requests with grant and decline actions', () => {
    expect(html).toContain('<h2>Ambassador access requests</h2>');
    expect(html).toContain("'/api/moderation/ambassador-requests'");
    expect(html).toContain("['grant', 'Grant Ambassador access']");
    expect(html).toContain("['decline', 'Decline']");
    expect(html).not.toContain('innerHTML');
  });

  it('keeps the legacy route as a redirect to the renamed Moderator Page', () => {
    expect(readFileSync('public/_redirects', 'utf8')).toContain('/list-to-moderate /moderator-page 301');
  });

  it('uses the canonical route in navigation, notifications, and the preview', () => {
    for (const file of ['public/moderate-verse-commentary.html', 'public/moderation-processed.html', 'public/js/moderation-item.js', 'src/index.ts', 'public/visual-test-preview.html']) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toContain('/list-to-moderate');
      expect(source, file).toContain('/moderator-page');
    }
    const preview = readFileSync('public/visual-test-preview.html', 'utf8');
    expect(preview).toContain('Suggestion: Moderator Page (Suggestions section)');
  });
});
