import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getFormTemplate } from '../src/contacts/templates';

describe('Contacts form templates', () => {
  it('matches the reviewed versioned definitions', () => {
    const design = readFileSync('docs/form-templates-design.md', 'utf8');
    const examples = [...design.matchAll(/```json\n([\s\S]*?)\n```/g)].map(match => JSON.parse(match[1]));
    expect(examples.find(example => example.templateId === 'contact')).toEqual(getFormTemplate('contact', 1));
    expect(examples.find(example => example.templateId === 'contact-group')).toEqual(getFormTemplate('contact-group', 1));
  });

  it('defines the approved Contact v1 fields and owner-relative references', () => {
    const template = getFormTemplate('contact', 1);
    expect(template?.format).toBe('servewell.form-template/v1');
    expect(template?.fields.map(field => [field.fieldId, field.required])).toEqual([
      ['contact.unique-name', true],
      ['contact.casual-name', false],
      ['contact.friends', false],
      ['contact.birthdate', false],
      ['contact.groups', false],
      ['contact.other-notes', false]
    ]);
    expect(template?.fields[2].type).toEqual({ kind: 'list', items: { kind: 'formField', dataSet: 'owner.contacts', fieldId: 'contact.unique-name' } });
    expect(template?.fields[4].type).toEqual({ kind: 'list', items: { kind: 'formField', dataSet: 'owner.contact-groups', fieldId: 'contact-group.name' } });
  });

  it('defines Group Name and returns independent copies of immutable versions', () => {
    const template = getFormTemplate('contact-group', 1);
    expect(template?.fields).toEqual([
      { fieldId: 'contact-group.name', label: 'Group Name', order: 10, required: true, type: { kind: 'uniqueText', normalization: 'unicode-nfc-casefold-v1' } }
    ]);
    if (!template) throw new Error('Missing Contact Group template');
    template.fields[0].label = 'Changed locally';
    expect(getFormTemplate('contact-group', 1)?.fields[0].label).toBe('Group Name');
    expect(getFormTemplate('contact', 2)).toBeNull();
    expect(getFormTemplate('unknown', 1)).toBeNull();
  });
});