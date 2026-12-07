import { describe, expect, it } from 'vitest';
import { getFormTemplate } from '../src/contacts/templates';
import { validateContactFields } from '../src/contacts/validation';

const template = getFormTemplate('contact', 1)!;

describe('Contact field validation', () => {
  it('accepts a name-only contact and preserves display spelling', () => {
    expect(validateContactFields(template, { 'contact.unique-name': '  Stra\u00dfe  ' })).toEqual({
      fieldErrors: {},
      values: { 'contact.unique-name': '  Stra\u00dfe  ' },
      normalizedUniqueName: 'strasse'
    });
  });

  it('rejects empty names, newlines in single-line fields, and invalid dates', () => {
    const result = validateContactFields(template, {
      'contact.unique-name': '  ',
      'contact.casual-name': 'First\nLast',
      'contact.birthdate': '2023-02-29'
    });
    expect(Object.keys(result.fieldErrors).sort()).toEqual(['contact.birthdate', 'contact.casual-name', 'contact.unique-name']);
  });

  it('preserves multiline notes and accepts real leap dates', () => {
    const values = { 'contact.unique-name': 'Name', 'contact.birthdate': '2024-02-29', 'contact.other-notes': 'One\nTwo' };
    const result = validateContactFields(template, values);
    expect(result.fieldErrors).toEqual({});
    expect(result.values).toEqual(values);
  });

  it('accepts known date components without inventing unknown ones', () => {
    for (const date of ['1990-??-??', '????-04-??', '????-02-29', '2024-??-31', '????-??-15', '2024-02-??']) {
      const result = validateContactFields(template, { 'contact.unique-name': 'Name', 'contact.birthdate': date });
      expect(result.fieldErrors, date).toEqual({});
      expect(result.values['contact.birthdate']).toBe(date);
    }
    for (const date of ['????-??-??', '????-02-30', '2023-02-29', '0000-??-??', '????-13-??', '????-??-32', '2024-02-?']) {
      expect(validateContactFields(template, { 'contact.unique-name': 'Name', 'contact.birthdate': date }).fieldErrors, date).toHaveProperty('contact.birthdate');
    }
  });

  it('accepts the earlier pre-release v1 schema for existing local test lists', () => {
    const legacy = structuredClone(template);
    const dateField = legacy.fields.find(field => field.fieldId === 'contact.birthdate');
    if (!dateField) throw new Error('Missing Birthdate field');
    delete (dateField.type as { unknownComponent?: string }).unknownComponent;
    expect(validateContactFields(legacy, { 'contact.unique-name': 'Name', 'contact.birthdate': '1990-??-??' }).fieldErrors).toEqual({});
  });

  it('enforces code-point limits and relationship list shapes', () => {
    const result = validateContactFields(template, {
      'contact.unique-name': '\u{1f600}'.repeat(201),
      'contact.other-notes': 'x'.repeat(20001),
      'contact.friends': ['a', 1],
      'contact.groups': 'not a list'
    });
    expect(Object.keys(result.fieldErrors).sort()).toEqual(['contact.friends', 'contact.groups', 'contact.other-notes', 'contact.unique-name']);
  });

  it('accepts 200 supplementary characters and rejects excessive or blank relationship IDs', () => {
    expect(validateContactFields(template, { 'contact.unique-name': '\u{1f600}'.repeat(200) }).fieldErrors).toEqual({});
    const result = validateContactFields(template, {
      'contact.unique-name': 'Name',
      'contact.friends': ['   '],
      'contact.groups': Array.from({ length: 201 }, (_, index) => `group-${index}`)
    });
    expect(Object.keys(result.fieldErrors).sort()).toEqual(['contact.friends', 'contact.groups']);
  });

  it('rejects invalid calendar dates even when they have the right shape', () => {
    for (const date of ['1900-02-29', '2024-04-31', '0000-01-01', '2024-13-01']) {
      expect(validateContactFields(template, { 'contact.unique-name': 'Name', 'contact.birthdate': date }).fieldErrors).toHaveProperty('contact.birthdate');
    }
  });

  it('rejects unknown fields and unsupported template versions', () => {
    expect(validateContactFields(template, { 'contact.unique-name': 'Name', unexpected: 'value' }).fieldErrors).toHaveProperty('unexpected');
    expect(() => validateContactFields({ ...template, version: 2 }, {})).toThrow();
  });
});