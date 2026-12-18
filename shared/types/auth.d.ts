declare module '#auth-utils' {
	interface SecureSessionData {
		userId: string
		sessionId?: string
		enrollUntil?: number
	}
}

export {}
