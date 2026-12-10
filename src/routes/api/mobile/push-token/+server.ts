import { json } from '@sveltejs/kit';
import { db } from '$lib/server/supabase';
import type { RequestHandler } from './$types';

const valid = (t: unknown): t is string => typeof t === 'string' && /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/.test(t);

/** The app registers this phone so we can send it notifications. One phone belongs to one signed-in person. */
export const POST: RequestHandler = async ({ locals, request }) => {
	const session = await locals.auth();
	if (!session?.user?.id) return json({ error: 'Not authenticated.' }, { status: 401 });
	const body = await request.json().catch(() => null);
	if (!valid(body?.token)) return json({ error: 'Invalid token.' }, { status: 400 });

	const { error } = await db.from('push_tokens').upsert(
		{ token: body.token, customer_id: session.user.id, platform: typeof body.platform === 'string' ? body.platform.slice(0, 20) : null, updated_at: new Date().toISOString() },
		{ onConflict: 'token' }
	);
	if (error) {
		console.error('Push token save failed:', error.message);
		return json({ error: 'Could not save.' }, { status: 500 });
	}
	return json({ ok: true });
};

/** Called when someone signs out, so the next person on that phone doesn't get their notifications. */
export const DELETE: RequestHandler = async ({ locals, request }) => {
	const session = await locals.auth();
	if (!session?.user?.id) return json({ ok: true });
	const body = await request.json().catch(() => null);
	if (valid(body?.token)) await db.from('push_tokens').delete().eq('token', body.token).eq('customer_id', session.user.id);
	return json({ ok: true });
};

/** Whether this phone has "Offers and news" switched on. */
export const GET: RequestHandler = async ({ locals, url }) => {
	const session = await locals.auth();
	if (!session?.user?.id) return json({ error: 'Not authenticated.' }, { status: 401 });
	const token = url.searchParams.get('token');
	if (!valid(token)) return json({ marketing: false });
	const { data } = await db.from('push_tokens').select('marketing').eq('token', token).eq('customer_id', session.user.id).maybeSingle();
	return json({ marketing: data?.marketing === true });
};

/** Switches "Offers and news" on or off for this phone. Off unless the person turns it on. */
export const PATCH: RequestHandler = async ({ locals, request }) => {
	const session = await locals.auth();
	if (!session?.user?.id) return json({ error: 'Not authenticated.' }, { status: 401 });
	const body = await request.json().catch(() => null);
	if (!valid(body?.token) || typeof body?.marketing !== 'boolean') return json({ error: 'Invalid request.' }, { status: 400 });
	const { error } = await db.from('push_tokens').update({ marketing: body.marketing }).eq('token', body.token).eq('customer_id', session.user.id);
	if (error) return json({ error: 'Could not save.' }, { status: 500 });
	return json({ ok: true, marketing: body.marketing });
};
