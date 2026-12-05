import { describe, expect, it } from 'vitest';
import { parseContactImport } from '../src/contacts/import';

describe('Contacts CSV/TSV import parser', () => {
	it('detects CSV, preserves quoted commas and multiline Other Notes', () => {
		const result = parseContactImport('Unique Name,Casual Name,Other Notes\r\nAlice,Al,"first, line\nsecond line"');
		expect(result.delimiter).toBe(',');
		expect(result.headers).toEqual(['Unique Name', 'Casual Name', 'Other Notes']);
		expect(result.rows).toEqual([{ line: 2, values: ['Alice', 'Al', 'first, line\nsecond line'] }]);
	});

	it('detects TSV and parses tabs inside quoted values as data', () => {
		const result = parseContactImport('Unique Name\tOther Notes\nAlice\t"before\tinside\tquotes"');
		expect(result.delimiter).toBe('\t');
		expect(result.rows[0].values).toEqual(['Alice', 'before\tinside\tquotes']);
	});

	it('reports malformed quoting with the source row', () => {
		expect(() => parseContactImport('Unique Name,Other Notes\nAlice,"never closed')).toThrow('row 2');
	});
});