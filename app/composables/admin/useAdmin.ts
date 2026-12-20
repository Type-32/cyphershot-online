import { ranges, type Range } from '#shared/admin'

/** The dashboard's time range, kept in the URL so a view can be shared and reloaded. */
export function useRange() {
	const route = useRoute()
	const router = useRouter()
	return computed<Range>({
		get: () => ranges.find(r => r === route.query.range) ?? '30',
		set: range => void router.replace({ query: { ...route.query, range } }),
	})
}

/** Number and time formatting for the dashboard, in the reader's locale. */
export function useFormat() {
	const { locale } = useI18n()
	const percent = new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 0 })
	const decimal = new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 })
	const date = new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' })
	const dateTime = new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' })
	return {
		percent: (n: number | null | undefined) => n == null ? '—' : percent.format(n),
		decimal: (n: number | null | undefined) => n == null ? '—' : decimal.format(n),
		/** A UTC day such as `2026-12-19`. */
		day: (d: string) => date.format(new Date(`${d}T00:00:00Z`)),
		dateTime: (d: string | null) => d ? dateTime.format(new Date(d)) : '—',
		/** Milliseconds as `m:ss`. */
		clock: (ms: number | null | undefined) => {
			if (ms == null) return '—'
			const s = Math.round(ms / 1000)
			return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
		},
	}
}
