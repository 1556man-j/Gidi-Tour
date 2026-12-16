import { Resend } from 'resend';
import { RESEND_API_KEY, RESEND_FROM_EMAIL } from '$env/static/private';
import { db, unwrap } from '$lib/server/supabase';
import { getVisitorCurrency } from '$lib/server/geoCurrency';
import { getChargeAmount } from '$lib/server/chargeAmount';
import {
	GIFT_MAX_SEND_DAYS,
	GIFT_MAX_USD,
	GIFT_MIN_USD,
	GIFT_VALID_MONTHS,
	normaliseGiftCode,
	type GiftDetails
} from '$lib/giftCards';
import { esc } from '$lib/server/simpleEmail';
import { SITE_URL } from '$lib/server/siteUrl';

const resend = new Resend(RESEND_API_KEY);

export class GiftCardError extends Error {}

const round2 = (n: number) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------------------
// Buying
// ---------------------------------------------------------------------------

/** What a USD gift card is worth in GBP today. Refuses to guess if the rate is missing. */
export async function usdToGbp(usd: number): Promise<number> {
	const { rate } = await getVisitorCurrency('US'); // USD per 1 GBP

	if (rate === null || !Number.isFinite(rate) || rate <= 0) {
		throw new GiftCardError('Gift cards are temporarily unavailable. Please try again in a few minutes.');
	}

	return round2(usd / rate);
}

/** Cleans and checks what the buyer typed on the gift card form. Throws GiftCardError. */
export function parseGiftDetails(raw: any, buyerName: string): GiftDetails {
	const amountUsd = Math.floor(Number(raw?.amountUsd));

	if (!Number.isFinite(amountUsd) || amountUsd < GIFT_MIN_USD || amountUsd > GIFT_MAX_USD) {
		throw new GiftCardError(`Gift card amounts are between $${GIFT_MIN_USD} and $${GIFT_MAX_USD.toLocaleString()}.`);
	}

	const recipientName = String(raw?.recipientName ?? '').trim().slice(0, 80);
	const recipientEmail = String(raw?.recipientEmail ?? '').trim().toLowerCase().slice(0, 200);
	const senderName = String(raw?.senderName ?? '').trim().slice(0, 80) || buyerName;
	const message = String(raw?.message ?? '').trim().slice(0, 500);

	if (!recipientName) throw new GiftCardError("Please enter the recipient's name.");
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
		throw new GiftCardError("Please enter a valid email for the recipient.");
	}

	let sendDate: string | undefined;
	const sendRaw = String(raw?.sendDate ?? '').trim();

	if (sendRaw) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(sendRaw) || Number.isNaN(Date.parse(sendRaw))) {
			throw new GiftCardError('That send date is not valid.');
		}
		// Compared in Nigeria time (UTC+1), like the trip reminders.
		const today = Date.parse(new Date(Date.now() + 3600000).toISOString().slice(0, 10));
		const days = (Date.parse(sendRaw) - today) / 86400000;

		if (days < 0 || days > GIFT_MAX_SEND_DAYS) {
			throw new GiftCardError('Choose a send date from today up to one year ahead.');
		}
		// Today means "now", so only keep real future dates.
		if (days > 0) sendDate = sendRaw;
	}

	return { amountUsd, recipientName, recipientEmail, senderName, message: message || undefined, sendDate };
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1: easy to read out loud

function randomChars(length: number) {
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}

export function generateGiftCode(countryCode: string) {
	const cc = /^[A-Z]{2}$/.test(countryCode) ? countryCode : 'XX';
	const body = randomChars(8);
	return `GIDI-${cc}-${body.slice(0, 4)}-${body.slice(4)}`;
}

function addMonths(date: Date, months: number) {
	const d = new Date(date);
	d.setUTCMonth(d.getUTCMonth() + months);
	return d;
}

