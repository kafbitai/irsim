import { describe, expect, test } from 'bun:test'
import {
  closeNarrowDrawers,
  drawersAfterReveal,
  hasOpenNarrowDrawer,
  isMinimapVisible,
  isNarrowLayout,
  layoutModeForWidth,
  openNarrowRightDrawer,
  PHONE_MAX_WIDTH,
  TABLET_MAX_WIDTH,
  toggleNarrowRightDrawer,
  toggleNarrowSidebar,
  toolPlacementFor,
} from '../src/canvas/use-layout-mode'

describe('layoutModeForWidth', () => {
  test('classifies phone (<640px), tablet (640-1023px), and desktop (>=1024px)', () => {
    expect(layoutModeForWidth(320)).toBe('phone')
    expect(layoutModeForWidth(PHONE_MAX_WIDTH)).toBe('phone')
    expect(layoutModeForWidth(PHONE_MAX_WIDTH + 1)).toBe('tablet')
    expect(layoutModeForWidth(768)).toBe('tablet')
    expect(layoutModeForWidth(TABLET_MAX_WIDTH)).toBe('tablet')
    expect(layoutModeForWidth(TABLET_MAX_WIDTH + 1)).toBe('desktop')
    expect(layoutModeForWidth(1440)).toBe('desktop')
  })

  test('isNarrowLayout is true for phone and tablet only', () => {
    expect(isNarrowLayout('phone')).toBe(true)
    expect(isNarrowLayout('tablet')).toBe(true)
    expect(isNarrowLayout('desktop')).toBe(false)
  })

  test('isMinimapVisible hides minimap when resizing from 640 to 639 and restores at 640', () => {
    expect(isMinimapVisible(layoutModeForWidth(640), true)).toBe(true)
    expect(isMinimapVisible(layoutModeForWidth(639), true)).toBe(false)
    expect(isMinimapVisible(layoutModeForWidth(640), true)).toBe(true)
  })

  test('toolPlacementFor puts tools in the top bar on desktop and tablet, and bottom bar on phone', () => {
    expect(toolPlacementFor('desktop')).toBe('top-bar')
    expect(toolPlacementFor('tablet')).toBe('top-bar')
    expect(toolPlacementFor('phone')).toBe('bottom-bar')
  })
})

describe('narrow drawer transitions', () => {
  test('a shown comment closes the drawer that covers the canvas of a phone, and leaves the others', () => {
    expect(drawersAfterReveal(layoutModeForWidth(390), 'comments')).toEqual({
      sidebarShown: false,
      rightOpen: false,
      rightTab: 'comments',
    })
    expect(drawersAfterReveal(layoutModeForWidth(820), 'comments')).toBeNull()
    expect(drawersAfterReveal(layoutModeForWidth(1440), 'comments')).toBeNull()
  })

  test('switches between sidebar and unified right drawer mutually exclusively and switches tabs', () => {
    const closed = { sidebarShown: false, rightOpen: false, rightTab: 'inspector' as const }

    // Open sidebar
    const withSidebar = toggleNarrowSidebar(closed)
    expect(withSidebar).toEqual({ sidebarShown: true, rightOpen: false, rightTab: 'inspector' })

    // Open right drawer while sidebar is open -> closes sidebar
    const withRight = toggleNarrowRightDrawer(withSidebar)
    expect(withRight).toEqual({ sidebarShown: false, rightOpen: true, rightTab: 'inspector' })

    // Opening Comments switches to Comments tab in the same right drawer
    const withComments = openNarrowRightDrawer(withRight, 'comments')
    expect(withComments).toEqual({ sidebarShown: false, rightOpen: true, rightTab: 'comments' })

    // Opening Inspector switches back to Inspector tab in the same right drawer
    const backToInspector = openNarrowRightDrawer(withComments, 'inspector')
    expect(backToInspector).toEqual({ sidebarShown: false, rightOpen: true, rightTab: 'inspector' })

    // Toggle right drawer while on Comments tab -> closes drawer cleanly, preserving tab
    const closedFromComments = toggleNarrowRightDrawer(withComments)
    expect(closedFromComments).toEqual({ sidebarShown: false, rightOpen: false, rightTab: 'comments' })

    // Opening Comments from sidebar closes sidebar and opens right drawer on Comments tab
    const commentsFromSidebar = openNarrowRightDrawer(withSidebar, 'comments')
    expect(commentsFromSidebar).toEqual({ sidebarShown: false, rightOpen: true, rightTab: 'comments' })

    // Open sidebar while right drawer is open -> closes right drawer
    const backToSidebar = toggleNarrowSidebar(commentsFromSidebar)
    expect(backToSidebar).toEqual({ sidebarShown: true, rightOpen: false, rightTab: 'comments' })

    // Close sidebar back to canvas
    const backToCanvas = toggleNarrowSidebar(backToSidebar)
    expect(backToCanvas).toEqual({ sidebarShown: false, rightOpen: false, rightTab: 'comments' })
  })

  test('detects open narrow drawers and closes all drawers on Escape', () => {
    const closed = { sidebarShown: false, rightOpen: false, rightTab: 'inspector' as const }
    expect(hasOpenNarrowDrawer(closed)).toBe(false)
    expect(hasOpenNarrowDrawer({ sidebarShown: true, rightOpen: false, rightTab: 'inspector' })).toBe(true)
    expect(hasOpenNarrowDrawer({ sidebarShown: false, rightOpen: true, rightTab: 'inspector' })).toBe(true)
    expect(hasOpenNarrowDrawer({ sidebarShown: false, rightOpen: true, rightTab: 'comments' })).toBe(true)
    expect(closeNarrowDrawers()).toEqual(closed)
    expect(closeNarrowDrawers('comments')).toEqual({
      sidebarShown: false,
      rightOpen: false,
      rightTab: 'comments',
    })
  })
})
