import { getStoreProducts } from '$lib/sanity/queries/store';
import { createPendingOrder, type StoreOrderItemInput } from '$lib/sanity/queries/storeOrder';
import { getChargeAmount } from '$lib/server/chargeAmount';
import { effectivePrice } from '$lib/storePricing';
import { stockProblem } from '$lib/server/stockCheck';
import { urlFor } from '$lib/sanity/client';
import { markFailed } from '$lib/server/paymentRecords';
import { settleOrder } from '$lib/server/paymentSettlement';
import {
	GiftCardError,
	holdGiftCard,
	parseGiftDetails,
	planGiftUse,
	usdToGbp,
	type GiftPlan
} from '$lib/server/giftCards';

export class StoreRequestError extends Error {
	constructor(
		message: string,
		public status = 400
	) {
		super(message);
	}
}

export interface PreparedStoreCheckout {
	name: string;
	email: string;
	items: StoreOrderItemInput[];
	subtotal: number; // GBP, before any gift card
	shipping: { address: string; city: string; country: string; postcode: string } | null;
	countryCode: string;
	currencyCode: string; // what the customer pays in
	convertedAmount: number; // what is left to pay after a gift card, in that currency
	gift: GiftPlan | null;
}

/**
 * Everything every store payment route needs, worked out on the server:
 * re-prices each item from Sanity, checks stock, builds gift card lines, and applies
 * a gift card code if one was entered. Nothing the browser sends about prices is trusted.
 */
export async function prepareStoreCheckout(body: any, countryCode: string): Promise<PreparedStoreCheckout> {
	const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 120) : '';
	const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase().slice(0, 200) : '';

	if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
		throw new StoreRequestError('Please enter a valid name and email.');
	}

	if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 30) {
		throw new StoreRequestError('Missing required order fields.');
	}

	const products = await getStoreProducts();
	const productBySlug = new Map(products.map((p) => [p.slug.current, p]));

	const items: StoreOrderItemInput[] = [];

	for (const raw of body.items) {
		const product = productBySlug.get(raw?.id);

		if (!product) {
			throw new StoreRequestError('One of the items in your cart is no longer available.');
		}

		if (product.category === 'giftcard') {
			try {
				const gift = parseGiftDetails(raw.gift, name);
				const gbp = await usdToGbp(gift.amountUsd);

				items.push({
					id: product.slug.current,
					category: 'giftcard',
					title: product.title,
					price: gbp,
					quantity: 1,
					variant: `$${gift.amountUsd} for ${gift.recipientName}`,
					gift,
					giftCountry: product.countryCode,
					imageUrl: product.image ? urlFor(product.image).width(1200).url() : undefined
				});
			} catch (error) {
				if (error instanceof GiftCardError) throw new StoreRequestError(error.message);
				throw error;
			}
			continue;
		}

		const quantity = product.category === 'magazine' ? 1 : Math.floor(Number(raw.quantity));

		if (!Number.isFinite(quantity) || quantity < 1 || quantity > 20) {
			throw new StoreRequestError('Invalid item quantity.');
		}

		const stockMessage = stockProblem(
			product,
			typeof raw.variant === 'string' ? raw.variant : undefined,
			quantity
		);
		if (stockMessage) throw new StoreRequestError(stockMessage, 409);

		items.push({
			id: product.slug.current,
			category: product.category,
			title: product.title,
			price: effectivePrice(product),
			quantity,
			variant: typeof raw.variant === 'string' ? raw.variant : undefined
		});
	}

	const giftLines = items.filter((i) => i.category === 'giftcard');
	if (giftLines.length > 10) throw new StoreRequestError('You can buy up to 10 gift cards in one order.');

	const subtotal = Math.round(items.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100) / 100;

	if (subtotal <= 0) {
		throw new StoreRequestError('This order is free, so no payment is needed.');
	}

	// Shipping (only for merchandise)
	let shipping: PreparedStoreCheckout['shipping'] = null;

	if (items.some((item) => item.category === 'merchandise')) {
		const s = body.shipping;
		if (!s?.address?.trim() || !s?.city?.trim() || !s?.country?.trim() || !s?.postcode?.trim()) {
			throw new StoreRequestError('Shipping details are required for this order.');
		}
		shipping = {
			address: s.address.trim(),
			city: s.city.trim(),
			country: s.country.trim(),
			postcode: s.postcode.trim()
		};
	}

	// Gift card code, if any. A gift card can never pay for another gift card.
	let gift: GiftPlan | null = null;
	const code = typeof body.giftCode === 'string' ? body.giftCode.trim() : '';

	if (code) {
		if (giftLines.length > 0) {
			throw new StoreRequestError("A gift card can't be used to buy another gift card. Remove the code, or the gift card from your cart.");
		}
		try {
			gift = await planGiftUse(code, subtotal, countryCode);
		} catch (error) {
			if (error instanceof GiftCardError) throw new StoreRequestError(error.message);
			throw error;
		}
	}

	const charge = gift
		? { currencyCode: gift.currencyCode, convertedAmount: gift.convertedAmount }
		: await getChargeAmount(subtotal, countryCode);

	return {
		name,
		email,
		items,
		subtotal,
		shipping,
		countryCode,
		currencyCode: charge.currencyCode,
		convertedAmount: charge.convertedAmount,
		gift
	};
}

/**
 * Saves the pending order and reserves the gift card amount. If the card covers
 * everything, the order is completed right here and `covered` is true.
 */
export async function savePreparedOrder(
	prep: PreparedStoreCheckout,
	provider: 'stripe' | 'flutterwave',
	customerId: string | undefined,
	origin: string,
	currencyCase: 'lower' | 'upper'
) {
	const covered = prep.convertedAmount <= 0 && prep.gift !== null;

	if (prep.convertedAmount <= 0 && !covered) {
		throw new StoreRequestError('Invalid payment amount.');
	}

	const order = await createPendingOrder({
		items: prep.items,
		subtotal: prep.subtotal,
		name: prep.name,
		email: prep.email,
		shipping: prep.shipping,
		convertedAmount: prep.convertedAmount,
		countryCode: prep.countryCode,
		currencyCode: currencyCase === 'lower' ? prep.currencyCode.toLowerCase() : prep.currencyCode.toUpperCase(),
		paymentMethod: covered ? 'giftcard' : provider,
		customerId,
		giftCardId: prep.gift?.quote.card.id,
		giftAppliedGbp: prep.gift?.quote.appliedGbp
	});

	if (prep.gift) {
		const held = await holdGiftCard(
			prep.gift.quote.card.id,
			prep.gift.quote.appliedGbp,
			'order',
			order._id
		);

		if (!held) {
			await markFailed('store_orders', order._id);
			throw new StoreRequestError('The gift card balance just changed. Please try again.', 409);
		}
	}

	if (covered) {
		await settleOrder(
			order._id,
			{
				provider: 'giftcard',
				paymentId: prep.gift!.quote.card.id,
				status: 'paid',
				amountMinor: 0,
				currency: prep.currencyCode
			},
			origin
		);
	}

	return { order, covered };
}
