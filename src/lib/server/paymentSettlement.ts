import { getBookingStatus } from '$lib/sanity/queries/booking';
import { getOrderStatus } from '$lib/sanity/queries/storeOrder';
import { sendBookingConfirmationEmails } from '$lib/server/bookingEmail';
import { pushBookingConfirmed } from '$lib/server/push';
import { sendStoreOrderConfirmationEmails } from '$lib/server/storeEmail';
import { buildDownloadLinks } from '$lib/server/magazineDownload';
import { getDonationStatus } from '$lib/server/donations';
import { sendGidiCareDonationEmails } from '$lib/server/gidicareEmail';
import { getGidiCareCaseTitle } from '$lib/sanity/queries/gidicare';
import { fetchDlocalPayment } from '$lib/server/dlocalVerify';
import {
	makeTxRef,
	verifyFlutterwaveByRef,
	type FlutterwaveTransaction
} from '$lib/server/flutterwaveClient';
import {
	confirmGiftHold,
	createGiftCardsForOrder,
	sendDueGiftCards
} from '$lib/server/giftCards';
import {
	claimPaid,
	claimEmail,
	releaseEmail,
	markFailed,
	markReview,
	type PaymentTable
} from '$lib/server/paymentRecords';

/**
 * A payment as confirmed by the provider itself (Stripe's signed webhook, or
 * dLocal's own API). The browser returning to the site is never used.
 */
export interface VerifiedPayment {
	provider: 'stripe' | 'dlocal' | 'flutterwave' | 'giftcard';
	paymentId: string;
	status: 'paid' | 'failed' | 'pending';
	amountMinor: number; // smallest unit, e.g. pence or kobo
	currency: string;
}

export type SettleResult = 'paid' | 'failed' | 'pending' | 'review' | 'not_found';

// The amount and currency saved when the payment was created must equal what was
// actually paid. This guards against any mismatch between what we asked for and
// what the provider collected.
function amountMatches(
	record: { convertedAmount?: number | string; currencyCode?: string },
	payment: VerifiedPayment
) {
	const expected = Number(record.convertedAmount);

	if (!Number.isFinite(expected) || !record.currencyCode) return false;

	return (
		Math.round(expected * 100) === payment.amountMinor &&
		record.currencyCode.toUpperCase() === payment.currency.toUpperCase()
	);
}

function paidDetails(payment: VerifiedPayment) {
	return {
		amountMinor: payment.amountMinor,
		currency: payment.currency.toUpperCase(),
		stripePaymentIntentId: payment.provider === 'stripe' ? payment.paymentId : undefined,
		dlocalPaymentId: payment.provider === 'dlocal' ? payment.paymentId : undefined,
		flutterwavePaymentId: payment.provider === 'flutterwave' ? payment.paymentId : undefined
	};
}

async function settle(
	table: PaymentTable,
	id: string,
	payment: VerifiedPayment,
	load: (id: string) => Promise<any>,
	sendEmails: (record: any) => Promise<void>
): Promise<SettleResult> {
	const record = await load(id);

	if (!record) return 'not_found';

	if (payment.status === 'failed') {
		await markFailed(table, id);
		return 'failed';
	}

	if (payment.status !== 'paid') return 'pending';

	if (record.paymentStatus !== 'paid') {
		if (!amountMatches(record, payment)) {
			console.error(
				`PAYMENT MISMATCH on ${table} ${id}: expected ${record.convertedAmount} ${record.currencyCode}, ` +
					`provider reports ${payment.amountMinor / 100} ${payment.currency}. Held for review.`
			);
			await markReview(table, id);
			return 'review';
		}

		await claimPaid(table, id, paidDetails(payment));
	}

	// The money is in (or the gift card covered it all): a gift card hold becomes permanent.
	if (table !== 'donations') await confirmGiftHold(table === 'bookings' ? 'booking' : 'order', id);

	// Only one caller can win this, so the customer gets exactly one set of emails.
	if (await claimEmail(table, id)) {
		try {
			await sendEmails(await load(id));
		} catch (error) {
			await releaseEmail(table, id);
			throw error;
		}
	}

	return 'paid';
}

