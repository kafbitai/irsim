import { type FrameQuery, framePathOf, type OperationName, type PathArgs, pathOf, queryOf } from '../protocol'

/**
 * Where the canvas finds its project: `api` is the address the operations of the protocol are below,
 * and `boards` the one the board frames are below. No other file of the canvas names an address.
 */
export type ProjectAddresses = { api: string; boards: string }

/** The irsim server on this computer, which serves the canvas too. */
const LOCAL: ProjectAddresses = { api: '/api', boards: '/b' }

let addresses = LOCAL

/** Points the canvas at another server of the protocol. Call it in the browser, before the canvas renders. */
export const connectProject = (next: Partial<ProjectAddresses>): void => {
  addresses = { ...LOCAL, ...next }
}

/** The address of an operation of the project. */
export const projectUrl = <N extends OperationName>(name: N, ...args: PathArgs<N>): string => addresses.api + pathOf(name, ...args)

/** The address of the frame that shows a board. */
export const frameUrl = (board: string, query?: FrameQuery): string => addresses.boards + framePathOf(board, query)

/**
 * The address of something only the irsim on this computer has: its version and update, the doctor,
 * the design system page and the council. It is not in the protocol, and stays here for every project.
 */
export const localUrl = (path: `/${string}`, query: Readonly<Record<string, string | undefined>> = {}): string =>
  LOCAL.api + path + queryOf(query)
