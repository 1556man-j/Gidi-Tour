import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/supabase';
import { sendPushToCustomer } from '$lib/server/push';
import type { RequestHandler } from './$types';

// Vercel runs this once a day (see vercel.json). It sends "your trip is coming up" notifications
// 7, 3 and 1 day(s) before a paid trip starts. Each reminder is sent only once per booking.
const REMINDER_DAYS = [7, 3, 1];
const DAY = 86400000;

const wording = (days: number, place: string) =>
	days === 1
		? { title: 'Your trip is tomorrow 🌍', body: `${place} starts tomorrow. Check your trip details and message your guide if you need to.` }
		: days === 3
			? { title: 'Your trip is in 3 days', body: `${place} is almost here. Tap to see your trip details.` }
			: { title: 'One week to go', body: `${place} starts in 7 days. Tap to see your trip details.` };

export const GET: RequestHandler = async ({ request }) => {
	// Vercel sends the CRON_SECRET you set as a Bearer token. Anyone else is refused.
	const secret = (env.CRON_SECRET ?? '').trim();
	if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'Unauthorized.' }, { status: 401 });

	// "Today" in Nigeria (UTC+1), so reminders match what travellers see on their calendar.
	const todayMs = Date.parse(new Date(Date.now() + 3600000).toISOString().slice(0, 10));
	const first = new Date(todayMs + Math.min(...REMINDER_DAYS) * DAY).toISOString().slice(0, 10);
	const last = new Date(todayMs + Math.max(...REMINDER_DAYS) * DAY).toISOString().slice(0, 10);

	const { data: rows, error } = await db
		.from('bookings')
		.select('id, customer_id, destination, start_date')
		.eq('payment_status', 'paid')
		.gte('start_date', first)
		.lte('start_date', `${last}T23:59:59`);
	if (error) {
		console.error('Trip reminder lookup failed:', error.message);
		return json({ error: 'Lookup failed.' }, { status: 500 });
	}

	let sent = 0;
	for (const b of rows ?? []) {
		const days = Math.round((Date.parse(String(b.start_date).slice(0, 10)) - todayMs) / DAY);
		if (!REMINDER_DAYS.includes(days) || !b.customer_id) continue;

		// Claim this reminder first. If it was already sent, the insert fails and we skip.
		const { error: claimError } = await db.from('trip_reminders').insert({ booking_id: b.id, days_before: days });
		if (claimError) continue;

		const m = wording(days, b.destination || 'Your trip');
		await sendPushToCustomer(b.customer_id, { ...m, data: { type: 'trip', id: b.id } });
		sent++;
	}
	return json({ ok: true, checked: rows?.length ?? 0, sent });
};
