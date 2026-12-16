import { redirect } from '@sveltejs/kit';
import { makeTxRef, verifyFlutterwaveById, type FlutterwaveKind } from '$lib/server/flutterwaveClient';
import {
	settleBooking,
	settleDonation,
	settleOrder,
	toVerifiedFlutterwavePayment
} from '$lib/server/paymentSettlement';
import type { RequestHandler } from './$types';

// Flutterwave sends the customer back here after the payment page, with ?status=...&tx_ref=...&transaction_id=...
// We never trust those words. If there is a transaction id we ask Flutterwave directly, and only then
// mark the payment as paid. The webhook (api/webhooks/flutterwave) does the same, so a closed tab is fine.
const KINDS: FlutterwaveKind[] = ['booking', 'order', 'donation'];

function destination(kind: FlutterwaveKind, id: string) {
	const q = encodeURIComponent(id);
	if (kind === 'booking') return `/book/confirmation?bookingId=${q}`;
	if (kind === 'order') return `/store/confirmation?orderId=${q}`;
	return `/gidicare/thank-you?donationId=${q}`;
}

function home(kind: FlutterwaveKind | null) {
	return kind === 'booking' ? '/book' : kind === 'order' ? '/store' : '/gidicare';
}

async function handle(url: URL): Promise<never> {
	const kind = KINDS.find((k) => k === url.searchParams.get('kind')) ?? null;
	const id = url.searchParams.get('id') ?? '';

	if (!kind || !id) throw redirect(303, home(kind));

	const transactionId = url.searchParams.get('transaction_id');

	if (transactionId) {
		try {
			const tx = await verifyFlutterwaveById(transactionId);

			// The transaction must belong to THIS record, or it is ignored.
			if (tx && tx.tx_ref === makeTxRef(kind, id)) {
				const verified = toVerifiedFlutterwavePayment(tx);

				if (kind === 'booking') await settleBooking(id, verified);
				else if (kind === 'order') await settleOrder(id, verified, url.origin);
				else await settleDonation(id, verified);
			}
		} catch (error) {
			// The confirmation page checks again, so a hiccup here does not lose the payment.
			console.error('Flutterwave return settle failed:', error);
		}
	}

	throw redirect(303, destination(kind, id));
}

export const GET: RequestHandler = ({ url }) => handle(url);
export const POST: RequestHandler = ({ url }) => handle(url);
