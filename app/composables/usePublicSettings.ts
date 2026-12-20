import { defaultSettings, publicSettings, type PublicSettings } from '#shared/settings'

let requested = false

/** Settings that apply at once (refresh intervals, default volume), fetched once per page load; shipped values until then. */
export function usePublicSettings() {
	const state = useState<PublicSettings>('settings.public', () => publicSettings(defaultSettings))
	if (import.meta.client && !requested) {
		requested = true
		$fetch<PublicSettings>('/api/v1/settings').then(value => state.value = value, () => requested = false)
	}
	return state
}