export interface GiftCardRow {
	id: string;
	code: string;
	country_code: string;
	initial_gbp: number;
	balance_gbp: number;
	face_usd: number;
	recipient_name: string;
	recipient_email: string;
	sender_name: string;
	message: string | null;
	image_url: string | null;
	send_at: string;
	sent_at: string | null;
	expires_at: string;
	status: string;
}

/**
 * Called once a gift card order is paid. Creates one card per gift card line in the
 * order. Safe to call twice: a line that already has a card is skipped.
 */
export async function createGiftCardsForOrder(order: any): Promise<GiftCardRow[]> {
	const lines = (order.items ?? []).filter((i: any) => i.category === 'giftcard' && i.gift);
	if (lines.length === 0) return [];

	const existing = unwrap(
		await db.from('gift_cards').select('*').eq('order_id', order._id)
	) as GiftCardRow[];

	const done = new Set(existing.map((c: any) => c.line_key));
	const created: GiftCardRow[] = [...existing];
	const now = new Date();

	for (const line of lines) {
		if (done.has(line._key)) continue;

		const gift = line.gift as GiftDetails;
		const sendAt = gift.sendDate ? new Date(`${gift.sendDate}T07:00:00Z`) : now;
		// 12 months from the day it is bought (not from the send date), as the owner's brief says.
		const expiresAt = addMonths(now, GIFT_VALID_MONTHS);
		const country = String(line.giftCountry ?? 'XX').toUpperCase();

		for (let attempt = 0; attempt < 6; attempt++) {
			const { data, error } = await db
				.from('gift_cards')
				.insert({
					code: generateGiftCode(country),
					order_id: order._id,
					line_key: line._key,
					country_code: country,
					initial_gbp: line.price,
					balance_gbp: line.price,
					face_usd: gift.amountUsd,
					recipient_name: gift.recipientName,
					recipient_email: gift.recipientEmail,
					sender_name: gift.senderName,
					buyer_email: order.email,
					message: gift.message ?? null,
					image_url: line.imageUrl ?? null,
					send_at: sendAt.toISOString(),
					expires_at: expiresAt.toISOString(),
					status: 'active'
				})
				.select('*')
				.single();

			if (!error) {
				created.push(data as GiftCardRow);
				break;
			}
			// 23505 = unique violation: either a code clash (try another) or this line was
			// created by a parallel call (the next loop run finds nothing to do).
			if (error.code !== '23505') throw new Error(error.message);
			if (/line_key|order_id/.test(error.message)) break;
		}
	}

	return created;
}

// ---------------------------------------------------------------------------
// Emails
// ---------------------------------------------------------------------------

const money = (gbp: number) => `£${gbp.toFixed(2)}`;

export function giftCardLink(code: string) {
	return `${SITE_URL}/gift-card/${encodeURIComponent(code)}`;
}

