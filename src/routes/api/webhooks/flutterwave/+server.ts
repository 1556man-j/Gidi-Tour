import { json } from '@sveltejs/kit';
import {
	flutterwaveSecretHash,
	parseTxRef,
	safeEqual,
	verifyFlutterwaveById
} from '$lib/server/flutterwaveClient';
import {
	settleBooking,
	settleDonation,
	settleOrder,
	toVerifiedFlutterwavePayment
} from '$lib/server/paymentSettlement';
import type { RequestHandler } from './$types';

// Flutterwave calls this when a payment finishes, even if the customer closed the tab.
// Set it in the Flutterwave dashboard: Settings > Webhooks.
//   URL:          https://giditour.com/api/webhooks/flutterwave
//   Secret hash:  the same value you put in Vercel as FLUTTERWAVE_SECRET_HASH
export const POST: RequestHandler = async ({ request, url }) => {
	const expected = flutterwaveSecretHash();
	const received = request.headers.get('verif-hash') ?? '';

	// No secret hash set, or a wrong one: refuse. (Fails closed.)
	if (!expected || !safeEqual(received, expected)) {
		return json({ error: 'Unauthorized.' }, { status: 401 });
	}

	let event: any;
	try {
		event = await request.json();
	} catch {
		return json({ error: 'Bad request.' }, { status: 400 });
	}

	// Only charge events matter. Everything else is acknowledged and ignored.
	const data = event?.data ?? event?.['event.data'];
	if (!String(event?.event ?? event?.type ?? '').toLowerCase().includes('charge') || !data?.id) {
		return json({ received: true });
	}

	const ref = parseTxRef(data.tx_ref);
	if (!ref) return json({ received: true });

	try {
		// Never trust the webhook body for the result: ask Flutterwave.
		const tx = await verifyFlutterwaveById(data.id);

		if (!tx || tx.tx_ref !== data.tx_ref) return json({ received: true });

		const verified = toVerifiedFlutterwavePayment(tx);

		if (ref.kind === 'booking') await settleBooking(ref.id, verified);
		else if (ref.kind === 'order') await settleOrder(ref.id, verified, url.origin);
		else await settleDonation(ref.id, verified);

		return json({ received: true });
	} catch (error) {
		console.error('Flutterwave webhook failed:', error);
		// A 500 makes Flutterwave try again later.
		return json({ error: 'Processing failed.' }, { status: 500 });
	}
};
