import { json } from '@sveltejs/kit';
import { createFlutterwaveLink, makeTxRef } from '$lib/server/flutterwaveClient';
import { BookingValidationError } from '$lib/server/bookingPricing';
import { prepareBooking, savePreparedBooking } from '$lib/server/bookingCheckout';
import type { RequestHandler } from './$types';
import { isRateLimited, ipOf, tooManyRequests } from '$lib/server/rateLimit';
import { safeCountry, isFlutterwaveCountry } from '$lib/server/paymentRouter';

export const POST: RequestHandler = async ({ request, url, locals, cookies, getClientAddress }) => {
	if (await isRateLimited(`book-init:${ipOf(getClientAddress)}`, 20, 3600)) return tooManyRequests();

	try {
		const body = await request.json();

		const session = await locals.auth();
		const customerId = session?.user?.id;

		if (!customerId) {
			return json({ error: 'Please log in to complete your booking.' }, { status: 401 });
		}

		const countryCode = safeCountry(cookies.get('visitor_country'));

		if (!isFlutterwaveCountry(countryCode, session?.user?.email)) {
			return json({ error: 'This payment method is not available in your country.' }, { status: 400 });
		}

		const prep = await prepareBooking(body, countryCode);
		const { booking, covered } = await savePreparedBooking(prep, 'flutterwave', customerId, 'upper');

		if (covered) return json({ free: true, bookingId: booking._id });

		const redirectUrl = await createFlutterwaveLink({
			txRef: makeTxRef('booking', booking._id),
			amount: prep.convertedAmount,
			currency: prep.currencyCode,
			redirectUrl: `${url.origin}/api/flutterwave/return?kind=booking&id=${encodeURIComponent(booking._id)}`,
			email: prep.verified.email,
			name: prep.verified.name,
			description: `Gidi Tour booking: ${prep.verified.destination ?? 'trip'}`
		});

		return json({ redirectUrl, bookingId: booking._id });
	} catch (error) {
		if (error instanceof BookingValidationError) {
			return json({ error: error.message }, { status: 400 });
		}

		console.error('Flutterwave booking initialization failed:', error);

		return json({ error: 'Could not start your payment. Please try again.' }, { status: 500 });
	}
};