export function settleBooking(bookingId: string, payment: VerifiedPayment) {
	return settle('bookings', bookingId, payment, getBookingStatus, async (booking) => {
		await pushBookingConfirmed(booking._id, booking.destination);
		await sendBookingConfirmationEmails({
			name: booking.name,
			email: booking.email,
			amountGBP: booking.amountGBP,
			amountCharged: booking.amountCharged,
			currency: booking.currency,
			paymentMethod: payment.provider,
			bookingId: booking._id,
			destination: booking.destination,
			startDate: booking.startDate,
			endDate: booking.endDate,
			travelers: booking.travelers,
			tours: booking.tours || []
		});
	});
}

export function settleOrder(orderId: string, payment: VerifiedPayment, origin: string) {
	return settle('store_orders', orderId, payment, getOrderStatus, async (order) => {
		// Gift cards bought in this order are created (once) and emailed to the recipients.
		const cards = await createGiftCardsForOrder(order);
		if (cards.length > 0) await sendDueGiftCards();

		const downloadLinks = await buildDownloadLinks(origin, order);

		await sendStoreOrderConfirmationEmails({
			name: order.name,
			email: order.email,
			orderId: order._id,
			items: order.items || [],
			subtotal: order.subtotal,
			amountCharged: order.amountCharged,
			currency: order.currency,
			paymentMethod: payment.provider,
			shipping: order.shipping,
			downloadLinks
		});
	});
}

export function settleDonation(donationId: string, payment: VerifiedPayment) {
	return settle('donations', donationId, payment, getDonationStatus, async (donation) => {
		const caseTitle = donation.caseSlug
			? await getGidiCareCaseTitle(donation.caseSlug)
			: undefined;

		await sendGidiCareDonationEmails({
			donationId: donation._id,
			name: donation.donorName,
			email: donation.email,
			message: donation.message,
			anonymous: Boolean(donation.anonymous),
			amountGBP: Number(donation.amountGbp ?? donation.amountGBP),
			amountCharged: donation.amountCharged,
			currency: donation.currency,
			paymentMethod: payment.provider,
			caseSlug: donation.caseSlug,
			caseTitle
		});
	});
}

// ---------------------------------------------------------------------------
// dLocal helpers
// ---------------------------------------------------------------------------

const DLOCAL_FAILED = ['REJECTED', 'CANCELLED', 'EXPIRED'];

export function toVerifiedDlocalPayment(payment: {
	id: string;
	status: string;
	amount: number;
	currency: string;
}): VerifiedPayment {
	return {
		provider: 'dlocal',
		paymentId: payment.id,
		status:
			payment.status === 'PAID' ? 'paid' : DLOCAL_FAILED.includes(payment.status) ? 'failed' : 'pending',
		amountMinor: Math.round(payment.amount * 100),
		currency: payment.currency
	};
}

/**
 * Called when the customer lands on the confirmation page and the booking is
 * still pending. Asks dLocal directly (server to server), so a late or missing
 * webhook no longer leaves a paid customer stuck on "pending".
 */
export async function reconcileDlocalBooking(booking: any) {
	if (!booking || booking.paymentMethod !== 'dlocal') return booking;
	if (booking.paymentStatus !== 'pending' || !booking.dlocalPaymentId) return booking;

	try {
		const payment = await fetchDlocalPayment(booking.dlocalPaymentId);

		if (payment) await settleBooking(booking._id, toVerifiedDlocalPayment(payment));
	} catch (error) {
		console.error('dLocal booking reconcile failed:', error);
	}

	return (await getBookingStatus(booking._id)) ?? booking;
}

export async function reconcileDlocalOrder(order: any, origin: string) {
	if (!order || order.paymentMethod !== 'dlocal') return order;
	if (order.paymentStatus !== 'pending' || !order.dlocalPaymentId) return order;

	try {
		const payment = await fetchDlocalPayment(order.dlocalPaymentId);

		if (payment) await settleOrder(order._id, toVerifiedDlocalPayment(payment), origin);
	} catch (error) {
		console.error('dLocal order reconcile failed:', error);
	}

	return (await getOrderStatus(order._id)) ?? order;
}

