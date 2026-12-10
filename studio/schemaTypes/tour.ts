import { defineField, defineType } from 'sanity';

export default defineType({
	name: 'tour',
	title: 'Tour',
	type: 'document',
	fields: [
		defineField({ name: 'title', title: 'Title', type: 'string', validation: (r) => r.required() }),
		defineField({
			name: 'slug',
			title: 'Slug',
			type: 'slug',
			options: { source: 'title' },
			validation: (r) => r.required()
		}),
		defineField({ name: 'country', title: 'Country name', type: 'string', validation: (r) => r.required() }),
		defineField({
			name: 'countrySlug',
			title: 'Country slug',
			type: 'string',
			description: 'Must match a destination slug, e.g. "nigeria", "kenya".',
			validation: (r) => r.required()
		}),
		defineField({
			name: 'category',
			title: 'Category',
			type: 'string',
			options: {
				list: ['City Break', 'Safari', 'Cultural', 'Coastal', 'Adventure', 'Art']
			}
		}),
		defineField({ name: 'image', title: 'Cover image', type: 'image', options: { hotspot: true } }),
		defineField({
			name: 'gallery',
			title: 'Gallery',
			type: 'array',
			of: [{ type: 'image', options: { hotspot: true } }]
		}),
		defineField({ name: 'duration', title: 'Duration', type: 'string' }),
		defineField({ name: 'groupSize', title: 'Group size', type: 'string' }),
		defineField({ name: 'price', title: 'Price per person (USD)', type: 'number', validation: (r) => r.required() }),
		defineField({ name: 'rating', title: 'Rating', type: 'number' }),
		defineField({ name: 'reviewCount', title: 'Review count', type: 'number' }),
		defineField({ name: 'summary', title: 'Summary', type: 'text' }),
		defineField({ name: 'highlights', title: 'Highlights', type: 'array', of: [{ type: 'string' }] }),
		defineField({ name: 'includes', title: 'Includes', type: 'array', of: [{ type: 'string' }] }),
		defineField({ name: 'popular', title: 'Popular?', type: 'boolean' }),
		defineField({
			name: 'available',
			title: 'Available for booking?',
			type: 'boolean',
			initialValue: true,
			description: 'Leave ON for tours people can book. Switch OFF when the tour cannot be booked right now. Visitors will see "Not available" with your note below, and nobody can book it.'
		}),
		defineField({
			name: 'unavailableNote',
			title: 'Why is it unavailable? (shown to visitors)',
			type: 'string',
			description: 'Example: "Fully booked until March 2027" or "Not running during the rainy season". Only shown when "Available for booking?" is OFF.',
			hidden: ({ document }) => document?.available !== false
		}),
		defineField({ name: 'seo', title: 'SEO', type: 'seo' })
	],
	preview: {
		select: { title: 'title', subtitle: 'country', media: 'image' }
	}
});