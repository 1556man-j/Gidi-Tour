import { defineField, defineType } from 'sanity';

export default defineType({
	name: 'announcement',
	title: 'Push announcement',
	type: 'document',
	fields: [
		defineField({ name: 'title', title: 'Internal name (only you see this)', type: 'string', validation: (r) => r.required() }),
		defineField({
			name: 'pushTitle',
			title: 'Notification title',
			type: 'string',
			description: 'Short and clear, for example "New tour: Lagos Food Walk".',
			validation: (r) => r.required().max(50)
		}),
		defineField({
			name: 'pushBody',
			title: 'Notification message',
			type: 'string',
			description: 'One or two short sentences.',
			validation: (r) => r.required().max(120)
		}),
		defineField({
			name: 'linkedTour',
			title: 'Open this tour when tapped (optional)',
			type: 'reference',
			to: [{ type: 'tour' }]
		}),
		defineField({
			name: 'sendNow',
			title: 'Send this notification when I publish',
			type: 'boolean',
			initialValue: false,
			description:
				'Turn ON, then click Publish, to send. It goes only to people who switched on "Offers and news" in the app. It is sent once, and only one announcement can be sent every 24 hours.',
			readOnly: ({ document }) => !!document?.sentAt
		}),
		defineField({ name: 'sentAt', title: 'Sent at', type: 'datetime', readOnly: true }),
		defineField({ name: 'sentCount', title: 'Phones reached', type: 'number', readOnly: true }),
		defineField({ name: 'sendError', title: 'Why it was not sent', type: 'string', readOnly: true })
	],
	preview: { select: { title: 'title', subtitle: 'sentAt' } }
});
