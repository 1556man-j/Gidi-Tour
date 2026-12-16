import { json } from '@sveltejs/kit';
import { createFlutterwaveLink, makeTxRef } from '$lib/server/flutterwaveClient';
import { StoreRequestError, prepareStoreCheckout, savePreparedOrder } from '$lib/server/storeCheckout';
import type { RequestHandler } from './$types';
import { isRateLimited, ipOf, tooManyRequests } from '$lib/server/rateLimit';
import { safeCountry, isFlutterwaveCountry } from '$lib/server/paymentRouter';

export const POST: RequestHandler = async ({ request, url, locals, cookies, getClientAddress }) => {
	if (await isRateLimited(`store-init:${ipOf(getClientAddress)}`, 20, 3600)) return tooManyRequests();

	try {
		const body = await request.json();
		const session = await locals.auth();
		const customerId = session?.user?.id;

		const countryCode = safeCountry(cookies.get('visitor_country'));

		if (!isFlutterwaveCountry(countryCode, session?.user?.email)) {
			return json({ error: 'This payment method is not available in your country.' }, { status: 400 });
		}

		const prep = await prepareStoreCheckout(body, countryCode);
		const { order, covered } = await savePreparedOrder(prep, 'flutterwave', customerId, url.origin, 'upper');

		if (covered) return json({ free: true, orderId: order._id });

		const redirectUrl = await createFlutterwaveLink({
			txRef: makeTxRef('order', order._id),
			amount: prep.convertedAmount,
			currency: prep.currencyCode,
			redirectUrl: `${url.origin}/api/flutterwave/return?kind=order&id=${encodeURIComponent(order._id)}`,
			email: prep.email,
			name: prep.name,
			description: 'Gidi Tour store order'
		});

		return json({ redirectUrl, orderId: order._id });
	} catch (error) {
		if (error instanceof StoreRequestError) {
			return json({ error: error.message }, { status: error.status });
		}

		console.error('Flutterwave store checkout initialization failed:', error);

		return json({ error: 'Could not start your payment. Please try again.' }, { status: 500 });
	}
};
