import { describe, expect, it } from 'vitest';
import { normalizeNameKey } from '../src/contacts/normalization';

describe('Contacts name normalization', () => {
  it('trims whitespace and treats composed and decomposed accents identically', () => {
    expect(normalizeNameKey('  CAFÉ  ')).toBe(normalizeNameKey('cafe\u0301'));
  });

  it('uses full Unicode case folding rather than lowercase', () => {
    expect(normalizeNameKey('Straße')).toBe(normalizeNameKey('STRASSE'));
    expect(normalizeNameKey('ΟΣ')).toBe(normalizeNameKey('ος'));
  });

  it('preserves empty normalized values for required-field validation', () => {
    expect(normalizeNameKey('  \t ')).toBe('');
  });
});