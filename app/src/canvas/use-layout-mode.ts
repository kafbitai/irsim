'use client'

import { useEffect, useState } from 'react'

export type LayoutMode = 'phone' | 'tablet' | 'desktop'

export const PHONE_MAX_WIDTH = 639
export const TABLET_MAX_WIDTH = 1023

export function layoutModeForWidth(width: number): LayoutMode {
  if (width <= PHONE_MAX_WIDTH) return 'phone'
  if (width <= TABLET_MAX_WIDTH) return 'tablet'
  return 'desktop'
}

export const isNarrowLayout = (mode: LayoutMode): boolean => mode !== 'desktop'

export type RightDrawerTab = 'inspector' | 'comments'

export type NarrowDrawerState = {
  sidebarShown: boolean
  rightOpen: boolean
  rightTab: RightDrawerTab
}

export function toggleNarrowSidebar(state: NarrowDrawerState): NarrowDrawerState {
  const next = !state.sidebarShown
  return {
    sidebarShown: next,
    rightOpen: next ? false : state.rightOpen,
    rightTab: state.rightTab,
  }
}

export function toggleNarrowRightDrawer(state: NarrowDrawerState): NarrowDrawerState {
  const next = !state.rightOpen
  return {
    sidebarShown: next ? false : state.sidebarShown,
    rightOpen: next,
    rightTab: state.rightTab,
  }
}

export function openNarrowRightDrawer(
  state: NarrowDrawerState,
  tab: RightDrawerTab,
): NarrowDrawerState {
  void state
  return {
    sidebarShown: false,
    rightOpen: true,
    rightTab: tab,
  }
}

export const isMinimapVisible = (mode: LayoutMode, minimap: boolean): boolean =>
  mode !== 'phone' && minimap

export type ToolPlacement = 'top-bar' | 'bottom-bar'

/** Single place that chooses whether the canvas tools live in the top bar or the bottom bar. */
export const toolPlacementFor = (mode: LayoutMode): ToolPlacement =>
  mode === 'phone' ? 'bottom-bar' : 'top-bar'

export function hasOpenNarrowDrawer(state: NarrowDrawerState): boolean {
  return state.sidebarShown || state.rightOpen
}

export function closeNarrowDrawers(tab: RightDrawerTab = 'inspector'): NarrowDrawerState {
  return {
    sidebarShown: false,
    rightOpen: false,
    rightTab: tab,
  }
}

/** The drawers to set once a comment shows its element, or null to leave them. A phone has no room beside them; on a tablet the camera keeps clear of them. */
export const drawersAfterReveal = (mode: LayoutMode, tab: RightDrawerTab): NarrowDrawerState | null =>
  mode === 'phone' ? closeNarrowDrawers(tab) : null

function readLayoutMode(): LayoutMode {
  if (typeof window === 'undefined') return 'desktop'
  return layoutModeForWidth(window.innerWidth)
}

export function useLayoutMode(): LayoutMode {
  const [mode, setMode] = useState<LayoutMode>(readLayoutMode)

  useEffect(() => {
    const sync = () => setMode(readLayoutMode())
    sync()
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [])

  return mode
}
