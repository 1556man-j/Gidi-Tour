import { error } from '@sveltejs/kit';
import { findGiftCard } from '$lib/server/giftCards';
import { isRateLimited, ipOf } from '$lib/server/rateLimit';
import { normaliseGiftCode } from '$lib/giftCards';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, getClientAddress, setHeaders }) => {
	// Anyone holding the code can already spend it, so this page shows the same card to them.
	// Rate limited so codes cannot be guessed by trying many addresses.
	if (await isRateLimited(`giftview:${ipOf(getClientAddress)}`, 30, 3600)) {
		throw error(429, 'Too many tries. Please wait a little and try again.');
	}

	setHeaders({ 'cache-control': 'no-store', 'x-robots-tag': 'noindex' });

	const code = normaliseGiftCode(params.code);
	const card = code ? await findGiftCard(code) : null;

	if (!card || card.status !== 'active') throw error(404, 'Gift card not found.');

	return {
		card: {
			code: card.code,
			imageUrl: card.image_url,
			faceUsd: Number(card.face_usd),
			balanceGbp: Number(card.balance_gbp),
			initialGbp: Number(card.initial_gbp),
			recipientName: card.recipient_name,
			senderName: card.sender_name,
			message: card.message,
			expiresAt: card.expires_at,
			expired: new Date(card.expires_at).getTime() <= Date.now()
		}
	};
};
