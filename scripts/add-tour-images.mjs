
import { createClient } from '@sanity/client';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';

const {
  PUBLIC_SANITY_PROJECT_ID,
  PUBLIC_SANITY_DATASET,
  SANITY_WRITE_TOKEN,
  PIXABAY_API_KEY
} = process.env;

if (
  !PUBLIC_SANITY_PROJECT_ID ||
  !PUBLIC_SANITY_DATASET ||
  !SANITY_WRITE_TOKEN ||
  !PIXABAY_API_KEY
) {
  console.error('Missing environment variables. Check your .env file.');
  process.exit(1);
}

// CLI flags:
// --dry
// --limit=20
// --gallery=3 (or 4 or 5)

const args = process.argv.slice(2);
const DRY = args.includes('--dry');

const limitArg = args.find(a => a.startsWith('--limit='));
const LIMIT = limitArg
  ? Math.max(1, Number(limitArg.split('=')[1]) || 1)
  : Infinity;

const galleryArg = args.find(a => a.startsWith('--gallery='));
const GALLERY_TARGET = galleryArg
  ? Number(galleryArg.split('=')[1])
  : 4;

if (![3, 4, 5].includes(GALLERY_TARGET)) {
  console.error('Gallery target must be 3, 4, or 5.');
  process.exit(1);
}

const STATE_FILE = '.tour-images-state.json';

