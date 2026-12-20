import { z } from 'zod'

export const ratings = ['fun', 'difficulty', 'clues', 'guessing', 'pace', 'effects'] as const
export const similarGames = ['wavelength', 'codenames', 'crosswords', 'wordle', 'party', 'none'] as const
export const problems = ['connection', 'left', 'confusing', 'slow', 'other'] as const

const rating = z.int().min(1).max(5).optional()
export const feedbackBody = z.strictObject({
	...Object.fromEntries(ratings.map(name => [name, rating])) as Record<typeof ratings[number], typeof rating>,
	problems: z.array(z.enum(problems)).max(problems.length).optional(),
	comment: z.string().trim().max(1000).optional(),
	similar: z.array(z.enum(similarGames)).max(similarGames.length).optional(),
})
export type FeedbackBody = z.infer<typeof feedbackBody>
export type FeedbackStatus = { given: boolean, askSimilar: boolean }
