(async () => {
	let ownerId;
	let listId;
	const request = async (path, options = {}) => {
		const headers = { ...options.headers };
		if (path.startsWith('/api/my/contacts') && ownerId) headers['X-Contacts-Owner'] = ownerId;
		if (path.startsWith('/api/my/contacts') && listId) headers['X-Contacts-List'] = listId;
		for (let attempt = 0; attempt < 4; attempt += 1) {
			const response = await fetch(path, { ...options, headers, credentials: 'same-origin', cache: 'no-store' });
			if ((response.status === 409 || response.status === 404) && (await response.clone().json().catch(() => null))?.error?.code === 'IDENTITY_CHANGED') {
				throw new Error('Contacts account or list identity changed; stop and sign in again before rerunning.');
			}
			if (response.status !== 429) return response;
			const seconds = Number(response.headers.get('Retry-After'));
			await new Promise(resolve => setTimeout(resolve, (Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1000));
		}
		throw new Error('Rate limit persists; rerun the backfill later.');
	};
	const read = async path => {
		const response = await request(path);
		if (!response.ok) throw new Error(`Could not read Contacts (${response.status}).`);
		return response.json();
	};
	const auth = await read('/api/auth/me');
	if (!auth.authenticated || typeof auth.userId !== 'string' || !auth.userId.trim()) throw new Error('Sign in as the Contacts owner before running the backfill.');
	ownerId = auth.userId;
	for (let attempt = 0; attempt < 5; attempt += 1) {
		const active = await read('/api/my/contacts');
		if (typeof active.id !== 'string' || !active.id.trim() || (listId && active.id !== listId)) throw new Error('Contacts list identity changed or could not be verified.');
		listId = active.id;
		const trash = await read('/api/my/contacts/trash');
		if (active.listRevision !== trash.listRevision) continue;
		const ids = [...new Set([...active.contacts, ...trash.contacts].map(contact => contact.id))];
		let restart = false;
		for (const contactId of ids) {
			const response = await request('/api/my/contacts/note-references/backfill', {
				method: 'POST', headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ contactId, baseRevision: active.listRevision })
			});
			if (response.status === 409) {
				restart = true;
				break;
			}
			if (response.status === 404 && (await read('/api/my/contacts/revision')).listRevision !== active.listRevision) {
				restart = true;
				break;
			}
			if (!response.ok) throw new Error(`Contact index repair failed (${response.status}); rerun after resolving the error.`);
		}
		if (restart) continue;
		const current = await read('/api/my/contacts/revision');
		if (current.id !== listId) throw new Error('Contacts list identity changed or could not be verified.');
		if (current.listRevision === active.listRevision) {
			console.log(`Contact reference index checked for ${ids.length} contacts.`);
			return;
		}
	}
	throw new Error('Contacts kept changing; retry the backfill when editing has stopped.');
})()