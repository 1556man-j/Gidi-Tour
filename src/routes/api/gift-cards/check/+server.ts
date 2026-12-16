import { json } from '@sveltejs/kit';
import { findGiftCard, giftCardProblem } from '$lib/server/giftCards';
import { isRateLimited, ipOf, tooManyRequests } from '$lib/server/rateLimit';
import type { RequestHandler } from './$types';

// Checks a gift card code and says how much is on it. Used by the "Have a gift card?" box at checkout.
// Rate limited hard so nobody can guess codes.
export const POST: RequestHandler = async ({ request, getClientAddress }) => {
	if (await isRateLimited(`giftcheck:${ipOf(getClientAddress)}`, 15, 3600)) return tooManyRequests();

	const body = await request.json().catch(() => null);
	const card = await findGiftCard(String(body?.code ?? ''));
	const problem = giftCardProblem(card);

	if (problem) return json({ valid: false, error: problem }, { status: 200 });

	return json({
		valid: true,
		balanceGbp: Number(card!.balance_gbp),
		expiresAt: card!.expires_at
	});
};
