import { json } from '@sveltejs/kit';
import { stripe } from '$lib/server/stripeClient';
import { StoreRequestError, prepareStoreCheckout, savePreparedOrder } from '$lib/server/storeCheckout';
import type { RequestHandler } from './$types';
import { isRateLimited, ipOf, tooManyRequests } from '$lib/server/rateLimit';
import { safeCountry } from '$lib/server/paymentRouter';

// PayPal through Stripe works only in some currencies.
const PAYPAL_CURRENCIES = ['gbp', 'eur', 'usd', 'aud', 'cad', 'chf', 'czk', 'dkk', 'hkd', 'nok', 'nzd', 'pln', 'sek', 'sgd'];

export const POST: RequestHandler = async ({ request, url, locals, cookies, getClientAddress }) => {
	if (await isRateLimited(`store-init:${ipOf(getClientAddress)}`, 20, 3600)) return tooManyRequests();

	try {
		const body = await request.json();
		const session = await locals.auth();
		const customerId = session?.user?.id;

		const countryCode = safeCountry(cookies.get('visitor_country'));
		const prep = await prepareStoreCheckout(body, countryCode);
		const { order, covered } = await savePreparedOrder(prep, 'stripe', customerId, url.origin, 'lower');

		// A gift card covered the whole order: it is already complete, no payment needed.
		if (covered) return json({ free: true, orderId: order._id });

		const currencyCode = prep.currencyCode.toLowerCase();

		const paymentIntent = await stripe.paymentIntents.create({
			amount: Math.round(prep.convertedAmount * 100),
			currency: currencyCode,
			metadata: { orderId: order._id, customerId: customerId ?? '' },
			payment_method_types: PAYPAL_CURRENCIES.includes(currencyCode) ? ['card', 'paypal'] : ['card'],
			receipt_email: prep.email
		});

		return json({
			clientSecret: paymentIntent.client_secret,
			orderId: order._id,
			paymentIntentId: paymentIntent.id
		});
	} catch (error) {
		if (error instanceof StoreRequestError) {
			return json({ error: error.message }, { status: error.status });
		}

		console.error('Stripe store checkout initialization failed:', error);

		return json({ error: 'Could not start your payment. Please try again.' }, { status: 500 });
	}
};
