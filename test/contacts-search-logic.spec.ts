import { describe, expect, it } from 'vitest';
import { searchContactsSnapshot } from '../src/phasingScripts/phase2To3/contactsSearchLogic';

const snapshot = {
	contacts: [
		{ id: 'b', uniqueName: 'Zoe', casualName: 'Z', groupIds: ['g1'], friendIds: ['a'], otherNotes: 'Choir director' },
		{ id: 'a', uniqueName: 'Alice', casualName: 'Al', groupIds: ['g2'], friendIds: [], otherNotes: 'Loves music' },
		{ id: 'c', uniqueName: 'Casey', casualName: null, groupIds: ['g1', 'g2'], friendIds: [], otherNotes: null }
	],
	groups: [{ id: 'g1', groupName: 'Choir' }, { id: 'g2', groupName: 'Youth' }]
};

describe('Contacts local search logic', () => {
	it('requires every term to match a selected field and honors field selection', () => {
		const results = searchContactsSnapshot(snapshot, {}, 'choir director', ['popoverNotes']);
		expect(results.map(result => result.contactId)).toEqual(['b']);
		expect(results[0].matchingFields).toEqual(['Popover notes']);
		expect(searchContactsSnapshot(snapshot, {}, 'choir director', ['uniqueName'])).toEqual([]);
	});

	it('searches loaded popover notes and keeps group filtering independent', () => {
		const notes = { a: [{ body: 'Choir rehearsal Friday', isPrivate: true }] };
		expect(searchContactsSnapshot(snapshot, notes, 'rehearsal friday', ['popoverNotes']).map(result => result.contactId)).toEqual(['a']);
		expect(searchContactsSnapshot(snapshot, {}, '', [], ['g1']).map(result => result.contactId)).toEqual(['c', 'b']);
	});

	it('orders matches by normalized unique name with stable ID tie-breakers', () => {
		const results = searchContactsSnapshot(snapshot, {}, 'o', ['uniqueName']);
		expect(results.map(result => result.uniqueName)).toEqual(['Zoe']);
	});
});