export async function sendGiftCardEmail(card: GiftCardRow) {
	const link = giftCardLink(card.code);
	const expires = new Date(card.expires_at).toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'long',
		year: 'numeric'
	});

	const image = card.image_url
		? `<img src="${esc(card.image_url)}" alt="Gidi Tour gift card" width="520" style="display:block;width:100%;max-width:520px;border-radius:16px;margin:0 auto 24px;" />`
		: '';

	const html = `<!DOCTYPE html><html><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background:#f7f3ea;font-family:Arial,Helvetica,sans-serif;color:#17200f;">
<div style="padding:40px 16px;"><div style="max-width:560px;margin:0 auto;background:#fff;border-radius:24px;overflow:hidden;">
<div style="background:#5C9B19;padding:30px;text-align:center;"><span style="display:inline-block;background:#fff;border-radius:999px;padding:8px 16px;font-size:18px;font-weight:800;color:#5C9B19;">Gidi Tour</span></div>
<div style="padding:36px;">
<h1 style="margin:0 0 6px;font-size:26px;line-height:1.2;">${esc(card.sender_name)} sent you a Gidi Tour gift card</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.7;color:#687064;">Hi ${esc(card.recipient_name)}, a trip, a tour or something from the store is waiting for you.</p>
${image}
${card.message ? `<div style="background:#f7f3ea;border-radius:16px;padding:18px;margin-bottom:24px;font-size:15px;line-height:1.6;font-style:italic;">“${esc(card.message)}”<br/><span style="font-style:normal;font-weight:700;">— ${esc(card.sender_name)}</span></div>` : ''}
<div style="text-align:center;background:#17200f;color:#fff;border-radius:16px;padding:22px;">
<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.7;">Your gift card code</div>
<div style="font-size:26px;font-weight:800;letter-spacing:2px;margin:8px 0;">${esc(card.code)}</div>
<div style="font-size:15px;">Worth about $${card.face_usd} (${money(Number(card.initial_gbp))})</div>
</div>
<p style="margin:22px 0 0;font-size:14px;line-height:1.7;color:#687064;">Use it on any tour, experience or store item: enter the code at checkout. If your total is more than the card, you pay the difference, and if it is less, the rest stays on the card for next time. Valid until <strong>${esc(expires)}</strong>.</p>
<div style="text-align:center;margin-top:26px;"><a href="${link}" style="display:inline-block;background:#5C9B19;color:#fff;text-decoration:none;padding:14px 28px;border-radius:999px;font-size:14px;font-weight:800;">View, print or save as PDF</a></div>
</div></div></div></body></html>`;

	await resend.emails.send({
		from: RESEND_FROM_EMAIL,
		to: card.recipient_email,
		subject: `${card.sender_name} sent you a Gidi Tour gift card`,
		html
	});

	unwrap(await db.from('gift_cards').update({ sent_at: new Date().toISOString() }).eq('id', card.id).is('sent_at', null));
}

/** Sends every card whose send time has come and that has not been sent yet. */
export async function sendDueGiftCards(): Promise<number> {
	const rows = unwrap(
		await db
			.from('gift_cards')
			.select('*')
			.is('sent_at', null)
			.eq('status', 'active')
			.lte('send_at', new Date().toISOString())
			.limit(50)
	) as GiftCardRow[];

	let sent = 0;

	for (const card of rows) {
		try {
			// Claim it first so two runs at once cannot email the recipient twice.
			const claimed = unwrap(
				await db
					.from('gift_cards')
					.update({ sent_at: new Date().toISOString() })
					.eq('id', card.id)
					.is('sent_at', null)
					.select('id')
			);
			if (!claimed?.length) continue;

			try {
				await sendGiftCardEmail(card);
				sent++;
			} catch (error) {
				// Put it back so the next run tries again.
				await db.from('gift_cards').update({ sent_at: null }).eq('id', card.id);
				throw error;
			}
		} catch (error) {
			console.error(`Gift card email failed for ${card.id}:`, error);
		}
	}

	return sent;
}

// ---------------------------------------------------------------------------
// Looking up and spending
// ---------------------------------------------------------------------------

export async function findGiftCard(codeInput: string): Promise<GiftCardRow | null> {
	const code = normaliseGiftCode(codeInput);
	if (!code) return null;

	const row = unwrap(await db.from('gift_cards').select('*').eq('code', code).maybeSingle());
	return (row as GiftCardRow | null) ?? null;
}

export function giftCardProblem(card: GiftCardRow | null): string | null {
	if (!card || card.status !== 'active') return 'That gift card code was not found.';
	if (new Date(card.expires_at).getTime() <= Date.now()) return 'This gift card has expired.';
	if (Number(card.balance_gbp) <= 0) return 'This gift card has no balance left.';
	return null;
}

export interface GiftQuote {
	card: GiftCardRow;
	appliedGbp: number;
	remainderGbp: number;
}

/**
 * How much of the card covers this total. Never leaves a tiny leftover that
 * a card payment cannot handle: if less than £1 would remain, £1 is left to pay.
 */
