import { createClient } from '@sanity/client';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';

// ======================================================
// GIDI TOUR - DESTINATION CONTENT & IMAGE POPULATION
// ======================================================

// Load environment variables from available .env files.
for (const file of ['.env', '../.env']) {
    try {
        process.loadEnvFile(file);
    } catch {}
}

const PROJECT_ID = process.env.PUBLIC_SANITY_PROJECT_ID || 'hxcb2tkw';
const DATASET = process.env.PUBLIC_SANITY_DATASET || 'production';
const TOKEN = process.env.SANITY_WRITE_TOKEN;

if (!TOKEN) {
	console.error('ERROR: SANITY_WRITE_TOKEN is missing.');
	console.error('Add SANITY_WRITE_TOKEN to your project-root .env file.');
	process.exit(1);
}

const client = createClient({
	projectId: PROJECT_ID,
	dataset: DATASET,
	apiVersion: '2025-01-01',
	token: TOKEN,
	useCdn: false
});

const PIXABAY_API = 'https://pixabay.com/api/';
const PIXABAY_API_KEY = process.env.PIXABAY_API_KEY;
const GALLERY_TARGET = 4;
const SEARCH_CACHE_FILE = '.destination-image-search-cache.json';
const CREDIT_FILE = '.destination-image-credits.json';
const usedImageIds = new Set();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const makeKey = () => randomUUID().replaceAll('-', '').slice(0, 12);

const hasValue = (value) =>
	value !== undefined &&
	value !== null &&
	value !== '' &&
	(!Array.isArray(value) || value.length > 0);

// ======================================================
// DESTINATION DATA
// ======================================================

