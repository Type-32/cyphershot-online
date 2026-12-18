/** A `?redirect=` target if it is a same-site path, else `/play`. Rejects protocol-relative `//` and `/\`. */
export function safeRedirect(value: unknown): string {
	return typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : '/play'
}
