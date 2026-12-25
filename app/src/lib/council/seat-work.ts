import type { Verdict } from './verdict'

/** One run of a seat: what the judge gets, and where its answer goes. */
export type SeatWork = {
  brief: string
  images: string[]
  schema: unknown
  logDir: string
  /** Throws with a reason when the answer is not usable, and else gives the function that stores it and tells the verdict to show. */
  parse: (value: unknown) => () => Verdict
}