const destinations = [
	{
		name: 'Nigeria',
		slug: 'nigeria',
		region: 'West Africa',
		heroSearch: 'Lagos Nigeria skyline waterfront',
		intro: 'Nigeria is a lively West African country known for its rich culture, welcoming people, beautiful landscapes and exciting cities. From the energy of Lagos to the historic streets of northern cities, there is always something new to discover. Visitors can enjoy local food, music, art, festivals and unforgettable experiences.',
		bestTime: 'November to March, during the dry season.',
		duration: '7–14 days',
		cities: [
			{
				name: 'Lagos',
				blurb: 'Experience the energy of Nigeria in Lagos, with beautiful beaches, nightlife, art galleries, markets and some of the country’s best restaurants.',
				search: 'Lagos Nigeria city skyline',
				gallery: ['Lekki Conservation Centre Lagos', 'Tarkwa Bay Lagos beach']
			},
			{
				name: 'Abuja',
				blurb: 'Explore Nigeria’s capital, known for its organised city layout, green spaces, impressive landmarks and relaxed atmosphere.',
				search: 'Abuja Nigeria city skyline',
				gallery: ['Zuma Rock Nigeria', 'Jabi Lake Abuja']
			},
			{
				name: 'Calabar',
				blurb: 'Discover a beautiful coastal city with rich history, colourful festivals, delicious local food and access to nature attractions.',
				search: 'Calabar Cross River Nigeria',
				gallery: ['Tinapa Calabar Nigeria', 'Kwa Falls Nigeria']
			}
		],
		thingsToDo: [
			'Explore the beaches and entertainment spots in Lagos.',
			'Visit Lekki Conservation Centre and walk across its canopy walkway.',
			'Discover the National Museum in Lagos.',
			'Explore Zuma Rock and other natural attractions around Abuja.',
			'Experience the Calabar Carnival and local cultural festivals.',
			'Enjoy traditional Nigerian food and live music.',
			'Visit local art galleries, craft markets and historical sites.'
		],
		food: [
			{ name: 'Jollof Rice', desc: 'A popular West African rice dish cooked in a rich tomato and pepper sauce, often served with chicken or fish.' },
			{ name: 'Pounded Yam and Egusi', desc: 'A much-loved Nigerian meal made with smooth pounded yam and a thick melon-seed soup.' },
			{ name: 'Suya', desc: 'Spicy grilled meat coated with a special peanut and pepper seasoning.' },
			{ name: 'Akara', desc: 'Deep-fried bean cakes commonly enjoyed as breakfast or a snack.' }
		],
		travelTips: [
			'Use trusted transport services, particularly when travelling around major cities.',
			'Carry some cash because smaller businesses may not accept cards.',
			'Check local travel advice and security conditions before travelling between states.',
			'Drink bottled or properly treated water.',
			'Respect local customs and ask before photographing people.'
		]
	},

	{
		name: 'Kenya',
		slug: 'kenya',
		region: 'East Africa',
		heroSearch: 'Kenya Maasai Mara safari landscape',
		intro: 'Kenya is one of Africa’s most exciting travel destinations, famous for its wildlife, beautiful beaches and stunning landscapes. From unforgettable safaris in the Maasai Mara to the lively streets of Nairobi and the coast of Mombasa, Kenya offers a wonderful mix of adventure, relaxation and culture.',
		bestTime: 'June to October for wildlife viewing; January to February for warm, dry weather.',
		duration: '7–14 days',
		cities: [
			{
				name: 'Nairobi',
				blurb: 'Discover Kenya’s busy capital, where modern city life meets wildlife experiences, museums, markets and vibrant restaurants.',
				search: 'Nairobi Kenya skyline',
				gallery: ['Nairobi National Park Kenya', 'Giraffe Centre Nairobi']
			},
			{
				name: 'Mombasa',
				blurb: 'Enjoy beautiful beaches, historic Swahili architecture, coastal food and a relaxed atmosphere along the Indian Ocean.',
				search: 'Mombasa Kenya old town',
				gallery: ['Fort Jesus Mombasa', 'Diani Beach Kenya']
			},
			{
				name: 'Naivasha',
				blurb: 'A peaceful destination known for Lake Naivasha, wildlife, boat rides and beautiful views of the Great Rift Valley.',
				search: 'Lake Naivasha Kenya',
				gallery: ['Hell Gate National Park Kenya', 'Crescent Island Naivasha']
			}
		],
		thingsToDo: [
			'Go on a wildlife safari in the Maasai Mara.',
			'Visit Nairobi National Park.',
			'Explore Fort Jesus and Old Town Mombasa.',
			'Relax on Diani Beach.',
			'Take a boat trip on Lake Naivasha.',
			'Discover Kenyan culture, crafts and traditional markets.',
			'Enjoy local coffee and Kenyan cuisine.'
		],
		food: [
			{ name: 'Nyama Choma', desc: 'Kenyan-style roasted meat, usually served with vegetables or ugali.' },
			{ name: 'Ugali', desc: 'A firm maize-based staple commonly eaten with meat, fish or vegetable dishes.' },
			{ name: 'Sukuma Wiki', desc: 'A popular green vegetable dish cooked with onions and tomatoes.' },
			{ name: 'Pilau', desc: 'A fragrant rice dish prepared with spices and often served with meat.' }
		],
		travelTips: [
			'Book popular safari experiences in advance.',
			'Bring neutral-coloured clothing for wildlife safaris.',
			'Carry sunscreen and insect repellent.',
			'Use licensed guides for wildlife experiences.',
			'Check entry and visa requirements before travelling.'
		]
	},

	{
		name: 'Ghana',
		slug: 'ghana',
		region: 'West Africa',
		heroSearch: 'Accra Ghana city coastline',
		intro: 'Ghana is a welcoming West African destination filled with history, colourful traditions, beautiful beaches and lively cities. Visitors can explore the historic castles of Cape Coast, enjoy the energy of Accra and experience the warmth of Ghanaian hospitality. It is a great destination for culture, food and adventure.',
		bestTime: 'November to March, during the dry season.',
		duration: '5–10 days',
		cities: [
			{
				name: 'Accra',
				blurb: 'Enjoy the capital’s lively markets, art spaces, beaches, restaurants and exciting nightlife.',
				search: 'Accra Ghana skyline',
				gallery: ['Labadi Beach Accra', 'Kwame Nkrumah Memorial Park']
			},
			{
				name: 'Cape Coast',
				blurb: 'Explore Ghana’s important coastal history, colonial architecture, fishing communities and beautiful beaches.',
				search: 'Cape Coast Ghana castle',
				gallery: ['Elmina Castle Ghana', 'Kakum National Park Ghana']
			},
			{
				name: 'Kumasi',
				blurb: 'Discover the heart of Ashanti culture, traditional crafts, colourful markets and fascinating historical landmarks.',
				search: 'Kumasi Ghana city',
				gallery: ['Manhyia Palace Kumasi', 'Kejetia Market Kumasi']
			}
		],
		thingsToDo: [
			'Visit the Kwame Nkrumah Memorial Park.',
			'Explore Cape Coast Castle and Elmina Castle.',
			'Walk across the canopy walkway at Kakum National Park.',
			'Experience the Makola Market in Accra.',
			'Discover Ashanti traditions in Kumasi.',
			'Relax at Labadi Beach.',
			'Taste traditional Ghanaian dishes.'
		],
		food: [
			{ name: 'Jollof Rice', desc: 'A flavourful rice dish cooked with tomatoes, peppers and spices.' },
			{ name: 'Waakye', desc: 'Rice and beans cooked together and served with a variety of delicious sides.' },
			{ name: 'Banku and Tilapia', desc: 'A fermented maize and cassava dough served with grilled fish and spicy pepper sauce.' },
			{ name: 'Fufu and Light Soup', desc: 'A traditional meal made with pounded cassava and plantain, served with a tasty soup.' }
		],
		travelTips: [
			'Carry some Ghanaian cedis for local purchases.',
			'Try local food from busy, well-reviewed restaurants.',
			'Visit historical sites with knowledgeable guides.',
			'Pack light clothing suitable for warm weather.',
			'Respect local traditions and customs.'
		]
	},

	{
		name: 'Rwanda',
		slug: 'rwanda',
		region: 'East Africa',
		heroSearch: 'Kigali Rwanda green hills city',
		intro: 'Rwanda is a beautiful East African country known for its green hills, clean cities, rich culture and remarkable wildlife experiences. Travellers can explore Kigali, discover beautiful national parks and enjoy unforgettable mountain gorilla trekking experiences. It is an excellent destination for nature lovers and cultural exploration.',
		bestTime: 'June to September and December to February.',
		duration: '5–10 days',
		cities: [
			{
				name: 'Kigali',
				blurb: 'Explore Rwanda’s welcoming capital, known for its clean streets, cultural attractions, local markets and growing food scene.',
				search: 'Kigali Rwanda city skyline',
				gallery: ['Kigali Convention Centre', 'Kigali city hills Rwanda']
			},
			{
				name: 'Musanze',
				blurb: 'The gateway to Volcanoes National Park, offering beautiful mountain scenery and unforgettable wildlife adventures.',
				search: 'Musanze Rwanda Volcanoes',
				gallery: ['Volcanoes National Park Rwanda', 'Mount Bisoke Rwanda']
			},
			{
				name: 'Rubavu',
				blurb: 'Enjoy a relaxing lakeside destination with beautiful views of Lake Kivu, waterfront activities and peaceful surroundings.',
				search: 'Rubavu Gisenyi Lake Kivu Rwanda',
				gallery: ['Lake Kivu Rwanda', 'Gisenyi Rwanda beach']
			}
		],
				thingsToDo: [
			'Visit the Kigali Genocide Memorial.',
			'Go gorilla trekking in Volcanoes National Park.',
			'Explore Lake Kivu and enjoy its waterfront scenery.',
			'Discover Rwanda’s coffee and tea culture.',
			'Visit local craft markets.',
			'Explore Nyungwe Forest National Park.',
			'Enjoy traditional Rwandan food.'
		],
		food: [
			{ name: 'Brochettes', desc: 'Grilled meat or fish skewers commonly enjoyed in restaurants and local food spots.' },
			{ name: 'Isombe', desc: 'Cassava leaves cooked with groundnuts and other ingredients.' },
			{ name: 'Ugali', desc: 'A maize-based staple commonly served with vegetables and meat.' },
			{ name: 'Akabenz', desc: 'A popular Rwandan pork dish often served with plantain or other sides.' }
		],
		travelTips: [
			'Book gorilla trekking permits well in advance.',
			'Pack comfortable walking shoes for nature activities.',
			'Bring rain protection, especially during wet seasons.',
			'Respect wildlife and follow park guide instructions.',
			'Carry some local currency for smaller purchases.'
		]
	},

	{
		name: 'Tanzania',
		slug: 'tanzania',
		region: 'East Africa',
		heroSearch: 'Tanzania Serengeti safari landscape',
		intro: 'Tanzania is a spectacular African destination offering world-famous wildlife safaris, beautiful islands and breathtaking natural scenery. From the Serengeti plains to the beaches of Zanzibar and the slopes of Mount Kilimanjaro, the country offers experiences for adventure seekers, nature lovers and travellers looking to relax.',
		bestTime: 'June to October for safaris; June to October and December to February for Zanzibar.',
		duration: '7–14 days',
		cities: [
			{
				name: 'Arusha',
				blurb: 'A popular starting point for northern Tanzania safaris, surrounded by beautiful scenery and access to major national parks.',
				search: 'Arusha Tanzania city Mount Meru',
				gallery: ['Arusha National Park Tanzania', 'Mount Meru Tanzania']
			},
			{
				name: 'Zanzibar City',
				blurb: 'Explore Stone Town’s historic streets, local markets and beautiful coastal surroundings on this famous island destination.',
				search: 'Stone Town Zanzibar Tanzania',
				gallery: ['Zanzibar beach Tanzania', 'Forodhani Gardens Zanzibar']
			},
			{
				name: 'Moshi',
				blurb: 'A welcoming town at the foot of Mount Kilimanjaro and a popular base for mountain trekking and coffee experiences.',
				search: 'Moshi Tanzania Mount Kilimanjaro',
				gallery: ['Mount Kilimanjaro Tanzania', 'Materuni Waterfalls Tanzania']
			}
		],
		thingsToDo: [
			'Go on a safari in Serengeti National Park.',
			'Explore the Ngorongoro Conservation Area.',
			'Relax on the beaches of Zanzibar.',
			'Discover the historic streets of Stone Town.',
			'Trek Mount Kilimanjaro with a licensed operator.',
			'Visit local coffee farms near Moshi.',
			'Experience traditional Maasai culture respectfully.'
		],
		food: [
			{ name: 'Ugali', desc: 'A maize-based staple served with vegetables, fish or meat.' },
			{ name: 'Nyama Choma', desc: 'Grilled meat enjoyed with local sides and sauces.' },
			{ name: 'Zanzibar Pilau', desc: 'Spiced rice with a rich blend of aromatic ingredients.' },
			{ name: 'Chipsi Mayai', desc: 'A popular street food made from fried potatoes and eggs.' }
		],
		travelTips: [
			'Book safaris and mountain treks with licensed operators.',
			'Carry warm clothing for high-altitude destinations.',
			'Use insect repellent in appropriate areas.',
			'Check ferry schedules when travelling to Zanzibar.',
			'Respect wildlife and follow national park rules.'
		]
	},

	{
		name: 'Egypt',
		slug: 'egypt',
		region: 'North Africa',
		heroSearch: 'Giza pyramids Egypt desert',
		intro: 'Egypt is a fascinating destination where ancient history meets modern city life. Home to the famous pyramids, historic temples and the mighty River Nile, Egypt offers travellers an opportunity to explore one of the world’s most remarkable civilisations. Visitors can also enjoy Red Sea beaches, traditional markets and delicious local food.',
		bestTime: 'October to April, when temperatures are generally cooler.',
		duration: '7–12 days',
		cities: [
			{
				name: 'Cairo',
				blurb: 'Discover Egypt’s bustling capital, with ancient landmarks, museums, traditional markets and the nearby Giza pyramids.',
				search: 'Cairo Egypt city skyline Nile',
				gallery: ['Great Pyramid of Giza Egypt', 'Egyptian Museum Cairo']
			},
			{
				name: 'Luxor',
				blurb: 'Explore some of Egypt’s most impressive ancient temples, tombs and archaeological landmarks along the Nile.',
				search: 'Luxor Egypt Karnak Temple',
				gallery: ['Valley of the Kings Egypt', 'Luxor Temple Egypt']
			},
			{
				name: 'Hurghada',
				blurb: 'Relax along the Red Sea with beautiful beaches, diving opportunities, boat trips and clear blue waters.',
				search: 'Hurghada Egypt Red Sea',
				gallery: ['Red Sea coral reef Egypt', 'Hurghada beach Egypt']
			}
		],
		thingsToDo: [
			'Visit the Great Pyramids of Giza.',
			'Explore the Egyptian Museum.',
			'Take a Nile River cruise.',
			'Discover the temples of Luxor and Karnak.',
			'Visit the Valley of the Kings.',
			'Go snorkelling or diving in the Red Sea.',
			'Explore traditional markets and Egyptian food.'
		],
		food: [
			{ name: 'Koshari', desc: 'A filling Egyptian street food made with rice, lentils, pasta and tomato sauce.' },
			{ name: 'Ful Medames', desc: 'Slow-cooked fava beans traditionally enjoyed for breakfast.' },
			{ name: 'Molokhia', desc: 'A traditional green soup often served with rice or bread.' },
			{ name: 'Taameya', desc: 'Egyptian-style falafel made mainly from fava beans.' }
		],
		travelTips: [
			'Visit major archaeological sites early to avoid the midday heat.',
			'Carry sunscreen and drink enough water.',
			'Use licensed guides when exploring historical sites.',
			'Agree on prices before using informal transport services.',
			'Respect local dress expectations, especially at religious sites.'
		]
	},

	{
		name: 'Morocco',
		slug: 'morocco',
		region: 'North Africa',
		heroSearch: 'Marrakech Morocco old medina',
		intro: 'Morocco is a colourful North African destination known for its historic medinas, beautiful architecture, desert landscapes and rich food culture. Travellers can wander through the markets of Marrakech, explore the blue streets of Chefchaouen and discover the dramatic scenery of the Atlas Mountains and Sahara Desert.',
		bestTime: 'March to May and September to November.',
		duration: '7–14 days',
		cities: [
			{
				name: 'Marrakech',
				blurb: 'Experience traditional Moroccan markets, beautiful palaces, gardens, local food and the lively atmosphere of the old medina.',
				search: 'Marrakech Morocco medina',
				gallery: ['Jemaa el Fnaa Marrakech', 'Bahia Palace Marrakech']
			},
			{
				name: 'Fes',
				blurb: 'Explore one of Morocco’s most historic cities, famous for its ancient medina, traditional crafts and beautiful architecture.',
				search: 'Fes Morocco old medina',
				gallery: ['Chouara Tannery Fes', 'Al Quaraouiyine Mosque Fes']
			},
			{
				name: 'Chefchaouen',
				blurb: 'Discover the famous blue-painted streets of this peaceful mountain town, perfect for photography and relaxed exploration.',
				search: 'Chefchaouen Morocco blue city',
				gallery: ['Chefchaouen blue streets Morocco', 'Rif Mountains Morocco']
			}
		],
		thingsToDo: [
			'Explore the souks and medina of Marrakech.',
			'Visit the Bahia Palace.',
			'Discover the historic medina of Fes.',
			'Photograph the blue streets of Chefchaouen.',
			'Take a guided trip into the Sahara Desert.',
			'Explore the Atlas Mountains.',
			'Enjoy traditional Moroccan food and mint tea.'
		],
		food: [
			{ name: 'Tagine', desc: 'A slow-cooked dish prepared in a traditional clay pot with vegetables, spices and meat or fish.' },
			{ name: 'Couscous', desc: 'Steamed semolina traditionally served with vegetables and meat.' },
			{ name: 'Pastilla', desc: 'A traditional pastry combining sweet and savoury flavours.' },
			{ name: 'Harira', desc: 'A rich Moroccan soup commonly prepared with tomatoes, lentils and chickpeas.' }
		],
		travelTips: [
			'Wear comfortable shoes for walking through old medinas.',
			'Agree on taxi fares before starting your journey.',
			'Carry some Moroccan dirhams for local purchases.',
			'Book desert trips with reputable tour operators.',
			'Respect local customs and dress appropriately.'
		]
	},

	{
		name: 'South Africa',
		slug: 'south-africa',
		region: 'Southern Africa',
		heroSearch: 'Cape Town South Africa Table Mountain',
		intro: 'South Africa is a diverse destination offering spectacular scenery, exciting cities, wildlife adventures and beautiful coastlines. Visitors can explore Cape Town, enjoy safaris, discover the country’s rich history and experience a wide range of cultures and cuisines. It is an excellent choice for both adventure and relaxation.',
		bestTime: 'September to April for Cape Town; May to September for many safari experiences.',
		duration: '10–14 days',
		cities: [
			{
				name: 'Cape Town',
				blurb: 'Enjoy dramatic mountain views, beautiful beaches, waterfront attractions, restaurants and a vibrant cultural scene.',
				search: 'Cape Town South Africa Table Mountain',
				gallery: ['Cape Point South Africa', 'V&A Waterfront Cape Town']
			},
			{
				name: 'Johannesburg',
				blurb: 'Discover South Africa’s largest city, with fascinating museums, art spaces, historical attractions and lively neighbourhoods.',
				search: 'Johannesburg South Africa skyline',
				gallery: ['Apartheid Museum Johannesburg', 'Constitution Hill Johannesburg']
			},
			{
				name: 'Durban',
				blurb: 'Experience a warm coastal city famous for its beaches, Indian-influenced food culture and relaxed seaside atmosphere.',
				search: 'Durban South Africa beachfront',
				gallery: ['uShaka Marine World Durban', 'Golden Mile Durban']
			}
		],
		thingsToDo: [
			'Take a cable car or hike up Table Mountain.',
			'Explore the V&A Waterfront in Cape Town.',
			'Visit Robben Island.',
			'Discover the history of Soweto and Johannesburg.',
			'Enjoy a safari in Kruger National Park.',
			'Relax along Durban’s Golden Mile.',
			'Explore South African food and wine regions.'
		],
		food: [
			{ name: 'Bobotie', desc: 'A traditional baked dish made with spiced minced meat and an egg-based topping.' },
			{ name: 'Bunny Chow', desc: 'A Durban speciality consisting of a hollowed loaf of bread filled with curry.' },
			{ name: 'Braai', desc: 'The South African tradition of outdoor grilling and sharing food.' },
			{ name: 'Biltong', desc: 'Seasoned and dried meat commonly enjoyed as a snack.' }
		],
		travelTips: [
			'Plan transport carefully and use reputable services.',
			'Follow local safety advice, particularly at night.',
			'Pack clothing for different weather conditions.',
			'Book popular safari activities ahead of time.',
			'Check driving and road conditions before long journeys.'
		]
	},

	{
		name: 'United Kingdom',
		slug: 'united-kingdom',
		region: 'Europe',
		heroSearch: 'London United Kingdom skyline Big Ben',
		intro: 'The United Kingdom offers a fascinating mix of historic landmarks, modern cities, beautiful countryside and diverse cultures. From the famous attractions of London to the historic streets of Edinburgh and the cultural energy of Manchester, visitors can enjoy museums, castles, food, shopping and unforgettable city experiences.',
		bestTime: 'May to September for generally milder weather.',
		duration: '7–14 days',
		cities: [
						{
				name: 'London',
				blurb: 'Explore world-famous landmarks, museums, theatres, shopping districts and a diverse food scene in one of the world’s most exciting cities.',
				search: 'London United Kingdom Big Ben skyline',
				gallery: ['Tower Bridge London', 'Buckingham Palace London']
			},
			{
				name: 'Edinburgh',
				blurb: 'Discover Scotland’s historic capital, with its impressive castle, beautiful old streets, cultural festivals and dramatic scenery.',
				search: 'Edinburgh Scotland castle skyline',
				gallery: ['Edinburgh Castle Scotland', 'Royal Mile Edinburgh']
			},
			{
				name: 'Manchester',
				blurb: 'Enjoy a lively city known for its music, football heritage, restaurants, shopping and impressive industrial history.',
				search: 'Manchester England city skyline',
				gallery: ['Manchester Town Hall', 'Old Trafford Manchester']
			}
		],
		thingsToDo: [
			'Visit the Tower of London and Tower Bridge.',
			'Explore the British Museum.',
			'See Buckingham Palace and Westminster.',
			'Discover Edinburgh Castle and the Royal Mile.',
			'Explore Manchester’s music and football heritage.',
			'Enjoy traditional British afternoon tea.',
			'Take a countryside trip to the Lake District.'
		],
		food: [
			{ name: 'Fish and Chips', desc: 'A classic British meal of battered fish served with chips.' },
			{ name: 'Sunday Roast', desc: 'A traditional meal of roasted meat, vegetables, potatoes and gravy.' },
			{ name: 'Full English Breakfast', desc: 'A filling breakfast often featuring eggs, sausages, beans and toast.' },
			{ name: 'Shepherd’s Pie', desc: 'A comforting baked dish made with minced lamb and mashed potatoes.' }
		],
		travelTips: [
			'Check public transport routes before travelling around major cities.',
			'Carry a contactless payment card for convenient transport payments.',
			'Pack a waterproof jacket because rain can occur throughout the year.',
			'Book popular attractions and train journeys ahead of time.',
			'Remember that Scotland, Wales, Northern Ireland and England have different local attractions and traditions.'
		]
	}
];

