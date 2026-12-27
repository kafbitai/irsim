'use client'

import type { ReactNode, RefObject } from 'react'
import type { DeviceBody as DeviceBodyGeometry } from '../lib/device-frame'

const EDGE_MIX = 'color-mix(in srgb, var(--device-edge) 70%, var(--device))'
const DECK_MIX = 'color-mix(in srgb, var(--device-edge) 72%, var(--device))'
const EYE_MIX = 'color-mix(in srgb, var(--device-edge) 45%, var(--device))'

const DARK_INK = '#14161a'
const LIGHT_INK = '#ffffff'
const DARK_LUM = 0.0077
const DEFAULT_COLORS = { bg: 'var(--device)', ink: LIGHT_INK }

const screenColorCache = new Map<string, { bg: string; ink: string }>()
const lastScreenColorCache = new Map<string, { bg: string; ink: string }>()

const toLinear = (channel: number) => {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function inkForBackground(r: number, g: number, b: number): string {
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
  const onWhite = 1.05 / (lum + 0.05)
  const onDark = (lum + 0.05) / (DARK_LUM + 0.05)
  return onWhite >= onDark ? LIGHT_INK : DARK_INK
}

export function sampleScreenColor(
  image: HTMLImageElement,
  name: string,
  hash: string,
  edge: 'top' | 'left',
): { bg: string; ink: string } | null {
  const key = `${name}\0${hash}\0${edge}`
  const cached = screenColorCache.get(key)
  if (cached) return cached
  const iw = image.naturalWidth
  const ih = image.naturalHeight
  if (!iw || !ih) return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const sx = edge === 'left' ? 0 : Math.floor(iw / 2)
    const sy = edge === 'left' ? Math.floor(ih / 2) : 0
    ctx.drawImage(image, sx, sy, 1, 1, 0, 0, 1, 1)
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
    if ((a ?? 0) === 0) return null
    const color = {
      bg: `rgb(${r}, ${g}, ${b})`,
      ink: inkForBackground(r ?? 255, g ?? 255, b ?? 255),
    }
    screenColorCache.set(key, color)
    lastScreenColorCache.set(`${name}\0${edge}`, color)
    return color
  } catch {
    return null
  }
}

/** Returns the cached color for `(name, hash, edge)`, else the last known color for `(name, edge)`, else the device fallback. */
export function resolveScreenColor(
  name: string,
  hash: string,
  edge: 'top' | 'left',
): { bg: string; ink: string } {
  return (
    screenColorCache.get(`${name}\0${hash}\0${edge}`) ??
    lastScreenColorCache.get(`${name}\0${edge}`) ??
    DEFAULT_COLORS
  )
}

export function rememberScreenColor(
  name: string,
  hash: string,
  edge: 'top' | 'left',
  color: { bg: string; ink: string },
) {
  screenColorCache.set(`${name}\0${hash}\0${edge}`, color)
  lastScreenColorCache.set(`${name}\0${edge}`, color)
}

export function applyScreenColor(
  element: HTMLElement | null,
  name: string,
  hash: string,
  edge: 'top' | 'left',
  image?: HTMLImageElement,
) {
  if (!element) return
  if (image) sampleScreenColor(image, name, hash, edge)
  const { bg, ink } = resolveScreenColor(name, hash, edge)
  element.style.setProperty('--screen-bg', bg)
  element.style.setProperty('--screen-ink', ink)
}

/**
 * Draws the device body outside the board box (width x height at 0,0) from `deviceBodyOf`.
 * Always keeps the same wrapper hierarchy around `children` even when `body` is null, so
 * switching between a device and No device never remounts or reloads the board iframe.
 * Below 25% zoom (`data-device-simple` on the canvas world) the detailed shell and shadows
 * swap to a plain outline without changing React state.
 */