export async function reconcileDlocalDonation(donation: any) {
	if (!donation || donation.paymentMethod !== 'dlocal') return donation;
	if (donation.paymentStatus !== 'pending' || !donation.dlocalPaymentId) return donation;

	try {
		const payment = await fetchDlocalPayment(donation.dlocalPaymentId);

		if (payment) await settleDonation(donation._id, toVerifiedDlocalPayment(payment));
	} catch (error) {
		console.error('dLocal donation reconcile failed:', error);
	}

	return (await getDonationStatus(donation._id)) ?? donation;
}

// ---------------------------------------------------------------------------
// Flutterwave helpers
// ---------------------------------------------------------------------------

export function toVerifiedFlutterwavePayment(tx: FlutterwaveTransaction): VerifiedPayment {
	const status = String(tx.status).toLowerCase();

	return {
		provider: 'flutterwave',
		paymentId: String(tx.id),
		status: status === 'successful' ? 'paid' : status === 'failed' ? 'failed' : 'pending',
		// Flutterwave reports the amount we asked for in whole currency units.
		amountMinor: Math.round(Number(tx.amount) * 100),
		currency: tx.currency
	};
}

async function latestFlutterwave(kind: 'booking' | 'order' | 'donation', id: string) {
	const tx = await verifyFlutterwaveByRef(makeTxRef(kind, id));
	return tx && tx.tx_ref === makeTxRef(kind, id) ? tx : null;
}

// ---------------------------------------------------------------------------
// One place that asks the right provider about a payment that is still "pending".
// The confirmation pages and the app's status checks call these.
// ---------------------------------------------------------------------------

async function reconcileBookingLoose(booking: any): Promise<any> {
	if (!booking) return booking;
	if (booking.paymentMethod === 'dlocal') return reconcileDlocalBooking(booking);
	if (booking.paymentMethod !== 'flutterwave' || booking.paymentStatus !== 'pending') return booking;

	try {
		const tx = await latestFlutterwave('booking', booking._id);
		if (tx) await settleBooking(booking._id, toVerifiedFlutterwavePayment(tx));
	} catch (error) {
		console.error('Flutterwave booking reconcile failed:', error);
	}

	return (await getBookingStatus(booking._id)) ?? booking;
}

async function reconcileOrderLoose(order: any, origin: string): Promise<any> {
	if (!order) return order;
	if (order.paymentMethod === 'dlocal') return reconcileDlocalOrder(order, origin);
	if (order.paymentMethod !== 'flutterwave' || order.paymentStatus !== 'pending') return order;

	try {
		const tx = await latestFlutterwave('order', order._id);
		if (tx) await settleOrder(order._id, toVerifiedFlutterwavePayment(tx), origin);
	} catch (error) {
		console.error('Flutterwave order reconcile failed:', error);
	}

	return (await getOrderStatus(order._id)) ?? order;
}

async function reconcileDonationLoose(donation: any): Promise<any> {
	if (!donation) return donation;
	if (donation.paymentMethod === 'dlocal') return reconcileDlocalDonation(donation);
	if (donation.paymentMethod !== 'flutterwave' || donation.paymentStatus !== 'pending') return donation;

	try {
		const tx = await latestFlutterwave('donation', donation._id);
		if (tx) await settleDonation(donation._id, toVerifiedFlutterwavePayment(tx));
	} catch (error) {
		console.error('Flutterwave donation reconcile failed:', error);
	}

	return (await getDonationStatus(donation._id)) ?? donation;
}

// Typed wrappers: they hand back the same type they were given, so a page that already
// checked "not null" keeps that knowledge after the call.
export async function reconcileBooking<T>(booking: T): Promise<T> {
	return (await reconcileBookingLoose(booking)) as T;
}

export async function reconcileOrder<T>(order: T, origin: string): Promise<T> {
	return (await reconcileOrderLoose(order, origin)) as T;
}

export async function reconcileDonation<T>(donation: T): Promise<T> {
	return (await reconcileDonationLoose(donation)) as T;
}
