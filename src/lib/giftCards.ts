// Gift card settings shared by the website pages and the server. Change them here.
// Buyers see amounts in USD. The card itself is worth the equivalent in GBP (the
// currency every tour and store price is set in), fixed at the moment of purchase.

export const GIFT_TIERS_USD = [
	{ amount: 25, name: 'Gidi Starter', use: 'A small gift: a magazine, a guide or merch' },
	{ amount: 50, name: 'Taste of Gidi', use: 'A food experience, or a magazine and tote bundle' },
	{ amount: 117, name: 'Local Explorer', use: 'Matches the Ghana tour starting price' },
	{ amount: 260, name: 'Go Curious', use: 'Matches the Kenya tour starting price' },
	{ amount: 500, name: 'The Grand Journey', use: 'Weddings, anniversaries and private tours' }
] as const;

export const GIFT_MIN_USD = 20;
export const GIFT_MAX_USD = 2000;
export const GIFT_VALID_MONTHS = 12;
// Cards can be scheduled up to a year ahead.
export const GIFT_MAX_SEND_DAYS = 365;

export const GIFT_ITEM_CATEGORY = 'giftcard' as const;

export interface GiftDetails {
	amountUsd: number;
	recipientName: string;
	recipientEmail: string;
	senderName: string;
	message?: string;
	sendDate?: string; // YYYY-MM-DD, empty or missing means "send now"
}

/** Code format GIDI-XX-XXXX-XXXX. Spaces, dashes and case are ignored when someone types it. */
export function normaliseGiftCode(input: string | null | undefined): string {
	const raw = (input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
	// GIDI + 2 letter country + 8 characters = 14
	if (raw.length !== 14 || !raw.startsWith('GIDI')) return '';
	return `GIDI-${raw.slice(4, 6)}-${raw.slice(6, 10)}-${raw.slice(10, 14)}`;
}