const sanity = createClient({
  projectId: PUBLIC_SANITY_PROJECT_ID,
  dataset: PUBLIC_SANITY_DATASET,
  apiVersion: '2024-01-01',
  useCdn: false,
  token: SANITY_WRITE_TOKEN
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ------------------------------------
// Progress state
// ------------------------------------

async function loadState() {
  try {
    const saved = JSON.parse(
      await fs.readFile(STATE_FILE, 'utf8')
    );

    return {
      usedPhotoIds: saved.usedPhotoIds ?? [],
      report: saved.report ?? []
    };
  } catch {
    return {
      usedPhotoIds: [],
      report: []
    };
  }
}

const state = await loadState();
const used = new Set(state.usedPhotoIds);

async function saveState() {
  await fs.writeFile(
    STATE_FILE,
    JSON.stringify(
      {
        usedPhotoIds: [...used],
        report: state.report
      },
      null,
      2
    )
  );
}

// ------------------------------------
// Pixabay search
// ------------------------------------

async function pixabaySearch(query) {
  const url = new URL('https://pixabay.com/api/');

  url.searchParams.set('key', PIXABAY_API_KEY);
  url.searchParams.set('q', query.slice(0, 100));
  url.searchParams.set('image_type', 'photo');
  url.searchParams.set('orientation', 'horizontal');
  url.searchParams.set('min_width', '1600');
  url.searchParams.set('safesearch', 'true');
  url.searchParams.set('order', 'popular');
  url.searchParams.set('per_page', '50');

  let retries = 0;

  while (true) {
    const res = await fetch(url);

    if (res.status === 429) {
      retries++;

      if (retries > 8) {
        throw new Error('Pixabay rate limit: maximum retries reached.');
      }

      const resetHeader = res.headers.get('x-ratelimit-reset');
      const resetSeconds = Number(resetHeader) || 60;
      const waitMs = (resetSeconds + 2) * 1000;

      console.log(
        `  Pixabay rate limit reached. Waiting ${Math.round(waitMs / 1000)} seconds...`
      );

      await sleep(waitMs);
      continue;
    }

    if (!res.ok) {
      throw new Error(
        `Pixabay ${res.status}: ${await res.text()}`
      );
    }

    const remainingHeader = res.headers.get('x-ratelimit-remaining');

    if (remainingHeader !== null) {
      const remaining = Number(remainingHeader);

      if (Number.isFinite(remaining) && remaining <= 1) {
        const resetHeader = res.headers.get('x-ratelimit-reset');
        const resetSeconds = Number(resetHeader) || 60;

        console.log('  Approaching Pixabay rate limit. Pausing...');
        await sleep((resetSeconds + 2) * 1000);
      }
    }

    const data = await res.json();
    return data.hits ?? [];
  }
}

// ------------------------------------
// Keywords and photo selection
// ------------------------------------

const words = value =>
  (value ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(word => word.length > 3);

function pickPhotos(hits, keywords, count, excluded) {
  return hits
    .filter(photo =>
      !excluded.has(photo.id) &&
      photo.imageWidth > photo.imageHeight &&
      photo.largeImageURL
    )
    .map(photo => {
      const tags = (photo.tags ?? '').toLowerCase();

      const score = keywords.filter(keyword =>
        tags.includes(keyword)
      ).length;

      return { photo, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(item => item.photo);
}

// Search multiple terms until we have enough photos.
async function findPhotos(tour, needed) {
  if (needed <= 0) return [];

  const keywords = [
    ...new Set([
      ...words(tour.title),
      ...words(tour.country),
      ...words(tour.category)
    ])
  ];

  const attempts = [
    {
      level: 'title+country',
      query: `${tour.title} ${tour.country}`
    },
    {
      level: 'title',
      query: tour.title
    },
    {
      level: 'country+category',
      query: `${tour.country} ${tour.category ?? ''}`.trim()
    },
    {
      level: 'country',
      query: `${tour.country} travel`
    }
  ];

  const selected = [];
  const reserved = new Set(used);
  const searchesUsed = [];

  for (const attempt of attempts) {
    if (selected.length >= needed) break;

    console.log(`  Searching: ${attempt.query}`);

    const hits = await pixabaySearch(attempt.query);

    const photos = pickPhotos(
      hits,
      keywords,
      needed - selected.length,
      reserved
    );

    for (const photo of photos) {
      selected.push(photo);
      reserved.add(photo.id);
    }

    if (photos.length) {
      searchesUsed.push(attempt.level);
    }
  }

  return {
    photos: selected,
    searchesUsed
  };
}

// ------------------------------------
// Upload and Sanity helpers
// ------------------------------------

async function uploadPhoto(photo) {
  const res = await fetch(photo.largeImageURL);

  if (!res.ok) {
    throw new Error(`Image download failed: ${res.status}`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());

  return sanity.assets.upload('image', buffer, {
    filename: `pixabay-${photo.id}.jpg`,
    contentType: 'image/jpeg'
  });
}

const imageRef = asset => ({
  _type: 'image',
  asset: {
    _type: 'reference',
    _ref: asset._id
  }
});

// ------------------------------------
// Main
// ------------------------------------

const tours = await sanity.fetch(`
  *[
    _type == "tour" &&
    !(_id in path("drafts.**"))
  ]
  | order(title asc) {
    _id,
    title,
    country,
    category,
    "slug": slug.current,
    image,
    gallery
  }
`);

console.log(`\nFound ${tours.length} published tours.`);
console.log(`Gallery target: ${GALLERY_TARGET} images per tour.`);
console.log(`Cover image: 1 per tour.`);
console.log(DRY ? '\nDRY RUN: Nothing will be uploaded.\n' : '\nStarting uploads...\n');

let processed = 0;
let updated = 0;
let skipped = 0;
let failed = 0;

for (const tour of tours) {
  if (processed >= LIMIT) break;

  const hasCover = Boolean(tour.image?.asset?._ref);
  const existingGallery = tour.gallery ?? [];
  const galleryCount = existingGallery.length;

  const missingGallery = Math.max(
    0,
    GALLERY_TARGET - galleryCount
  );

  const missingCover = !hasCover;

  const needed = (missingCover ? 1 : 0) + missingGallery;

  if (needed === 0) {
    skipped++;
    console.log(
      `SKIP: ${tour.title} — already has a cover and ${galleryCount} gallery images.`
    );
    continue;
  }

  processed++;

  console.log(`\n[${processed}] ${tour.title} (${tour.country})`);
  console.log(
    `  Cover: ${hasCover ? 'already exists' : 'missing'}`
  );
  console.log(
    `  Gallery: ${galleryCount}/${GALLERY_TARGET}`
  );
  console.log(`  Images needed: ${needed}`);

  try {
    const result = await findPhotos(tour, needed);
    const photos = result.photos;

    if (!photos.length) {
      console.log('  No suitable photos found. Skipping.');

      state.report.push({
        slug: tour.slug,
        title: tour.title,
        status: 'NO_PHOTOS',
        date: new Date().toISOString()
      });

      if (!DRY) await saveState();

      failed++;
      continue;
    }

    const coverPhoto = missingCover ? photos[0] : null;
    const galleryPhotos = missingCover
      ? photos.slice(1)
      : photos;

    console.log(
      `  Found ${photos.length}/${needed} required images.`
    );

    if (DRY) {
      console.log(
        `  Would add ${coverPhoto ? '1 cover' : '0 covers'} and ${galleryPhotos.length} gallery images.`
      );
      continue;
    }

    // Upload missing cover, if necessary.
    let newCover = null;

    if (coverPhoto) {
      console.log('  Uploading cover...');
      newCover = await uploadPhoto(coverPhoto);
    }

    // Upload missing gallery images.
    const galleryAssets = [];

    for (const photo of galleryPhotos) {
      console.log(`  Uploading gallery image ${galleryAssets.length + 1}/${galleryPhotos.length}...`);
      const asset = await uploadPhoto(photo);
      galleryAssets.push(asset);
    }

    // Preserve all existing gallery images.
    const newGallery = [
      ...existingGallery,
      ...galleryAssets.map(asset => ({
        _key: randomUUID().slice(0, 12),
        ...imageRef(asset)
      }))
    ];

    const patch = {};

    if (newCover) {
      patch.image = imageRef(newCover);
      patch.imageCredit =
        `Image by ${coverPhoto.user} on Pixabay (${coverPhoto.pageURL})`;
    }

    if (galleryAssets.length) {
      patch.gallery = newGallery;
    }

    if (Object.keys(patch).length) {
      await sanity.patch(tour._id).set(patch).commit();
    }

    // Record photos only after successful Sanity update.
    for (const photo of photos) {
      used.add(photo.id);
    }

    state.report.push({
      slug: tour.slug,
      title: tour.title,
      status: 'UPDATED',
      coverAdded: Boolean(newCover),
      galleryBefore: galleryCount,
      galleryAfter: newGallery.length,
      photoIds: photos.map(photo => photo.id),
      date: new Date().toISOString()
    });

    await saveState();

    updated++;

    console.log(
      `  SUCCESS: ${newCover ? 'Cover added. ' : ''}Gallery now has ${newGallery.length} images.`
    );

  } catch (err) {
    console.error(`  FAILED: ${err.message}`);
    failed++;

    state.report.push({
      slug: tour.slug,
      title: tour.title,
      status: 'FAILED',
      error: err.message,
      date: new Date().toISOString()
    });

    if (!DRY) await saveState();
  }
}

console.log('\n--------------------------------');
console.log('IMAGE IMPORT SUMMARY');
console.log('--------------------------------');
console.log(`Tours found: ${tours.length}`);
console.log(`Tours processed: ${processed}`);
console.log(`Tours updated: ${updated}`);
console.log(`Already complete: ${skipped}`);
console.log(`Failed or no photos: ${failed}`);
console.log(`Dry run: ${DRY}`);
console.log(`Progress file: ${STATE_FILE}`);
console.log('--------------------------------\n');
