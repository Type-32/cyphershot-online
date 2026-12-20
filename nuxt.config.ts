// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
	modules: [
		'@nuxt/ui',
		'@type32/nuxt-ui-extras',
		'@nuxt/image',
		'@nuxtjs/i18n',
		'nuxt-auth-utils',
		'nuxt-authorization',
		'@type32/nuxt-cs-utils',
		'@nuxthub/core',
		'@vueuse/nuxt',
		'nuxt-security',
		'motion-v/nuxt',
		'@pinia/nuxt',
		'@pinia/colada-nuxt'
	],

	devtools: {
		enabled: true
	},

	vite: {
		optimizeDeps: {
			include: [
				'zod',
				'@internationalized/date',
			]
		},
	},

	nitro: {
		features: { websocket: true },
	},
	hub: {
		db: {
			dialect: 'postgresql',
			applyMigrationsDuringBuild: false,
			applyMigrationsDuringDev: false,
		},
		blob: true,
	},

	css: ['~/assets/css/main.css'],

	imports: { dirs: ['composables/**'] },

	ui: {
		theme: {
			colors: ['primary', 'secondary', 'success', 'info', 'warning', 'error', 'crimson', 'cobalt'],
		},
	},

	colorMode: { preference: 'dark', fallback: 'dark' },

	i18n: {
		defaultLocale: 'en',
		strategy: 'no_prefix',
		locales: [{ code: 'en', language: 'en-US', files: ['en/common.json', 'en/identity.json', 'en/rooms.json', 'en/game.json', 'en/board.json', 'en/admin.json'] }],
	},

	routeRules: {
		'/': { prerender: true },
		// Personalised views never enter a server payload or shared cache.
		'/play': { ssr: false },
		'/room/**': { ssr: false },
		'/account': { ssr: false },
		'/dev/**': { ssr: false },
	},

	auth: { serverUtilsOnly: true },

	security: {
		headers: {
			contentSecurityPolicy: {
				'img-src': ["'self'", 'data:', 'https:', 'blob:'],
				'upgrade-insecure-requests': process.env.NODE_ENV === 'production',
			},
			crossOriginEmbedderPolicy: false, // TODO: Find a better solution than disabling this security measure.
		},
		rateLimiter: {
			interval: 60000,
			tokensPerInterval: 300,
		}
	},

	image: {
		domains: [],
		provider: 'none', // or configure ipx with a custom fetchAdapter
	},

	runtimeConfig: {
		credentialSecret: '',
		oauthLogto: { clientId: '', clientSecret: '', discoveryUrl: '' },
		session: {
			maxAge: 30 * 24 * 60 * 60,
			cookie: { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' },
		},
		public: {
			siteName: '',
			siteUrl: '',
		},
	},

	compatibilityDate: '2026-06-05',
})
