import { json } from '@sveltejs/kit';
import { stripe } from '$lib/server/stripeClient';
import { BookingValidationError, paymentMethodTypesFor } from '$lib/server/bookingPricing';
import { prepareBooking, savePreparedBooking } from '$lib/server/bookingCheckout';
import type { RequestHandler } from './$types';
import { isRateLimited, ipOf, tooManyRequests } from '$lib/server/rateLimit';
import { safeCountry } from '$lib/server/paymentRouter';

export const POST: RequestHandler = async ({ request, locals, cookies, getClientAddress }) => {
	if (await isRateLimited(`book-init:${ipOf(getClientAddress)}`, 20, 3600)) return tooManyRequests();

	try {
		const body = await request.json();

		const session = await locals.auth();
		const customerId = session?.user?.id;

		// Booking needs an account (the /book page already requires login).
		if (!customerId) {
			return json({ error: 'Please log in to complete your booking.' }, { status: 401 });
		}

		const countryCode = safeCountry(cookies.get('visitor_country'));
		const prep = await prepareBooking(body, countryCode);
		const { booking, covered } = await savePreparedBooking(prep, 'stripe', customerId, 'lower');

		// A gift card covered the whole booking: it is already confirmed, no payment needed.
		if (covered) return json({ free: true, bookingId: booking._id });

		const currencyCode = prep.currencyCode.toLowerCase();

		// Stripe expects the smallest currency unit.
		const amountInMinorUnits = Math.round(prep.convertedAmount * 100);

		const paymentIntent = await stripe.paymentIntents.create({
			amount: amountInMinorUnits,
			currency: currencyCode,

			metadata: {
				bookingId: booking._id,
				customerId: customerId ?? ''
			},

			payment_method_types: paymentMethodTypesFor(currencyCode),

			receipt_email: prep.verified.email
		});

		return json({
			clientSecret: paymentIntent.client_secret,
			bookingId: booking._id,
			paymentIntentId: paymentIntent.id
		});
	} catch (error) {
		if (error instanceof BookingValidationError) {
			return json({ error: error.message }, { status: 400 });
		}

		console.error('Stripe booking initialization failed:', error);

		return json({ error: 'Could not start your payment. Please try again.' }, { status: 500 });
	}
};
