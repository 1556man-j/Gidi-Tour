import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { sanityWriteClient } from '$lib/sanity/serverClient';
import { sendPushToMarketing } from '$lib/server/push';
import type { RequestHandler } from './$types';

// Sanity calls this when an "announcement" is published. It sends the notification once, only when "Send this notification
// when I publish" is ON, and never more than one announcement every 24 hours.
export const POST: RequestHandler = async ({ request }) => {
	const secret = env.SANITY_WEBHOOK_SECRET;
	if (!secret || request.headers.get('x-webhook-secret') !== secret) return json({ error: 'Unauthorized.' }, { status: 401 });

	const body = await request.json().catch(() => null);
	const id: string | undefined = body?._id;
	// Drafts are never sent; only the published version is.
	if (!id || typeof id !== 'string' || id.startsWith('drafts.')) return json({ ok: true });

	const a = await sanityWriteClient.fetch(
		`*[_id == $id && _type == "announcement"][0]{ _id, pushTitle, pushBody, sendNow, sentAt, "slug": linkedTour->slug.current }`,
		{ id }
	);
	if (!a || a.sendNow !== true || a.sentAt || !a.pushTitle || !a.pushBody) return json({ ok: true });

	const recent = await sanityWriteClient.fetch<number>(
		`count(*[_type == "announcement" && _id != $id && defined(sentAt) && dateTime(sentAt) > dateTime(now()) - 86400])`,
		{ id }
	);
	if (recent > 0) {
		await sanityWriteClient.patch(a._id).set({ sendNow: false, sendError: 'Not sent: another announcement was already sent in the last 24 hours.' }).commit();
		return json({ ok: true });
	}

	// Mark it sent BEFORE sending, so a repeated webhook can never send it twice.
	await sanityWriteClient.patch(a._id).set({ sentAt: new Date().toISOString(), sendError: '' }).commit();
	const count = await sendPushToMarketing({
		title: String(a.pushTitle).slice(0, 50),
		body: String(a.pushBody).slice(0, 120),
		data: a.slug ? { type: 'tour', slug: String(a.slug) } : { type: 'home' }
	});
	await sanityWriteClient.patch(a._id).set({ sentCount: count }).commit();
	return json({ ok: true, sent: count });
};
