import contactV1 from './contact-v1.json';
import contactGroupV1 from './contact-group-v1.json';

export function getFormTemplate(templateId: string, version: number) {
	const template = version === 1
		? templateId === 'contact' ? contactV1 : templateId === 'contact-group' ? contactGroupV1 : null
		: null;
	return template === null ? null : structuredClone(template);
}