import { env } from '$env/dynamic/private';

// Flutterwave uses the SAME address for test and live. Which one you are in is decided
// by the secret key you put in Vercel (a test key starts with FLWSECK_TEST).
export const FLUTTERWAVE_API_BASE = 'https://api.flutterwave.com/v3';

// Keys are read when a request arrives (not at build time) and cleaned of stray
// spaces or quotes, the same fix that solved the dLocal "invalid credentials" problem.
function clean(value: string | undefined): string {
	return (value ?? '').trim().replace(/^["']+|["']+$/g, '').trim();
}

export function flutterwaveSecret(): string {
	return clean(env.FLUTTERWAVE_SECRET_KEY);
}

export function flutterwaveSecretHash(): string {
	return clean(env.FLUTTERWAVE_SECRET_HASH);
}

/** Flutterwave is only offered when it is switched on AND a key is present. */
export function flutterwaveEnabled(): boolean {
	return clean(env.FLUTTERWAVE_ENABLED).toLowerCase() === 'true' && flutterwaveSecret() !== '';
}

/**
 * While you are on a TEST key (FLWSECK_TEST...), real customers must not be sent to Flutterwave:
 * they could not pay. So in test mode only the emails listed in FLUTTERWAVE_TEST_EMAILS
 * (comma separated, for example you and the client) are offered it. With a live key, everyone is.
 */
export function flutterwaveAllowedFor(email: string | null | undefined): boolean {
	if (!flutterwaveSecret().startsWith('FLWSECK_TEST')) return true;

	const allowed = clean(env.FLUTTERWAVE_TEST_EMAILS)
		.toLowerCase()
		.split(',')
		.map((e) => e.trim())
		.filter(Boolean);

	return !!email && allowed.includes(email.trim().toLowerCase());
}

export function flutterwaveSetupSummary() {
	const secret = flutterwaveSecret();
	return {
		enabled: flutterwaveEnabled(),
		mode: secret.startsWith('FLWSECK_TEST') ? 'test' : secret ? 'live' : 'no key',
		secretKeyLength: secret.length,
		secretHashSet: flutterwaveSecretHash() !== '',
		testEmailsSet: clean(env.FLUTTERWAVE_TEST_EMAILS) !== ''
	};
}

// ---------------------------------------------------------------------------
// tx_ref: the reference we give Flutterwave. It carries what the payment is for,
// so a webhook or return can be matched to the right record.
// ---------------------------------------------------------------------------

export type FlutterwaveKind = 'booking' | 'order' | 'donation';

const PREFIX: Record<FlutterwaveKind, string> = { booking: 'bk', order: 'or', donation: 'dn' };

export function makeTxRef(kind: FlutterwaveKind, id: string) {
	return `${PREFIX[kind]}_${id}`;
}

export function parseTxRef(txRef: string | null | undefined): { kind: FlutterwaveKind; id: string } | null {
	const match = /^(bk|or|dn)_([A-Za-z0-9-]{8,64})$/.exec(txRef ?? '');
	if (!match) return null;
	const kind = (Object.keys(PREFIX) as FlutterwaveKind[]).find((k) => PREFIX[k] === match[1])!;
	return { kind, id: match[2] };
}

// ---------------------------------------------------------------------------
// API calls
// ---------------------------------------------------------------------------

function authHeaders() {
	return {
		Authorization: `Bearer ${flutterwaveSecret()}`,
		'Content-Type': 'application/json',
		Accept: 'application/json'
	};
}

export interface FlutterwaveTransaction {
	id: number;
	tx_ref: string;
	status: string; // 'successful' | 'failed' | 'pending' ...
	amount: number;
	currency: string;
}

/** Creates a hosted checkout link. Returns the URL to send the customer to. */
export async function createFlutterwaveLink(input: {
	txRef: string;
	amount: number;
	currency: string;
	redirectUrl: string;
	email: string;
	name: string;
	description: string;
}): Promise<string> {
	const res = await fetch(`${FLUTTERWAVE_API_BASE}/payments`, {
		method: 'POST',
		headers: authHeaders(),
		body: JSON.stringify({
			tx_ref: input.txRef,
			amount: input.amount,
			currency: input.currency.toUpperCase(),
			redirect_url: input.redirectUrl,
			customer: { email: input.email, name: input.name },
			customizations: { title: 'Gidi Tour', description: input.description.slice(0, 100) },
			// Give the customer 30 minutes to finish.
			configurations: { session_duration: 30, max_retry_attempt: 3 }
		})
	});

	const data = await res.json().catch(() => null);

	if (!res.ok || data?.status !== 'success' || !data?.data?.link) {
		console.error('Flutterwave payment creation failed:', res.status, JSON.stringify(data));
		if (res.status === 401 || res.status === 403) {
			console.error('Flutterwave rejected the key. Check FLUTTERWAVE_SECRET_KEY in Vercel (no spaces or quotes).');
		}
		throw new Error('Flutterwave payment creation failed');
	}

	return data.data.link as string;
}

async function fetchVerify(url: string): Promise<FlutterwaveTransaction | null> {
	try {
		const res = await fetch(url, { method: 'GET', headers: authHeaders() });
		const data = await res.json().catch(() => null);

		if (!res.ok || data?.status !== 'success' || !data?.data) return null;

		return data.data as FlutterwaveTransaction;
	} catch (error) {
		console.error('Flutterwave verify error:', error);
		return null;
	}
}

/** Asks Flutterwave itself about a transaction. Never trust the browser or a webhook body alone. */
export function verifyFlutterwaveById(transactionId: string | number) {
	return fetchVerify(`${FLUTTERWAVE_API_BASE}/transactions/${encodeURIComponent(String(transactionId))}/verify`);
}

/** Same, but looked up by our own reference (used when the confirmation page needs to catch up). */
export function verifyFlutterwaveByRef(txRef: string) {
	return fetchVerify(
		`${FLUTTERWAVE_API_BASE}/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`
	);
}

/** Constant-time compare, for the webhook secret hash. */
export function safeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}