// ======================================================
// PIXABAY IMAGE SEARCH AND SANITY UPLOAD
// ======================================================

// Pixabay search responses are cached locally for 24 hours.
// Images are downloaded and uploaded to Sanity, never hotlinked.
let searchCache = {};
let creditLog = [];
let lastPixabayRequest = 0;

async function readJsonFile(file, fallback) {
	try {
		return JSON.parse(await fs.readFile(file, 'utf8'));
	} catch {
		return fallback;
	}
}

async function saveSearchCache() {
	await fs.writeFile(SEARCH_CACHE_FILE, JSON.stringify(searchCache, null, 2));
}

async function saveCreditLog() {
	await fs.writeFile(CREDIT_FILE, JSON.stringify(creditLog, null, 2));
}

async function waitForPixabayWindow() {
	const elapsed = Date.now() - lastPixabayRequest;
	const minimumGap = 3200;
	if (elapsed < minimumGap) await sleep(minimumGap - elapsed);
	lastPixabayRequest = Date.now();
}

async function searchPixabay(search) {
	if (!PIXABAY_API_KEY) {
		throw new Error('PIXABAY_API_KEY is missing. Add it to your project-root .env file.');
	}

	const cacheKey = search.trim().toLowerCase();
	const cached = searchCache[cacheKey];
	if (cached && Date.now() - cached.savedAt < 24 * 60 * 60 * 1000) {
		console.log('   Using cached Pixabay search results.');
		return cached.results || [];
	}

	const params = new URLSearchParams({
		key: PIXABAY_API_KEY,
		q: search.slice(0, 100),
		image_type: 'photo',
		orientation: 'horizontal',
		min_width: '900',
		min_height: '500',
		safesearch: 'true',
		order: 'popular',
		per_page: '50'
	});

	for (let attempt = 1; attempt <= 3; attempt++) {
		await waitForPixabayWindow();
		const response = await fetch(`${PIXABAY_API}?${params}`, {
			headers: { 'User-Agent': 'GidiTourDestinationImporter/2.0' },
			signal: AbortSignal.timeout(30000)
		});

		if (response.status === 429) {
			const retryAfter = Number(response.headers.get('retry-after'));
			const resetAfter = Number(response.headers.get('x-ratelimit-reset'));
			const waitSeconds = retryAfter || resetAfter || 60;
			console.log(`   Pixabay rate limit reached. Waiting ${waitSeconds} seconds...`);
			await sleep(waitSeconds * 1000);
			continue;
		}

		if (response.status >= 500 && attempt < 3) {
			console.log(`   Pixabay temporarily unavailable (${response.status}). Retrying...`);
			await sleep(attempt * 5000);
			continue;
		}

		if (!response.ok) {
			const body = await response.text();
			throw new Error(`Pixabay search failed (${response.status}): ${body.slice(0, 250)}`);
		}

		const data = await response.json();
		const results = (data.hits || []).filter(item =>
			item.id &&
			(item.largeImageURL || item.webformatURL) &&
			Number(item.imageWidth || item.webformatWidth) >= 900 &&
			Number(item.imageHeight || item.webformatHeight) >= 500 &&
			Number(item.imageWidth || item.webformatWidth) > Number(item.imageHeight || item.webformatHeight)
		);

		searchCache[cacheKey] = { savedAt: Date.now(), results };
		await saveSearchCache();
		return results;
	}

	throw new Error(`Pixabay could not complete the search: ${search}`);
}

