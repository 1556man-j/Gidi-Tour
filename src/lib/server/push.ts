import { db } from '$lib/server/supabase';

const EXPO_PUSH = 'https://exp.host/--/api/v2/push/send';

export interface PushMessage {
	title: string;
	body: string;
	/** Where the app should go when the notification is tapped, e.g. { type: 'chat', id: '...' } */
	data?: Record<string, string>;
}

/** Sends to Expo in batches of 100 and removes tokens of phones that uninstalled the app. Returns how many were accepted. */
async function postToExpo(tokens: string[], msg: PushMessage): Promise<number> {
	let accepted = 0;
	for (let i = 0; i < tokens.length; i += 100) {
		const chunk = tokens.slice(i, i + 100);
		const res = await fetch(EXPO_PUSH, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify(
				chunk.map((to) => ({ to, title: msg.title, body: msg.body, data: msg.data ?? {}, sound: 'default', channelId: 'default', priority: 'high' }))
			)
		});
		if (!res.ok) {
			console.error('Expo push failed:', res.status);
			continue;
		}
		const result = (await res.json().catch(() => null)) as { data?: { status: string; details?: { error?: string } }[] } | null;
		const statuses = result?.data ?? [];
		accepted += statuses.filter((t) => t.status === 'ok').length;
		const dead = statuses
			.map((t, idx) => (t.status === 'error' && t.details?.error === 'DeviceNotRegistered' ? chunk[idx] : null))
			.filter(Boolean) as string[];
		if (dead.length) await db.from('push_tokens').delete().in('token', dead);
	}
	return accepted;
}

/**
 * Sends a push notification to every phone this customer is signed in on, through Expo's free push service.
 * It NEVER throws: a push problem must not break a booking, a chat message or an email.
 */
export async function sendPushToCustomer(customerId: string | null | undefined, msg: PushMessage) {
	try {
		if (!customerId) return;
		const { data: rows } = await db.from('push_tokens').select('token').eq('customer_id', customerId);
		const tokens = (rows ?? []).map((r: { token: string }) => r.token).filter(Boolean);
		if (!tokens.length) return;

		await postToExpo(tokens, msg);
	} catch (e) {
		console.error('Push failed:', e);
	}
}

/** For people we only know by email (guides). Finds their app account and pushes to it. */
export async function sendPushToEmail(email: string | null | undefined, msg: PushMessage) {
	try {
		if (!email) return;
		const { data } = await db.from('customers').select('id').eq('email', email.toLowerCase()).maybeSingle();
		await sendPushToCustomer(data?.id, msg);
	} catch (e) {
		console.error('Push by email failed:', e);
	}
}

export async function pushBookingConfirmed(bookingId: string, destination?: string) {
	try {
		const { data } = await db.from('bookings').select('customer_id').eq('id', bookingId).maybeSingle();
		await sendPushToCustomer(data?.customer_id, {
			title: 'Booking confirmed 🎉',
			body: destination ? `Your trip to ${destination} is booked and paid. Tap to see it.` : 'Your trip is booked and paid. Tap to see it.',
			data: { type: 'booking', id: bookingId }
		});
	} catch (e) {
		console.error('Booking push failed:', e);
	}
}

/** For announcements only: reaches just the phones that switched "Offers and news" on. Returns how many were sent. */
export async function sendPushToMarketing(msg: PushMessage): Promise<number> {
	try {
		const { data: rows } = await db.from('push_tokens').select('token').eq('marketing', true).limit(20000);
		const tokens = (rows ?? []).map((r: { token: string }) => r.token).filter(Boolean);
		return tokens.length ? await postToExpo(tokens, msg) : 0;
	} catch (e) {
		console.error('Announcement push failed:', e);
		return 0;
	}
}
