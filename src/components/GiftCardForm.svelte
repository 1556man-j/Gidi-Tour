<script lang="ts">
	import { Check, Gift } from 'lucide-svelte';
	import { storeCart } from '$lib/stores/storeCart.svelte';
	import { urlFor } from '$lib/sanity/client';
	import { GIFT_MAX_SEND_DAYS, GIFT_MAX_USD, GIFT_MIN_USD, GIFT_TIERS_USD, GIFT_VALID_MONTHS } from '$lib/giftCards';
	import type { StoreProduct } from '$lib/sanity/queries/store';
	import type { CurrencyInfo } from '$lib/currency/countryCurrency';

	interface Props {
		product: StoreProduct;
		usdPerGbp: number | null;
		currency: CurrencyInfo;
		rate: number | null;
	}

	let { product, usdPerGbp, currency, rate }: Props = $props();

	let tier = $state<number | 'custom'>(50);
	let customAmount = $state('');
	let recipientName = $state('');
	let recipientEmail = $state('');
	let senderName = $state('');
	let message = $state('');
	let sendDate = $state('');
	let error = $state('');
	let added = $state(false);

	const tierInfo = $derived(GIFT_TIERS_USD.find((t) => t.amount === tier));
	const amountUsd = $derived(tier === 'custom' ? Math.floor(Number(customAmount)) : tier);
	const amountOk = $derived(
		Number.isFinite(amountUsd) && amountUsd >= GIFT_MIN_USD && amountUsd <= GIFT_MAX_USD
	);

	// What the card costs in the buyer's own currency (rounded the same way as other prices).
	const gbp = $derived(amountOk && usdPerGbp ? Math.round((amountUsd / usdPerGbp) * 100) / 100 : null);
	const local = $derived(
		gbp !== null && rate !== null && currency.code !== 'GBP' ? Math.round(gbp * rate) : null
	);

	const today = new Date(Date.now() + 3600000).toISOString().slice(0, 10);
	const maxDate = new Date(Date.now() + 3600000 + GIFT_MAX_SEND_DAYS * 86400000).toISOString().slice(0, 10);

	function add() {
		error = '';

		if (!amountOk) {
			error = `Choose an amount between $${GIFT_MIN_USD} and $${GIFT_MAX_USD.toLocaleString()}.`;
			return;
		}
		if (!recipientName.trim()) {
			error = "Please enter the recipient's name.";
			return;
		}
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail.trim())) {
			error = "Please enter a valid email for the recipient.";
			return;
		}
		if (gbp === null) {
			error = 'Gift cards are temporarily unavailable. Please try again in a few minutes.';
			return;
		}

		let variant = `$${amountUsd} for ${recipientName.trim()}`;
		// The same card twice would look like one cart line, so number the repeats.
		for (let n = 2; storeCart.has(product.slug.current, variant); n++) {
			variant = `$${amountUsd} for ${recipientName.trim()} #${n}`;
		}

		storeCart.add(
			{
				id: product.slug.current,
				category: 'giftcard',
				title: product.title,
				// Shown in the cart. The real price is worked out again on the server.
				price: gbp,
				image: product.image ? urlFor(product.image).width(200).height(120).url() : '',
				variant,
				gift: {
					amountUsd,
					recipientName: recipientName.trim(),
					recipientEmail: recipientEmail.trim().toLowerCase(),
					senderName: senderName.trim(),
					message: message.trim() || undefined,
					sendDate: sendDate || undefined
				}
			},
			1
		);

		added = true;
		window.dispatchEvent(new CustomEvent('gt-cart-open'));
		setTimeout(() => (added = false), 2500);
	}

	const field =
		'mt-1.5 w-full rounded-2xl border border-black/15 bg-white px-4 py-3 text-sm text-[#17200f] outline-none transition focus:border-[#5C9B19]';
</script>