async function selectPixabayImages(search, count) {
	if (count <= 0) return [];
	const results = await searchPixabay(search);
	const selected = results.filter(item => !usedImageIds.has(String(item.id))).slice(0, count);
	for (const item of selected) usedImageIds.add(String(item.id));
	return selected;
}

async function uploadPixabayImage(photo, label, destinationName, fieldName) {
	const imageUrl = photo.largeImageURL || photo.webformatURL;
	if (!imageUrl) throw new Error(`Pixabay did not return a downloadable image for ${label}`);

	const response = await fetch(imageUrl, {
		headers: { 'User-Agent': 'GidiTourDestinationImporter/2.0' },
		signal: AbortSignal.timeout(45000)
	});
	if (!response.ok) throw new Error(`Image download failed (${response.status}) for ${label}`);

	const contentType = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
	if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
		throw new Error(`Unsupported image type for ${label}: ${contentType || 'unknown'}`);
	}

	const buffer = Buffer.from(await response.arrayBuffer());
	if (buffer.length < 10000) throw new Error(`Downloaded image is too small: ${label}`);

	const extension = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
	const asset = await client.assets.upload('image', buffer, {
		filename: `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${extension}`,
		contentType
	});

	const credit = {
		destination: destinationName,
		field: fieldName,
		label,
		provider: 'Pixabay',
		creator: photo.user || 'Pixabay contributor',
		tags: photo.tags || '',
		sourceUrl: photo.pageURL || 'https://pixabay.com/',
		assetId: asset._id
	};
	creditLog.push(credit);
	await saveCreditLog();

	console.log(`   Uploaded: ${label} (Pixabay contributor: ${credit.creator})`);
	return {
		_type: 'image',
		asset: { _type: 'reference', _ref: asset._id }
	};
}

