import { json } from '@sveltejs/kit';
import { getConversation, roleIn, setBlocked } from '$lib/server/chat';
import { isRateLimited, tooManyRequests } from '$lib/server/rateLimit';
import type { RequestHandler } from './$types';

async function change(locals: App.Locals, id: string, blocked: boolean) {
	const session = await locals.auth();
	if (!session?.user?.id || !session.user.email) return json({ error: 'Not authenticated.' }, { status: 401 });
	if (await isRateLimited(`chat-block:${session.user.id}`, 20, 3600)) return tooManyRequests();

	const me = { id: session.user.id, email: session.user.email };
	const conv = await getConversation(id);
	const role = conv ? await roleIn(conv, me) : null;
	// Same answer for "does not exist" and "not yours", like the other chat routes.
	if (!conv || !role) return json({ error: 'Chat not found.' }, { status: 404 });

	await setBlocked(conv, role, me.id, blocked);
	return json({ ok: true, blockedByMe: blocked });
}

// Block the other person in this chat. They can no longer send you messages and you no longer see theirs.
export const POST: RequestHandler = ({ locals, params }) => change(locals, params.id, true);

// Undo the block.
export const DELETE: RequestHandler = ({ locals, params }) => change(locals, params.id, false);
