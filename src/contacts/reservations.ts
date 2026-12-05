export const CONTACT_RESERVATION_TTL_MS = 5 * 60 * 1000;

export type ReservationResult =
	| { status: 'acquired'; leaseId: string; leaseUntil: number; revision: number }
	| { status: 'same-user'; leaseUntil: number }
	| { status: 'foreign'; leaseUntil: number }
	| { status: 'expired'; leaseId: string }
	| { status: 'released' }
	| { status: 'invalid' }
	| { status: 'not-found' };

export async function acquireContactReservation(database: D1Database, ownerId: string, contactId: string, tabId: string, now = Date.now()): Promise<ReservationResult> {
	if (!tabId || Array.from(tabId).length > 200) return { status: 'invalid' };
	const target = await database.prepare(`SELECT lists.id AS listId, lists.list_revision AS listRevision
		FROM contact_lists AS lists JOIN contacts AS contacts ON contacts.list_id = lists.id
		WHERE lists.owner_user_id = ? AND contacts.id = ? AND contacts.deleted_at IS NULL`)
		.bind(ownerId, contactId).first<{ listId: string; listRevision: number }>();
	if (!target) return { status: 'not-found' };
	const current = await database.prepare(`SELECT lease_id AS leaseId, tab_id AS tabId, user_id AS userId,
		lease_until AS leaseUntil, revision_on_acquire AS revision FROM contact_reservations
		WHERE list_id = ? AND contact_id = ?`).bind(target.listId, contactId)
		.first<{ leaseId: string; tabId: string; userId: string; leaseUntil: number; revision: number }>();
	if (current && current.leaseUntil > now) {
		if (current.userId === ownerId && current.tabId === tabId) {
			return { status: 'acquired', leaseId: current.leaseId, leaseUntil: current.leaseUntil, revision: current.revision };
		}
		return current.userId === ownerId
			? { status: 'same-user', leaseUntil: current.leaseUntil }
			: { status: 'foreign', leaseUntil: current.leaseUntil };
	}
	if (current) await database.prepare('DELETE FROM contact_reservations WHERE list_id = ? AND contact_id = ?').bind(target.listId, contactId).run();
	const leaseId = crypto.randomUUID();
	const leaseUntil = now + CONTACT_RESERVATION_TTL_MS;
	await database.prepare(`INSERT INTO contact_reservations
		(list_id, contact_id, user_id, tab_id, lease_id, lease_until, heartbeat_at, revision_on_acquire, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(target.listId, contactId, ownerId, tabId, leaseId, leaseUntil, now, target.listRevision, now, now).run();
	return { status: 'acquired', leaseId, leaseUntil, revision: target.listRevision };
}

export async function heartbeatContactReservation(database: D1Database, ownerId: string, contactId: string, leaseId: string, tabId: string, now = Date.now()): Promise<ReservationResult> {
	const target = await database.prepare(`SELECT leases.list_id AS listId, leases.lease_id AS leaseId, leases.tab_id AS tabId,
		leases.lease_until AS leaseUntil, leases.revision_on_acquire AS revision
		FROM contact_reservations AS leases JOIN contact_lists AS lists ON lists.id = leases.list_id
		WHERE lists.owner_user_id = ? AND leases.contact_id = ? AND leases.lease_id = ? AND leases.tab_id = ?`)
		.bind(ownerId, contactId, leaseId, tabId).first<{ listId: string; leaseId: string; tabId: string; leaseUntil: number; revision: number }>();
	if (!target) {
		const exists = await database.prepare(`SELECT 1 FROM contact_reservations AS leases JOIN contact_lists AS lists ON lists.id = leases.list_id
			WHERE lists.owner_user_id = ? AND leases.contact_id = ?`).bind(ownerId, contactId).first();
		return exists ? { status: 'invalid' } : { status: 'not-found' };
	}
	if (target.leaseUntil <= now) return { status: 'expired', leaseId };
	const leaseUntil = now + CONTACT_RESERVATION_TTL_MS;
	await database.prepare(`UPDATE contact_reservations SET lease_until = ?, heartbeat_at = ?, updated_at = ?
		WHERE list_id = ? AND contact_id = ? AND lease_id = ? AND tab_id = ? AND lease_until > ?`)
		.bind(leaseUntil, now, now, target.listId, contactId, leaseId, tabId, now).run();
	return { status: 'acquired', leaseId, leaseUntil, revision: target.revision };
}

export async function releaseContactReservation(database: D1Database, ownerId: string, contactId: string, leaseId: string, tabId: string): Promise<ReservationResult> {
	const deleted = await database.prepare(`DELETE FROM contact_reservations
		WHERE list_id IN (SELECT id FROM contact_lists WHERE owner_user_id = ?)
		AND contact_id = ? AND lease_id = ? AND tab_id = ? RETURNING lease_id AS leaseId`)
		.bind(ownerId, contactId, leaseId, tabId).first<{ leaseId: string }>();
	return deleted ? { status: 'released' } : { status: 'not-found' };
}

export async function validateContactLease(database: D1Database, ownerId: string, contactId: string, leaseId: string, tabId: string, now = Date.now()): Promise<boolean> {
	if (!leaseId || !tabId) return false;
	const lease = await database.prepare(`SELECT leases.lease_until AS leaseUntil
		FROM contact_reservations AS leases JOIN contact_lists AS lists ON lists.id = leases.list_id
		WHERE lists.owner_user_id = ? AND leases.contact_id = ? AND leases.lease_id = ? AND leases.tab_id = ?`)
		.bind(ownerId, contactId, leaseId, tabId).first<{ leaseUntil: number }>();
	return Boolean(lease && lease.leaseUntil > now);
}
