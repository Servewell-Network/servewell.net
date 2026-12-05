import { caseFold } from 'unicode-case-folding';

export function normalizeNameKey(value: string): string {
	return caseFold(value.trim().normalize('NFC')).normalize('NFC');
}