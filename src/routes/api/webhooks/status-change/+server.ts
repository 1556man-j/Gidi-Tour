import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/supabase';
import { getBookingStatus } from '$lib/sanity/queries/booking';
import { sendPushToCustomer } from '$lib/server/push';
import { sendSimpleEmail } from '$lib/server/simpleEmail';
import type { RequestHandler } from './$types';

/**
 * Supabase calls this when you change a row in cancel_requests or tour_reviews (see STEPS.txt for the setup).
 * It tells the traveller what happened. Cancellation decisions also get an email, because they matter.
 */
export const POST: RequestHandler = async ({ request }) => {
	const secret = (env.SUPABASE_WEBHOOK_SECRET ?? '').trim();
	if (!secret || request.headers.get('x-webhook-secret') !== secret) return json({ error: 'Unauthorized.' }, { status: 401 });

	const body = await request.json().catch(() => null);
	const rec = body?.record;
	const old = body?.old_record;
	if (body?.type !== 'UPDATE' || !rec || rec.status === old?.status) return json({ ok: true });

	if (body.table === 'cancel_requests' && (rec.status === 'approved' || rec.status === 'declined')) {
		const approved = rec.status === 'approved';
		const text = approved
			? 'Your cancellation request was approved. Any refund follows our cancellation and refund policy.'
			: 'We were not able to approve your cancellation request. Please contact us if you have questions.';
		await sendPushToCustomer(rec.customer_id, {
			title: approved ? 'Cancellation approved' : 'Cancellation update',
			body: text,
			data: { type: 'booking', id: String(rec.booking_id) }
		});
		try {
			const booking: any = await getBookingStatus(String(rec.booking_id));
			if (booking?.email) {
				await sendSimpleEmail(booking.email, approved ? 'Your cancellation was approved' : 'About your cancellation request',
					approved ? 'Cancellation approved' : 'Your cancellation request', text,
					{ label: 'Read the policy', url: 'https://www.giditour.com/cancellation-refund' });
			}
		} catch (e) {
			console.error('Cancellation email failed:', e);
		}
	}

	if (body.table === 'tour_reviews' && rec.status === 'approved') {
		await sendPushToCustomer(rec.customer_id, {
			title: 'Your review is live',
			body: 'Thank you for sharing your experience with other travellers.',
			data: { type: 'booking', id: String(rec.booking_id) }
		});
	}

	return json({ ok: true });
};
