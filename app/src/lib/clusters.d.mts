export type ClusterBoard = { name: string; board?: unknown; cluster?: unknown }
export type Cluster<B extends ClusterBoard = ClusterBoard> = { name: string; boards: B[] }

export const OTHER_CLUSTER: string
export const MAX_CLUSTER_NAME: number
export function wordsOf(name: string): string[]
export function clusterProblem(board: ClusterBoard): { key: string; rule: string; message: string; fix: string } | null
export function clustersOf<B extends ClusterBoard>(boards: B[]): Cluster<B>[]
