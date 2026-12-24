export const SCOPES = ['family', 'personal', 'work'] as const
export type Scope = (typeof SCOPES)[number]