// ======================================================
// DESTINATION PROCESSING
// ======================================================

async function processDestination(destination) {
	console.log('\n======================================');
	console.log(`DESTINATION: ${destination.name}`);
	console.log('======================================');

	const documentId = `destination-${destination.slug}`;

	const existing = await client.fetch(
		'*[_type == "destination" && slug.current == $slug][0]',
		{ slug: destination.slug }
	);

	const patch = {};

	// Name
	if (!hasValue(existing?.name)) {
		patch.name = destination.name;
	}

	// Slug
	if (!hasValue(existing?.slug?.current)) {
		patch.slug = {
			_type: 'slug',
			current: destination.slug
		};
	}

	// Region
	if (!hasValue(existing?.region)) {
		patch.region = destination.region;
	}

	// Text fields
	for (const field of ['intro', 'bestTime', 'duration', 'thingsToDo', 'food', 'travelTips']) {
		if (!hasValue(existing?.[field])) {
			patch[field] = destination[field];
		}
	}
		// Hero image
	if (!hasValue(existing?.heroImage?.asset?._ref)) {
		try {
			const heroPhotos = await selectPixabayImages(destination.heroSearch, 1);
			if (!heroPhotos.length) throw new Error(`No suitable Pixabay hero image found for ${destination.name}`);
			patch.heroImage = await uploadPixabayImage(
				heroPhotos[0],
				`${destination.slug}-hero`,
				destination.name,
				'country hero'
			);
		} catch (error) {
			console.error(`   Hero image failed: ${error.message}`);
		}
	} else {
		console.log('   Existing hero image preserved.');
	}

	// ==================================================
	// CITIES AND CITY GALLERIES
	// ==================================================

	const existingCities = existing?.cities || [];

	const mergedCities = [...existingCities];

	for (const cityData of destination.cities) {
		const index = mergedCities.findIndex(
			(city) =>
				city.name?.trim().toLowerCase() ===
				cityData.name.toLowerCase()
		);

		const city = index >= 0 ? { ...mergedCities[index] } : {
			_type: 'city',
			_key: makeKey(),
			name: cityData.name
		};

		if (!hasValue(city.blurb)) {
			city.blurb = cityData.blurb;
		}

		// Preserve existing cover and fill the gallery to four images.
		const gallery = Array.isArray(city.gallery) ? [...city.gallery] : [];
		const needsCover = !hasValue(city.image?.asset?._ref);
		const missingGallery = Math.max(0, GALLERY_TARGET - gallery.length);
		const imagesNeeded = (needsCover ? 1 : 0) + missingGallery;

		if (imagesNeeded > 0) {
			const searchTerms = cityData.search;
			console.log(`   Searching Pixabay for ${cityData.name} (${imagesNeeded} image(s))...`);

			try {
				const photos = await selectPixabayImages(searchTerms, imagesNeeded);
				if (photos.length < imagesNeeded) {
					console.log(`   Pixabay returned ${photos.length}/${imagesNeeded} suitable images for ${cityData.name}.`);
				}

				let photoIndex = 0;
				if (needsCover && photos[photoIndex]) {
					try {
						city.image = await uploadPixabayImage(
							photos[photoIndex++],
							`${destination.slug}-${cityData.name}-cover`,
							destination.name,
							`${cityData.name} cover`
						);
					} catch (error) {
						console.error(`   City cover failed (${cityData.name}): ${error.message}`);
					}
				} else if (!needsCover) {
					console.log(`   Existing city cover preserved: ${cityData.name}`);
				}

				while (photoIndex < photos.length && gallery.length < GALLERY_TARGET) {
					const galleryNumber = gallery.length + 1;
					try {
						const image = await uploadPixabayImage(
							photos[photoIndex++],
							`${destination.slug}-${cityData.name}-gallery-${galleryNumber}`,
							destination.name,
							`${cityData.name} gallery ${galleryNumber}`
						);
						gallery.push({ ...image, _key: makeKey() });
					} catch (error) {
						console.error(`   Gallery image failed (${cityData.name}): ${error.message}`);
					}
				}
			} catch (error) {
				console.error(`   City image search failed (${cityData.name}): ${error.message}`);
			}
		}

		if (gallery.length) city.gallery = gallery;

		if (index >= 0) {
			mergedCities[index] = city;
		} else {
			mergedCities.push(city);
		}
	}

	if (mergedCities.length) {
		patch.cities = mergedCities;
	}

	// ==================================================
	// SAVE WITHOUT REPLACING EXISTING CONTENT
	// ==================================================

	// Intentionally do not touch:
	// - experiences
	// - priceFrom
	// - seo (custom schema not supplied)

	if (existing) {
		if (Object.keys(patch).length) {
			await client.patch(existing._id).set(patch).commit();
			console.log(`UPDATED: ${destination.name}`);
		} else {
			console.log(`ALREADY COMPLETE: ${destination.name}`);
		}
	} else {
		await client.create({
			_id: documentId,
			_type: 'destination',
			...patch,
			name: destination.name,
			slug: {
				_type: 'slug',
				current: destination.slug
			},
			region: destination.region
		});

		console.log(`CREATED: ${destination.name}`);
	}

	console.log(`Finished: ${destination.name}`);
}

