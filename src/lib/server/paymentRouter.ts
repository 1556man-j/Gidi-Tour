import { env } from '$env/dynamic/private';
import { flutterwaveAllowedFor, flutterwaveEnabled } from '$lib/server/flutterwaveClient';

export type PaymentProvider = 'stripe' | 'flutterwave' | 'dlocal';

function list(value: string | undefined, fallback: string[]): Set<string> {
	const parsed = (value ?? '')
		.split(',')
		.map((c) => c.trim().toUpperCase())
		.filter(Boolean);

	return new Set(parsed.length ? parsed : fallback);
}

// Flutterwave is used where it can charge in the customer's LOCAL currency and
// the local payment methods are switched on in the Flutterwave dashboard.
// Egypt and Morocco are left out on purpose: Flutterwave did not list them, so those
// customers pay by Stripe in GBP. Change the list with FLUTTERWAVE_COUNTRIES, for example NG,GH,KE
const DEFAULT_FLUTTERWAVE_COUNTRIES = ['NG', 'GH', 'KE', 'TZ', 'RW', 'ZA'];

export function isFlutterwaveCountry(
	countryCode: string | undefined | null,
	email?: string | null
): boolean {
	return (
		flutterwaveEnabled() &&
		flutterwaveAllowedFor(email) &&
		!!countryCode &&
		list(env.FLUTTERWAVE_COUNTRIES, DEFAULT_FLUTTERWAVE_COUNTRIES).has(countryCode.toUpperCase())
	);
}

// dLocal is switched OFF unless DLOCAL_ENABLED=true is set in Vercel. Its routes stay in
// the code so any payment that was already started can still be confirmed.
export function dlocalEnabled(): boolean {
	return (env.DLOCAL_ENABLED ?? '').trim().toLowerCase() === 'true';
}

const DEFAULT_DLOCAL_COUNTRIES = ['NG', 'GH', 'KE', 'TZ', 'RW', 'EG', 'MA', 'ZA'];

export function isDlocalCountry(countryCode: string | undefined | null): boolean {
	return (
		dlocalEnabled() &&
		!!countryCode &&
		list(env.DLOCAL_COUNTRIES, DEFAULT_DLOCAL_COUNTRIES).has(countryCode.toUpperCase())
	);
}

// Order of preference: Flutterwave (if on) -> dLocal (only if switched on) -> Stripe.
export function getPaymentProvider(countryCode: string | undefined, email?: string | null): PaymentProvider {
	if (isFlutterwaveCountry(countryCode, email)) return 'flutterwave';
	if (isDlocalCountry(countryCode)) return 'dlocal';
	return 'stripe';
}

/** A valid 2 letter country code from the visitor_country cookie, or GB. */
export function safeCountry(value: string | undefined | null): string {
	const code = (value ?? '').trim().toUpperCase();
	return /^[A-Z]{2}$/.test(code) ? code : 'GB';
}