export function DeviceBody({
  bodyRef,
  body,
  width,
  height,
  playing,
  aura,
  children,
}: {
  bodyRef?: RefObject<HTMLDivElement | null>
  body: DeviceBodyGeometry | null
  width: number
  height: number
  playing: boolean
  aura: ReactNode
  children: ReactNode
}) {
  const simpleRadius = body ? (body.spec.deck ? '10px 10px 0 0' : `${body.spec.r}px`) : undefined
  return (
    <div
      ref={bodyRef}
      dir="ltr"
      data-device-body={body?.spec.id}
      data-device-turn={body?.turned ? 'landscape' : undefined}
      className={body ? 'pointer-events-none absolute left-0 top-0' : 'contents'}
      style={body ? { width: 0, height: 0 } : undefined}
    >
      <div className={body ? 'relative' : 'contents'} style={body ? { width, height } : undefined}>
        {/* Full detail shell (hidden below 25% zoom) */}
        {body ? (
          <div aria-hidden="true" className="device-simple:hidden">
            {body.keys.map((key, index) => (
              <div
                key={index}
                className="absolute rounded-[3px]"
                style={{
                  left: key.x,
                  top: key.y,
                  width: key.width,
                  height: key.height,
                  background: EDGE_MIX,
                }}
              />
            ))}
            {body.deck ? (
              <div
                className="absolute"
                style={{
                  left: body.deck.x,
                  top: body.deck.y,
                  width: body.deck.width,
                  height: body.deck.height,
                  borderRadius: '4px 4px 28px 28px',
                  background: `linear-gradient(var(--device-edge), ${DECK_MIX})`,
                  boxShadow: '0 34px 50px -18px var(--device-glow)',
                }}
              >
                <div
                  className="mx-auto h-[40%] w-[220px] rounded-b-[12px]"
                  style={{ background: DECK_MIX }}
                />
              </div>
            ) : null}
            <div
              className={`absolute box-border border-device-edge bg-device ${
                playing ? 'outline-2 outline-play-solid outline-solid' : ''
              }`}
              style={{
                left: body.shell.x,
                top: body.shell.y,
                width: body.shell.width,
                height: body.shell.height,
                borderWidth: body.ring,
                borderStyle: 'solid',
                borderRadius: body.shellRadius,
                boxShadow:
                  'inset 0 0 0 1px rgba(255,255,255,0.12), 0 40px 60px -28px var(--device-glow), 0 8px 18px -8px var(--device-glow)',
              }}
            />
            {body.eye ? (
              <div
                className="absolute size-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{
                  left: body.eye.x,
                  top: body.eye.y,
                  background: EYE_MIX,
                }}
              />
            ) : null}
          </div>
        ) : null}

        {/* Simple outline (shown only below 25% zoom) */}
        {body ? (
          <div aria-hidden="true" className="hidden device-simple:block">
            {body.deck ? (
              <div
                className="absolute bg-device"
                style={{
                  left: body.deck.x,
                  top: height,
                  width: body.deck.width,
                  height: 16,
                  borderRadius: '4px 4px 16px 16px',
                }}
              />
            ) : null}
            <div
              className={`absolute box-border border-device-edge bg-device ${
                playing ? 'outline-2 outline-play-solid outline-solid' : ''
              }`}
              style={{
                left: 'calc(-3px * var(--inv, 1))',
                top: 'calc(-3px * var(--inv, 1))',
                width: 'calc(100% + 6px * var(--inv, 1))',
                height: 'calc(100% + 6px * var(--inv, 1))',
                borderWidth: 'calc(1px * var(--inv, 1))',
                borderStyle: 'solid',
                borderRadius: simpleRadius,
              }}
            />
          </div>
        ) : null}

        {/* Glass area: status bar above the board, never covering it */}
        <div
          className={
            body
              ? 'pointer-events-auto absolute overflow-hidden bg-[var(--screen-bg,var(--device))] device-simple:inset-0! device-simple:overflow-visible! device-simple:rounded-none!'
              : 'contents'
          }
          style={
            body
              ? {
                  left: body.glass.x,
                  top: body.glass.y,
                  width: body.glass.width,
                  height: body.glass.height,
                  borderRadius: body.glassRadius,
                }
              : undefined
          }
        >
          <div
            className={body ? 'absolute device-simple:inset-0!' : 'contents'}
            style={
              body
                ? {
                    left: body.left,
                    top: body.top,
                    width,
                    height,
                  }
                : undefined
            }
          >
            {children}
          </div>
          {body?.strip ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-[4] flex box-border items-center justify-between bg-[var(--screen-bg,var(--device))] text-[15px] font-semibold text-[var(--screen-ink,#ffffff)] tabular-nums device-simple:hidden"
              style={{
                height: body.strip.height,
                paddingLeft: body.strip.pad,
                paddingRight: body.strip.pad,
              }}
            >
              <span>10:24</span>
              <span className="inline-flex items-center gap-1.5">
                <svg width="17" height="13" viewBox="0 0 17 13" fill="currentColor" aria-hidden="true">
                  <rect x="0" y="8" width="3" height="5" rx="1" />
                  <rect x="4.6" y="5.5" width="3" height="7.5" rx="1" />
                  <rect x="9.2" y="3" width="3" height="10" rx="1" />
                  <rect x="13.8" y="0" width="3" height="13" rx="1" opacity="0.35" />
                </svg>
                <svg width="25" height="13" viewBox="0 0 25 13" fill="none" aria-hidden="true">
                  <rect x="0.5" y="0.5" width="21" height="12" rx="3.5" stroke="currentColor" opacity="0.5" />
                  <rect x="2" y="2" width="14" height="9" rx="2" fill="currentColor" />
                  <path d="M23 4.5v4a2 2 0 0 0 0-4z" fill="currentColor" opacity="0.5" />
                </svg>
              </span>
            </div>
          ) : null}
          {body?.cam ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute z-[5] -translate-x-1/2 -translate-y-1/2 rounded-[40px] bg-device device-simple:hidden"
              style={{
                left: body.cam.x,
                top: body.cam.y,
                width: body.cam.width,
                height: body.cam.height,
              }}
            />
          ) : null}
          {body?.hinge ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-1/2 z-[3] -ml-[7px] w-[14px] device-simple:hidden"
              style={{
                background: 'linear-gradient(90deg, transparent, rgba(20,22,26,0.09), transparent)',
              }}
            />
          ) : null}
        </div>
        {aura}
      </div>
    </div>
  )
}
