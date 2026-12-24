/** A usage limit, with the time it ends when the agent reported one. */
export type Limit = { resetsAt?: string }
export const codexLimit: (payload: unknown, now?: number) => Limit | null
export const failureLimit: (failure: unknown, now?: number) => Limit | null
export const antigravityLimit: (payload: unknown) => Limit | null
