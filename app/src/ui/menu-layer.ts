'use client'

import { createContext, useContext } from 'react'

const InDialog = createContext(false)

/** Wraps the content of a dialog: a menu renders in the body, so it has to be told to open above the dialog. */
export const DialogLayer = InDialog.Provider

/** The layer class of a menu, a select or a popover, see `app/canvas-layers.css`. */
export const useMenuLayer = (): string => (useContext(InDialog) ? 'z-dialog-menu' : 'z-menu')
