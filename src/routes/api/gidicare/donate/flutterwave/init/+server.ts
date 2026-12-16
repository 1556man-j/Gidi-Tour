import { json } from '@sveltejs/kit';
import { createFlutterwaveLink, makeTxRef } from '$lib/server/flutterwaveClient';
import { createPendingDonation } from '$lib/server/donations';
import { parseDonation, DonationRequestError } from '$lib/server/donationRequest';
import { isRateLimited, ipOf, tooManyRequests } from '$lib/server/rateLimit';
import { safeCountry, isFlutterwaveCountry } from '$lib/server/paymentRouter';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, url, locals, cookies, getClientAddress }) => {
	if (await isRateLimited(`gidicare-init:${ipOf(getClientAddress)}`, 10, 3600)) {
		return tooManyRequests();
	}

	try {
		const body = await request.json();
		const session = await locals.auth();
		const countryCode = safeCountry(cookies.get('visitor_country'));

		if (!isFlutterwaveCountry(countryCode, session?.user?.email)) {
			return json({ error: 'This payment method is not available in your country.' }, { status: 400 });
		}

		const donation = await parseDonation(body, countryCode);

		const record = await createPendingDonation({
			caseSlug: donation.caseSlug,
			name: donation.name,
			email: donation.email,
			message: donation.message,
			anonymous: donation.anonymous,
			amountGBP: donation.amountGBP,
			convertedAmount: donation.convertedAmount,
			countryCode,
			currencyCode: donation.currencyCode.toUpperCase(),
			paymentMethod: 'flutterwave',
			customerId: session?.user?.id
		});

		const redirectUrl = await createFlutterwaveLink({
			txRef: makeTxRef('donation', record._id),
			amount: donation.convertedAmount,
			currency: donation.currencyCode,
			redirectUrl: `${url.origin}/api/flutterwave/return?kind=donation&id=${encodeURIComponent(record._id)}`,
			email: donation.email,
			name: donation.name,
			description: 'GidiCare donation'
		});

		return json({ redirectUrl, donationId: record._id });
	} catch (error) {
		if (error instanceof DonationRequestError) {
			return json({ error: error.message }, { status: 400 });
		}

		console.error('Flutterwave donation initialization failed:', error);

		return json({ error: 'Could not start payment. Please try again.' }, { status: 500 });
	}
};