// ======================================================
// MAIN RUNNER
// ======================================================

async function main() {
	console.log('\n======================================');
	console.log(' GIDI TOUR DESTINATION IMPORTER (PIXABAY)');
	console.log('======================================');

	console.log(`Project: ${PROJECT_ID}`);
	console.log(`Dataset: ${DATASET}`);
	console.log(`Destinations: ${destinations.length}`);
	console.log('Image provider: Pixabay');
	console.log(`Target city gallery size: ${GALLERY_TARGET}`);

	// Restore the 24-hour search cache and attribution log.
	searchCache = await readJsonFile(SEARCH_CACHE_FILE, {});
	creditLog = await readJsonFile(CREDIT_FILE, []);

	// Check Sanity connection.
	await client.fetch('*[_type == "destination"][0]._id');

	console.log('\nSanity connection successful.');

	let successful = 0;
	let failed = 0;

	const onlySlug = process.argv.find(arg => arg.startsWith('--only='))?.split('=')[1]?.toLowerCase();
	const limitArg = Number(process.argv.find(arg => arg.startsWith('--limit='))?.split('=')[1] || 0);
	let queue = onlySlug ? destinations.filter(item => item.slug === onlySlug) : [...destinations];
	if (onlySlug && queue.length === 0) throw new Error(`Unknown destination slug: ${onlySlug}`);
	if (limitArg > 0) queue = queue.slice(0, limitArg);
	console.log(`Destinations selected for this run: ${queue.length}`);

	for (const destination of queue) {
		try {
			await processDestination(destination);
			successful++;
		} catch (error) {
			failed++;

			console.error(
				`\nFAILED: ${destination.name}`,
				error.message
			);
		}

		// Avoid sending too many requests too quickly.
		await sleep(1500);
	}

	console.log('\n======================================');
	console.log(' IMPORT SUMMARY');
	console.log('======================================');
	console.log(`Successful: ${successful}`);
	console.log(`Failed: ${failed}`);
	console.log(`Total selected: ${queue.length}`);
	console.log('======================================\n');

	if (failed > 0) {
		console.log('Some destinations failed. Check the errors above and rerun the script.');
	} else {
		console.log('All destination records processed successfully.');
	}
}

main().catch((error) => {
	console.error('\nFATAL ERROR:', error);
	process.exit(1);
});