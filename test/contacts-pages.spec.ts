import { describe, expect, it } from 'vitest';
import { privateContactGroupsPage, privateContactTrashPage, privateContactsPage, privateIndexPage } from '../src/privateArea';

function parseInlineScripts(html: string): string[] {
	return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
}

describe('Contacts private pages', () => {
	it('renders notification dismissal and request controls only for non-Ambassadors', () => {
		const nonAmbassador = privateIndexPage(false, false, false);
		const namedUser = privateIndexPage(false, false, false, 'Taylor Reed');
		const ambassador = privateIndexPage(true, true, true);
		expect(nonAmbassador).toContain('id="request-ambassador"');
		expect(nonAmbassador).toContain('<title>My | ServeWell.Net</title>');
		expect(namedUser).toContain('<title>Taylor Reed | ServeWell.Net</title>');
		expect(namedUser).toContain('<h1>Taylor Reed</h1>');
		expect(nonAmbassador).not.toContain('No personal pages are available yet.');
		expect(nonAmbassador).toContain('Only the Ambassador role has access to the Contacts feature.');
		expect(nonAmbassador).toContain('Ask for the Ambassador role');
		expect(nonAmbassador).toContain('id="account-notifications"');
		expect(nonAmbassador).toContain('No notifications.');
		expect(nonAmbassador).not.toContain('/my/contacts/preview/');
		expect(ambassador).not.toContain('/my/contacts/preview/');
		expect(nonAmbassador).toContain(':root[data-theme="dark"] .notice {');
		expect(nonAmbassador).toContain('/api/my/ambassador-requests');
		expect(ambassador).not.toContain('id="request-ambassador"');
		const scripts = parseInlineScripts(nonAmbassador);
		expect(scripts).toHaveLength(1);
		for (const script of scripts) expect(() => new Function(script)).not.toThrow();
	});

	it('reports status codes as error codes, guards actions before load, and skips the initial auth pending shield', () => {
		const html = privateContactsPage(true, { byTarget: {} }, true, true, undefined, false, 'owner-1');
		expect(html).toContain("'Could not initialize Contacts (error code ' + initialized.status + ').'");
		expect(html).not.toMatch(/\(' \+ \w+\.status \+ '\)/);
		expect(html).toContain("if (!snapshot) throw new Error('Contacts have not finished loading. Reload the page and try again.');");
		expect(html).toContain("if (event.detail?.status === 'pending' && event.detail.initial === true && !quarantined) { skippedInitialPending = true; return; }");
		expect(html).toContain("window.addEventListener('focus', () => void checkAccount());");
		expect(html).toContain("if (typeof onVerified === 'function') onVerified();");
		for (const script of parseInlineScripts(html)) expect(() => new Function(script)).not.toThrow();
	});

	it('renders Contacts with the Account link beneath the main heading and popover-based contact detail', () => {
		const html = privateContactsPage(true);
		expect(html).toContain('<h1>Contacts</h1><a href="/my/">Account</a>');
		expect(html).toContain('href="/api/my/contacts/export.csv"');
		expect(html).toContain('href="#contact-importer"');
		expect(html).toContain('href="#contact-importer">Import</a>');
		expect(html).toContain('Format info below.');
		expect(privateContactsPage(false)).not.toContain('href="#contact-importer"');
		expect(html).not.toContain('No contacts yet.');
		expect(html).toContain('popovertarget');
		expect(html).toContain('className = \'contact-popover\'');
		expect(html).toContain('Filter available contacts');
		expect(html).toContain('color: var(--fg, #24292f)');
		expect(html).toContain('min-height: 2.75rem');
		expect(html).toContain('border-bottom: 1px solid #d5dce2');
		expect(html).not.toContain('.private-notes { margin-top: .75rem; border-top:');
		expect(html).not.toContain('.popover-notes { border-top:');
		expect(html).toContain('Private notes');
		expect(html).not.toContain('data-search-field="otherNotes"');
		expect(html).toContain('data-search-field="popoverNotes"');
		expect(html).toContain('Year');
		expect(html).toContain('Month');
		expect(html).toContain('Day');
		expect(html).toContain('Could not load Contacts (error code ');
		expect(html).toContain('id="contact-importer"');
		expect(html).toContain('scroll-margin-top: 5rem');
		expect(html).toContain('Unique Name\tCasual Name\tBirthdate\tGroups\tOther Notes');
		expect(html).toContain('Copy template');
	});

	it('renders the owner Contacts controls and syntactically valid client behavior', () => {
		const html = privateContactsPage(true);
		expect(html).toContain('id="contact-create-form"');
		expect(html).toContain('data-search-field="popoverNotes" checked');
		expect(html).not.toContain('data-search-field="otherNotes"');
		expect(html).toContain('id="group-filter"');
		expect(html).toContain('href="/my/contact-groups/"');
		expect(html).toContain('data-can-delete-contacts="true"');
		expect(html).toContain('id="contact-import-file"');
		expect(html).toContain('id="contact-import-preview"');
		expect(html).toContain('id="contact-import-confirm"');
		expect(html).toContain('<script src="/js/servewell-app-shell.js"></script>');
		expect(html).toContain("servewell-contacts-snapshot");
		const scripts = parseInlineScripts(html);
		expect(scripts).toHaveLength(1);
		for (const script of scripts) expect(() => new Function(script)).not.toThrow();
	});

	it('escapes embedded note JSON so note text cannot terminate the script block', () => {
		const html = privateContactsPage(true, { byTarget: { contactA: [{ id: 'note-a', body: '</script><img src=x>&', isPrivate: true, createdAt: 1, updatedAt: 1 }] } });
		expect(html).toContain('\\u003c/script\\u003e\\u003cimg src=x\\u003e\\u0026');
		expect(html).not.toContain('</script><img');
	});

	it('renders the group registry management controls only for editable owners', () => {
		const editable = privateContactGroupsPage(true);
		const readOnly = privateContactGroupsPage(false);
		expect(editable).toContain('data-can-edit="true"');
		expect(readOnly).toContain('data-can-edit="false"');
		expect(editable).toContain('id="group-create-form"');
		expect(editable).toContain("method: 'DELETE'");
		expect(readOnly).not.toContain('id="group-create-form"');
		for (const html of [editable, readOnly]) {
			expect(html).toContain('id="group-list"');
			expect(html).not.toContain('id="trash-list"');
			expect(html).toContain("signal: AbortSignal.timeout(8000)");
			const scripts = parseInlineScripts(html);
			expect(scripts).toHaveLength(1);
			for (const script of scripts) expect(() => new Function(script)).not.toThrow();
		}
	});

	it('renders restore controls only for current Ambassadors', () => {
		const editable = privateContactTrashPage(true);
		const readOnly = privateContactTrashPage(false);
		expect(editable).toContain('data-can-restore="true"');
		expect(readOnly).toContain('data-can-restore="false"');
		for (const html of [editable, readOnly]) {
			expect(html).toContain('id="trash-list"');
			expect(html).toContain("fetch('/api/my/contacts/trash')");
			expect(html).toContain("'/restore'");
			expect(html).not.toContain('id="group-list"');
			expect(html.match(/signal: AbortSignal\.timeout\(8000\)/g)).toHaveLength(2);
			const scripts = parseInlineScripts(html);
			expect(scripts).toHaveLength(1);
			for (const script of scripts) expect(() => new Function(script)).not.toThrow();
		}
	});
});