import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { releaseStaleHolds, sendDueGiftCards } from '$lib/server/giftCards';
import type { RequestHandler } from './$types';

// Runs once a day (vercel.json): emails gift cards whose send date has come, and gives back
// gift card money held by checkouts that were never finished.
export const GET: RequestHandler = async ({ request }) => {
	const secret = (env.CRON_SECRET ?? '').trim();
	if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
		return json({ error: 'Unauthorized.' }, { status: 401 });
	}

	try {
		const sent = await sendDueGiftCards();
		const released = await releaseStaleHolds(45);
		return json({ sent, released });
	} catch (error) {
		console.error('Gift card cron failed:', error);
		return json({ error: 'Failed.' }, { status: 500 });
	}
};
