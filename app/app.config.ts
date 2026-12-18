const subtle = { defaultVariants: { variant: 'subtle' } } as const

export default defineAppConfig({
	ui: {
		colors: {
			primary: 'amber',
			neutral: 'stone',
			crimson: 'red',
			cobalt: 'blue',
		},
		button: {
			slots: {
				// Touch response for every button: sinks and shrinks while pressed.
				base: 'font-mono uppercase tracking-[0.16em] transition-[transform,background-color,color,opacity] duration-100 active:translate-y-0.5 active:scale-[0.97] focus-visible:outline-primary',
			},
		},
		card: { slots: { root: 'dossier ring ring-default rounded-(--ui-radius)', header: 'border-b border-dashed border-default' } },
		pageCard: { slots: { root: 'dossier rounded-(--ui-radius)', title: 'font-brand text-lg' } },
		modal: { slots: { content: 'dossier ring ring-default', header: 'border-b border-dashed border-default', title: 'font-brand uppercase tracking-widest' } },
		drawer: { slots: { content: 'paper' } },
		toast: { slots: { root: 'paper rounded-(--ui-radius) border-l-4 border-primary', title: 'font-brand uppercase tracking-wider' } },
		badge: { slots: { base: 'font-mono uppercase tracking-wider rounded-(--ui-radius)' } },
		pinInput: { ...subtle, slots: { base: 'font-mono uppercase text-xl' } },
		progress: { slots: { base: 'rounded-none', indicator: 'rounded-none' } },
		input: subtle,
		select: subtle,
		textarea: subtle,
		selectMenu: subtle,
		inputMenu: subtle,
		inputNumber: subtle,
		inputTags: subtle,
		inputDate: subtle,
		inputTime: subtle,
	},
})
