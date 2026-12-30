import type { SectionLayout } from '../lib/canvas-layout'
import type { Device, DeviceTurn } from '../lib/device-frame'

export type CanvasBoard = {
  name: string
  title: string
  x: number
  y: number
  width: number
  height: number
  section?: string | undefined
  variantOf?: string
  variantLabel?: string
  baseHash?: string
  /** A person moved the board; only an arrange moves it. */
  placed?: 'hand' | undefined
}

export type CanvasSection = {
  id: string
  title: string
  variantOf?: string
  parent?: string
  color?: 'gray' | 'blue' | 'green' | 'amber' | 'purple' | 'red'
  /** A stored area; a section without one fits its boards. */
  x?: number
  y?: number
  width?: number
  height?: number
  layout?: SectionLayout
}

/**
 * `interactive`: the board works when played, so it gets a Play button. `fill`: the board is a web
 * page, so full screen play gives it the whole window.
 */
export type ManifestBoard = CanvasBoard & {
  /** The board a state frame renders, when that is another one. */
  board?: string | undefined
  /** Prop overrides passed to the board component when rendering this frame. */
  props?: Record<string, unknown> | undefined
  /** The group an arrange puts the board in, in place of the one its name gives. */
  cluster?: string
  /** The file in the design folder, `Name.html` or the legacy `Name.dc.html`. */
  file?: string | undefined
  hash: string
  closure: string[]
  usedBy?: string[]
  interactive: boolean
  fill: boolean
  device?: Device
  deviceFlag?: Device
  turn?: DeviceTurn
  scroll?: number
  fileSize?: { width: number; height: number }
  /** True for a variant whose render hash still equals `baseHash`. */
  unchanged?: boolean | undefined
}

export type PageManifest = {
  id: string
  title: string
  /** Opaque short hash of the project's resolved design directory. */
  projectKey?: string | undefined
  icon?: string
  sections: CanvasSection[]
  boards: ManifestBoard[]
}

export type PageSummary = {
  id: string
  title: string
  icon?: string
  boardCount: number
  boards: string[]
  boardTitles?: string[]
}