export async function quoteGiftCard(codeInput: string, totalGbp: number): Promise<GiftQuote> {
	const card = await findGiftCard(codeInput);
	const problem = giftCardProblem(card);
	if (problem) throw new GiftCardError(problem);

	const balance = Number(card!.balance_gbp);
	let applied = round2(Math.min(balance, totalGbp));
	let remainder = round2(totalGbp - applied);

	if (remainder > 0 && remainder < 1) {
		applied = round2(totalGbp - 1);
		remainder = 1;
	}

	if (applied <= 0) throw new GiftCardError('This gift card cannot be used on this order.');

	return { card: card!, appliedGbp: applied, remainderGbp: remainder };
}

/** Takes the amount off the card. Returns false if the balance changed in the meantime. */
export async function holdGiftCard(
	cardId: string,
	amountGbp: number,
	kind: 'booking' | 'order',
	recordId: string
): Promise<boolean> {
	const { data, error } = await db.rpc('gift_card_hold', {
		p_card: cardId,
		p_amount: amountGbp,
		p_kind: kind,
		p_record: recordId
	});

	if (error) throw new Error(error.message);
	return data === true;
}

/** Payment failed or was abandoned: the money goes back on the card. */
export async function releaseGiftHold(kind: 'booking' | 'order', recordId: string) {
	const { error } = await db.rpc('gift_card_release', { p_kind: kind, p_record: recordId });
	if (error) console.error('Gift card release failed:', error.message);
}

/** Payment confirmed: the hold becomes a permanent use. */
export async function confirmGiftHold(kind: 'booking' | 'order', recordId: string) {
	const { error } = await db.rpc('gift_card_confirm', { p_kind: kind, p_record: recordId });
	if (error) console.error('Gift card confirm failed:', error.message);
}

/**
 * A hold whose payment never completed is given back, so abandoned checkouts do not
 * lock up someone's balance. Runs for one card when it is used again, and for all
 * cards from the daily cron.
 */
export async function releaseStaleHolds(olderThanMinutes = 45, cardId?: string): Promise<number> {
	const cutoff = new Date(Date.now() - olderThanMinutes * 60000).toISOString();

	let query = db
		.from('gift_card_redemptions')
		.select('kind, record_id')
		.eq('status', 'held')
		.lt('created_at', cutoff)
		.limit(200);

	if (cardId) query = query.eq('gift_card_id', cardId);

	const holds = unwrap(await query) as { kind: 'booking' | 'order'; record_id: string }[];

	let released = 0;

	for (const hold of holds) {
		const table = hold.kind === 'booking' ? 'bookings' : 'store_orders';
		const record = unwrap(
			await db.from(table).select('payment_status').eq('id', hold.record_id).maybeSingle()
		) as { payment_status: string } | null;

		if (record?.payment_status === 'paid') {
			await confirmGiftHold(hold.kind, hold.record_id);
		} else if (record?.payment_status === 'review') {
			continue; // a person is looking at it
		} else {
			await releaseGiftHold(hold.kind, hold.record_id);
			released++;
		}
	}

	return released;
}

export interface GiftPlan {
	quote: GiftQuote;
	currencyCode: string;
	convertedAmount: number; // what is still to pay, in the customer's currency (0 = card covers everything)
}

/**
 * Works out what a gift card code does to a checkout total (in GBP) and what is left to pay
 * in the customer's currency. Throws GiftCardError with a message that is fine to show.
 */
export async function planGiftUse(code: string, totalGbp: number, countryCode: string): Promise<GiftPlan> {
	const first = await findGiftCard(code);
	if (first) await releaseStaleHolds(45, first.id);

	const quote = await quoteGiftCard(code, totalGbp);

	if (quote.remainderGbp <= 0) {
		const { currencyCode } = await getChargeAmount(totalGbp, countryCode);
		return { quote, currencyCode, convertedAmount: 0 };
	}

	const { currencyCode, convertedAmount } = await getChargeAmount(quote.remainderGbp, countryCode);
	return { quote, currencyCode, convertedAmount };
}
