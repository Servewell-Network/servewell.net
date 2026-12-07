import { normalizeNameKey } from './normalization';
import { getFormTemplate } from './templates';

type ContactTemplate = NonNullable<ReturnType<typeof getFormTemplate>>;
type FieldValue = string | string[] | null;

function isCalendarDate(value: string): boolean {
	const match = /^(\d{4}|\?{4})-(\d{2}|\?{2})-(\d{2}|\?{2})$/.exec(value);
	if (!match) return false;
	const year = match[1] === '????' ? null : Number(match[1]);
	const month = match[2] === '??' ? null : Number(match[2]);
	const day = match[3] === '??' ? null : Number(match[3]);
	if (year === null && month === null && day === null) return false;
	if ((year !== null && year < 1) || (month !== null && (month < 1 || month > 12)) || (day !== null && (day < 1 || day > 31))) return false;
	if (month === null || day === null) return true;
	const leap = year === null || (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0));
	const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
	return day <= days[month - 1];
}

export function validateContactFields(template: ContactTemplate, input: Record<string, unknown>) {
	const canonical = getFormTemplate('contact', 1);
	if (!canonical) throw new Error('Unsupported Contact schema');
	const legacy = structuredClone(canonical);
	const legacyDate = legacy.fields.find(field => field.fieldId === 'contact.birthdate');
	if (legacyDate) delete (legacyDate.type as { unknownComponent?: string }).unknownComponent;
	if (JSON.stringify(template) !== JSON.stringify(canonical) && JSON.stringify(template) !== JSON.stringify(legacy)) throw new Error('Unsupported Contact schema');
	const fieldErrors: Record<string, string> = Object.create(null);
	const values: Record<string, FieldValue> = {};
	const knownFields = new Set(template.fields.map(field => field.fieldId));
	for (const fieldId of Object.keys(input)) {
		if (!knownFields.has(fieldId)) fieldErrors[fieldId] = 'Unknown field';
	}
	for (const field of template.fields) {
		const value = input[field.fieldId];
		if (value === undefined || value === null || value === '') {
			if (field.required) fieldErrors[field.fieldId] = 'Required';
			else if (value !== undefined) values[field.fieldId] = value as string | null;
			continue;
		}
		if (field.type.kind === 'list') {
			if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && item.trim().length > 0)) {
				fieldErrors[field.fieldId] = 'Expected a list of IDs';
			} else if (field.fieldId === 'contact.friends' && value.length > 100) {
				fieldErrors[field.fieldId] = 'Too many friends';
			} else if (field.fieldId === 'contact.groups' && value.length > 200) {
				fieldErrors[field.fieldId] = 'Too many groups';
			} else {
				values[field.fieldId] = value;
			}
			continue;
		}
		if (typeof value !== 'string') {
			fieldErrors[field.fieldId] = 'Expected text';
			continue;
		}
		const limit = field.fieldId === 'contact.other-notes' ? 20000 : 200;
		if (field.type.kind !== 'date' && Array.from(value).length > limit) fieldErrors[field.fieldId] = 'Too long';
		else if ((field.type.kind === 'textLine' || field.type.kind === 'uniqueText') && /[\r\n\u2028\u2029]/.test(value)) fieldErrors[field.fieldId] = 'Must be a single line';
		else if (field.type.kind === 'uniqueText' && !normalizeNameKey(value)) fieldErrors[field.fieldId] = 'Required';
		else if (field.type.kind === 'date' && !isCalendarDate(value)) fieldErrors[field.fieldId] = 'Invalid date';
		else values[field.fieldId] = value;
	}
	const uniqueName = values['contact.unique-name'];
	return { fieldErrors, values, normalizedUniqueName: typeof uniqueName === 'string' ? normalizeNameKey(uniqueName) : undefined };
}