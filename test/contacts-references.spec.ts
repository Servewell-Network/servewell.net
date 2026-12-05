import { describe, expect, it } from 'vitest';
import { parseContactReferenceIds, serializeContactReference } from '../src/contacts/references';

describe('Contacts stable references', () => {
	it('serializes escaped display labels while preserving the opaque contact ID', () => {
		const token = serializeContactReference('A [name] \\ person', '123e4567-e89b-12d3-a456-426614174000');
		expect(token).toBe('[A \\[name\\] \\\\ person](#contact-123e4567-e89b-12d3-a456-426614174000)');
		expect(parseContactReferenceIds('See ' + token)).toEqual(['123e4567-e89b-12d3-a456-426614174000']);
	});

	it('ignores malformed tokens, escaped opening brackets, and ordinary links', () => {
		expect(parseContactReferenceIds(String.raw`\[not a token](#contact-123e4567-e89b-12d3-a456-426614174000) [site](https://example.com) [bad](#contact-not-an-id)`)).toEqual([]);
	});

	it('deduplicates repeated target IDs without changing note text', () => {
		const id = '123e4567-e89b-12d3-a456-426614174000';
		expect(parseContactReferenceIds(`[Alice](#contact-${id}) and [A](#contact-${id})`)).toEqual([id]);
	});
});