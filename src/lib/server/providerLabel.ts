export function providerLabel(method: string | undefined | null): string {
	switch (method) {
		case 'flutterwave':
			return 'Flutterwave';
		case 'dlocal':
			return 'dLocal';
		case 'giftcard':
			return 'Gidi Tour gift card';
		case 'free':
			return 'Free order';
		case 'stripe':
			return 'Stripe';
		default:
			return method ? String(method) : 'Online payment';
	}
}
