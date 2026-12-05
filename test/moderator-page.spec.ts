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
    expect(scripts[0]).toContain("section.hidden = !data.authenticated");
    expect(scripts[0]).toContain("data.roles.includes('moderator')");
  });

  it('keeps the legacy route as a redirect to the renamed Moderator Page', () => {
    expect(readFileSync('public/_redirects', 'utf8')).toContain('/list-to-moderate /moderator-page 301');
  });
});
