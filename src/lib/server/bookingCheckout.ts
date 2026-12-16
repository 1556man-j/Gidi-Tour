import { createPendingBooking } from '$lib/sanity/queries/booking';
import { buildVerifiedBooking, BookingValidationError } from '$lib/server/bookingPricing';
import { markFailed } from '$lib/server/paymentRecords';
import { settleBooking } from '$lib/server/paymentSettlement';
import { GiftCardError, holdGiftCard, planGiftUse, type GiftPlan } from '$lib/server/giftCards';

type Verified = Awaited<ReturnType<typeof buildVerifiedBooking>>;

export interface PreparedBooking {
	verified: Verified;
	currencyCode: string; // what the customer pays in
	convertedAmount: number; // what is left to pay after a gift card
	gift: GiftPlan | null;
}

/** Prices the booking on the server, then applies a gift card code if one was entered. */
export async function prepareBooking(body: any, countryCode: string): Promise<PreparedBooking> {
	const verified = await buildVerifiedBooking(body, countryCode);

	const code = typeof body?.giftCode === 'string' ? body.giftCode.trim() : '';
	let gift: GiftPlan | null = null;

	if (code) {
		try {
			gift = await planGiftUse(code, verified.amountGBP, countryCode);
		} catch (error) {
			if (error instanceof GiftCardError) throw new BookingValidationError(error.message);
			throw error;
		}
	}

	return {
		verified,
		currencyCode: gift ? gift.currencyCode : verified.currencyCode,
		convertedAmount: gift ? gift.convertedAmount : verified.convertedAmount,
		gift
	};
}

/**
 * Saves the pending booking and reserves the gift card amount. If the card covers the
 * whole booking it is confirmed right here and `covered` is true.
 */
export async function savePreparedBooking(
	prep: PreparedBooking,
	provider: 'stripe' | 'flutterwave',
	customerId: string,
	currencyCase: 'lower' | 'upper'
) {
	const covered = prep.convertedAmount <= 0 && prep.gift !== null;

	if (prep.convertedAmount <= 0 && !covered) {
		throw new BookingValidationError('Invalid payment amount.');
	}

	const booking = await createPendingBooking({
		...prep.verified,
		convertedAmount: prep.convertedAmount,
		currencyCode:
			currencyCase === 'lower' ? prep.currencyCode.toLowerCase() : prep.currencyCode.toUpperCase(),
		customerId,
		paymentMethod: covered ? 'giftcard' : provider,
		giftCardId: prep.gift?.quote.card.id,
		giftAppliedGbp: prep.gift?.quote.appliedGbp
	});

	if (prep.gift) {
		const held = await holdGiftCard(
			prep.gift.quote.card.id,
			prep.gift.quote.appliedGbp,
			'booking',
			booking._id
		);

		if (!held) {
			await markFailed('bookings', booking._id);
			throw new BookingValidationError('The gift card balance just changed. Please try again.');
		}
	}

	if (covered) {
		await settleBooking(booking._id, {
			provider: 'giftcard',
			paymentId: prep.gift!.quote.card.id,
			status: 'paid',
			amountMinor: 0,
			currency: prep.currencyCode
		});
	}

	return { booking, covered };
}