<div class="mt-7">
	<p class="text-sm font-bold text-[#17200f]">Choose an amount</p>
	<div class="mt-3 flex flex-wrap gap-2">
		{#each GIFT_TIERS_USD as t}
			<button
				type="button"
				onclick={() => (tier = t.amount)}
				class="rounded-full border px-5 py-2.5 text-sm font-semibold transition {tier === t.amount
					? 'border-[#17200f] bg-[#17200f] text-white'
					: 'border-black/15 bg-white text-[#17200f] hover:border-black/40'}"
			>
				${t.amount}
			</button>
		{/each}
		<button
			type="button"
			onclick={() => (tier = 'custom')}
			class="rounded-full border px-5 py-2.5 text-sm font-semibold transition {tier === 'custom'
				? 'border-[#17200f] bg-[#17200f] text-white'
				: 'border-black/15 bg-white text-[#17200f] hover:border-black/40'}"
		>
			Custom
		</button>
	</div>

	{#if tierInfo}
		<p class="mt-3 text-sm text-[#17200f]/70">
			<strong class="text-[#17200f]">{tierInfo.name}.</strong>
			{tierInfo.use}.
		</p>
	{/if}

	{#if tier === 'custom'}
		<label class="mt-3 block text-sm font-semibold text-[#17200f]">
			Amount in USD (${GIFT_MIN_USD} to ${GIFT_MAX_USD.toLocaleString()})
			<input
				type="number"
				inputmode="numeric"
				min={GIFT_MIN_USD}
				max={GIFT_MAX_USD}
				step="1"
				bind:value={customAmount}
				class={field}
				placeholder="e.g. 150"
			/>
		</label>
	{/if}

	{#if gbp !== null}
		<p class="mt-3 text-sm text-[#17200f]/60">
			You pay about
			<strong class="text-[#17200f]">
				{local !== null ? `${currency.symbol}${local.toLocaleString()}` : `£${gbp.toFixed(2)}`}
			</strong>
			for a ${amountUsd} card.
		</p>
	{/if}
</div>

<div class="mt-7 grid gap-4 sm:grid-cols-2">
	<label class="block text-sm font-semibold text-[#17200f]">
		Recipient's name
		<input type="text" maxlength="80" bind:value={recipientName} class={field} autocomplete="off" />
	</label>
	<label class="block text-sm font-semibold text-[#17200f]">
		Recipient's email
		<input type="email" maxlength="200" bind:value={recipientEmail} class={field} autocomplete="off" />
	</label>
	<label class="block text-sm font-semibold text-[#17200f] sm:col-span-2">
		From (optional, defaults to your name)
		<input type="text" maxlength="80" bind:value={senderName} class={field} />
	</label>
	<label class="block text-sm font-semibold text-[#17200f] sm:col-span-2">
		Message (optional)
		<textarea rows="3" maxlength="500" bind:value={message} class={field}></textarea>
	</label>
	<label class="block text-sm font-semibold text-[#17200f] sm:col-span-2">
		Send on (optional, leave empty to send right after payment)
		<input type="date" min={today} max={maxDate} bind:value={sendDate} class={field} />
	</label>
</div>

{#if error}
	<p class="mt-4 text-sm font-semibold text-red-600" role="alert">{error}</p>
{/if}

<button
	type="button"
	onclick={add}
	class="mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#5C9B19] px-8 text-sm font-bold text-white transition hover:bg-[#4c8316] sm:w-auto"
>
	{#if added}
		<Check class="h-4 w-4" aria-hidden="true" /> Added to cart
	{:else}
		<Gift class="h-4 w-4" aria-hidden="true" /> Add gift card to cart
	{/if}
</button>

<div class="mt-6 flex items-start gap-3 rounded-2xl bg-white p-4 text-sm text-[#17200f]/70">
	<Gift class="mt-0.5 h-5 w-5 shrink-0 text-[#5C9B19]" aria-hidden="true" />
	<p>
		The recipient gets the card by email with a personal code. It is valid for {GIFT_VALID_MONTHS} months and can be
		used on any tour, experience or store item. If a purchase costs less than the card, the rest stays on the card.
	</p>
</div>
