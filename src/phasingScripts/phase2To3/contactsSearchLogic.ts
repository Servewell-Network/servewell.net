import { normalizeNameKey } from '../../contacts/normalization';

export type ContactsSearchField = 'uniqueName' | 'casualName' | 'birthdate' | 'friends' | 'groups' | 'popoverNotes';

export type ContactsSearchSnapshot = {
	contacts: { id: string; uniqueName: string; casualName?: string | null; birthdate?: string | null; otherNotes?: string | null; friendIds?: string[]; groupIds?: string[] }[];
	groups: { id: string; groupName: string }[];
};

export type ContactsSearchNotes = Record<string, { body: string; isPrivate: boolean }[]>;

export type ContactsSearchResult = {
	contactId: string;
	uniqueName: string;
	matchingFields: string[];
	excerpt: string;
};

const FIELD_LABELS: Record<ContactsSearchField, string> = {
	uniqueName: 'Unique Name',
	casualName: 'Casual Name',
	birthdate: 'Birthdate',
	friends: 'Friends',
	groups: 'Groups',
	popoverNotes: 'Popover notes'
};

export function searchContactsSnapshot(
	snapshot: ContactsSearchSnapshot,
	notes: ContactsSearchNotes,
	query: string,
	selectedFields: ContactsSearchField[],
	selectedGroupIds: string[] = []
): ContactsSearchResult[] {
	const terms = normalizeNameKey(query).split(/\s+/).filter(Boolean);
	const selected = new Set(selectedFields);
	const groupFilter = new Set(selectedGroupIds);
	const groups = new Map(snapshot.groups.map(group => [group.id, group.groupName]));
	const contacts = new Map(snapshot.contacts.map(contact => [contact.id, contact]));
	const results: ContactsSearchResult[] = [];
	for (const contact of snapshot.contacts) {
		const contactGroupIds = contact.groupIds || [];
		if (groupFilter.size && !contactGroupIds.some(id => groupFilter.has(id))) continue;
		if (!terms.length && !groupFilter.size) continue;
		const values: Partial<Record<ContactsSearchField, string[]>> = {
			uniqueName: [contact.uniqueName],
			casualName: contact.casualName ? [contact.casualName] : [],
			birthdate: contact.birthdate ? [contact.birthdate] : [],
			friends: (contact.friendIds || []).map(id => contacts.get(id)?.uniqueName || '').filter(Boolean),
			groups: contactGroupIds.map(id => groups.get(id) || '').filter(Boolean),
			popoverNotes: [contact.otherNotes || '', ...(notes[contact.id] || []).map(note => note.body)].filter(Boolean)
		};
		const searchable = [...selected].flatMap(field => (values[field] || []).map(value => ({ field, value, normalized: normalizeNameKey(value) })));
		if (terms.length && !terms.every(term => searchable.some(item => item.normalized.includes(term)))) continue;
		const matched = searchable.find(item => terms.some(term => item.normalized.includes(term))) || { value: contact.uniqueName, field: 'uniqueName' as const };
		if (!matched) continue;
		const excerpt = matched.value.length > 120 ? matched.value.slice(0, 117) + '...' : matched.value;
		results.push({
			contactId: contact.id,
			uniqueName: contact.uniqueName,
			matchingFields: [...new Set(searchable.filter(item => terms.some(term => item.normalized.includes(term))).map(item => FIELD_LABELS[item.field]))],
			excerpt
		});
	}
	return results.sort((left, right) => normalizeNameKey(left.uniqueName).localeCompare(normalizeNameKey(right.uniqueName)) || left.contactId.localeCompare(right.contactId));
}
