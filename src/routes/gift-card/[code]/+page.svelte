<script lang="ts">
	import { Printer } from 'lucide-svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const card = $derived(data.card);
	const expires = $derived(
		new Date(card.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
	);
</script>

<svelte:head>
	<title>Your Gidi Tour gift card</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<section class="min-h-screen bg-[#f7f3ea] px-5 pb-20 pt-24 print:bg-white print:pt-4 sm:px-8">
	<div class="mx-auto max-w-2xl">
		<div class="overflow-hidden rounded-3xl bg-white shadow-sm print:shadow-none">
			{#if card.imageUrl}
				<img src={card.imageUrl} alt="Gidi Tour gift card" class="block w-full" />
			{/if}

			<div class="p-8">
				<p class="text-xs font-bold uppercase tracking-widest text-[#5C9B19]">Gidi Tour gift card</p>
				<h1 class="mt-2 text-3xl font-bold tracking-tight text-[#17200f]">For {card.recipientName}</h1>
				<p class="mt-1 text-sm text-[#17200f]/60">From {card.senderName}</p>

				{#if card.message}
					<p class="mt-5 rounded-2xl bg-[#f7f3ea] p-4 text-sm italic leading-relaxed text-[#17200f]/80">
						“{card.message}”
					</p>
				{/if}

				<div class="mt-6 rounded-2xl bg-[#17200f] p-6 text-center text-white">
					<p class="text-xs uppercase tracking-widest text-white/60">Gift card code</p>
					<p class="mt-2 text-2xl font-extrabold tracking-wider">{card.code}</p>
					<p class="mt-2 text-sm text-white/80">Worth about ${card.faceUsd} (£{card.initialGbp.toFixed(2)})</p>
				</div>

				<dl class="mt-6 grid grid-cols-2 gap-y-2 text-sm">
					<dt class="text-[#17200f]/50">Balance left</dt>
					<dd class="text-right font-bold text-[#17200f]">£{card.balanceGbp.toFixed(2)}</dd>
					<dt class="text-[#17200f]/50">Valid until</dt>
					<dd class="text-right font-bold {card.expired ? 'text-red-600' : 'text-[#17200f]'}">
						{expires}{card.expired ? ' (expired)' : ''}
					</dd>
				</dl>

				<p class="mt-6 text-sm leading-relaxed text-[#17200f]/60">
					Enter this code at checkout on any tour, experience or store item at giditour.com. If your total is more
					than the balance, you pay the difference. If it is less, the rest stays on the card.
				</p>

				<div class="mt-6 flex flex-wrap gap-3 print:hidden">
					<button
						type="button"
						onclick={() => window.print()}
						class="inline-flex items-center gap-2 rounded-full bg-[#5C9B19] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#4c8316]"
					>
						<Printer class="h-4 w-4" aria-hidden="true" />
						Print or save as PDF
					</button>
					<a
						href="/tours"
						class="inline-flex items-center rounded-full border border-black/15 px-6 py-3 text-sm font-bold text-[#17200f] transition hover:border-black/40"
					>
						Browse tours
					</a>
				</div>
			</div>
		</div>
	</div>
</section>
