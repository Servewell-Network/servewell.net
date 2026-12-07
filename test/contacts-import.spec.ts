import { describe, expect, it } from 'vitest';
import { parseContactImport } from '../src/contacts/import';
import { escapeCsvField, serializeContactsCsv } from '../src/contacts/export';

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

describe('Contacts CSV export', () => {
	it('neutralizes spreadsheet formula prefixes while preserving CSV quoting', () => {
		for (const value of ['=1+1', '+1', '-1', '@SUM(1)', '\t=1+1', '  =1+1', '\rformula', '\uFF1D1+1', '\uFF0B1', '\uFF0D1', '\uFF20SUM']) {
			expect(parseContactImport('Unique Name\n' + escapeCsvField(value)).rows[0].values[0]).toBe("'" + value);
		}
		const csv = serializeContactsCsv([{ uniqueName: 'Alice, "A"', casualName: '=1+1', birthdate: null, groups: ['+Group'], otherNotes: '@note', status: 'Active', friends: ['-Friend'], popoverNotes: ['=note'] }]);
		const row = parseContactImport(csv).rows[0].values;
		expect(row).toEqual(['Alice, "A"', "'=1+1", '', "'+Group", "'@note", 'Active', "'-Friend", "'=note"]);
	});
});