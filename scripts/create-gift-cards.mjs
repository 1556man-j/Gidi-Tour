// Creates the 9 country gift card products in Sanity (as DRAFTS, so nothing goes live until you publish).
//
//   node --env-file=.env scripts/create-gift-cards.mjs --dry     (shows what it would do)
//   node --env-file=.env scripts/create-gift-cards.mjs           (creates them)
//
// Put the card pictures in scripts/gift-card-images/ with these names:
//   nigeria.png ghana.png kenya.png tanzania.png rwanda.png egypt.png morocco.png south-africa.png united-kingdom.png
// A card whose picture is missing is still created; add its image in Studio afterwards.
// Running it again is safe: cards that already exist {same slug} are skipped.

import { createClient } from '@sanity/client';
import fs from 'node:fs/promises';
import path from 'node:path';

const { PUBLIC_SANITY_PROJECT_ID, PUBLIC_SANITY_DATASET, SANITY_WRITE_TOKEN } = process.env;

if (!PUBLIC_SANITY_PROJECT_ID || !PUBLIC_SANITY_DATASET || !SANITY_WRITE_TOKEN) {
	console.error('Missing env vars. Check .env (PUBLIC_SANITY_PROJECT_ID, PUBLIC_SANITY_DATASET, SANITY_WRITE_TOKEN).');
	process.exit(1);
}

const DRY = process.argv.includes('--dry');
const IMAGE_DIR = path.join('scripts', 'gift-card-images');

const sanity = createClient({
	projectId: PUBLIC_SANITY_PROJECT_ID,
	dataset: PUBLIC_SANITY_DATASET,
	apiVersion: '2024-01-01',
	useCdn: false,
	token: SANITY_WRITE_TOKEN
});

const TAIL = ' Use it on any tour, experience or store item. Delivered instantly by email. Valid 12 months.';

const CARDS = [
	['Nigeria', 'NG', 'nigeria.png', 'Big cities, deep traditions and food you will talk about for years. Experience Lagos and beyond through the people who live it.'],
	['Ghana', 'GH', 'ghana.png', "Warm communities, coastal history and some of West Africa's most memorable food, from Accra's energy to Cape Coast's stories."],
	['Kenya', 'KE', 'kenya.png', 'So much more than safari. Cities, coastline and communities, shared through local guides and everyday life.'],
	['Tanzania', 'TZ', 'tanzania.png', "From the Serengeti to Zanzibar's spice markets, discover the culture and coastline that live beyond the safari."],
	['Rwanda', 'RW', 'rwanda.png', 'Rolling green hills, a creative capital and a country of resilience, explored with local hosts.'],
	['Egypt', 'EG', 'egypt.png', "Beyond the pyramids: Cairo's busy streets, the Nile, local markets and the living culture of modern Egypt."],
	['Morocco', 'MA', 'morocco.png', 'Colourful markets, ancient medinas, mountain landscapes and unforgettable food, from the Atlas to the coast.'],
	['South Africa', 'ZA', 'south-africa.png', 'Bold creativity, rich history and stories told by the locals who know them best, from the Cape to the Highveld.'],
	['United Kingdom', 'GB', 'united-kingdom.png', 'Discover Britain through its culture, food and hidden history with local guides who know the real city.']
];

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

for (const [country, code, file, text] of CARDS) {
	const title = `Gidi Tour Gift Card: ${country}`;
	const slug = slugify(title);

	const exists = await sanity.fetch(`count(*[_type == "storeProduct" && slug.current == $slug])`, { slug });
	if (exists > 0) {
		console.log(`skip   ${title} (already exists)`);
		continue;
	}

	let image;
	try {
		const buffer = await fs.readFile(path.join(IMAGE_DIR, file));
		if (!DRY) {
			const asset = await sanity.assets.upload('image', buffer, { filename: file });
			image = { _type: 'image', asset: { _type: 'reference', _ref: asset._id }, alt: `Gidi Tour ${country} gift card` };
		}
	} catch {
		console.log(`note   ${file} not found: ${title} will be created without an image`);
	}

	const doc = {
		_type: 'storeProduct',
		// A "drafts." id keeps it unpublished until you press Publish in Studio.
		_id: `drafts.giftcard-${code.toLowerCase()}`,
		category: 'giftcard',
		title,
		slug: { _type: 'slug', current: slug },
		description: text + TAIL,
		countryCode: code,
		sku: `GC-${code}`,
		popular: false,
		...(image ? { image } : {})
	};

	if (DRY) {
		console.log(`would create  ${title}  (${doc.sku})${image ? '' : ''}`);
	} else {
		await sanity.createOrReplace(doc);
		console.log(`created  ${title}  (${doc.sku})`);
	}
}

console.log(DRY ? '\nDry run only. Nothing was created.' : '\nDone. Open Studio > Store Product, check each card, add any missing image, then Publish.');
