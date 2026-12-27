'use client'

import { Dialog as DialogPrimitive } from 'radix-ui'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import {
  type Device,
  DEVICE_LIST,
  deviceSpec,
  type DeviceTurn,
} from '../lib/device-frame'
import { Popover, PopoverContent, PopoverTrigger } from '../ui'
import { ChevronDown } from '../ui/icons'
import { useLayoutMode } from './use-layout-mode'

const GRID_COLUMNS = 3

/** Simplified outline preview of a device, used in the Inspector row and the picker grid. */
export function DevicePreview({
  device,
  turn,
  scale,
}: {
  device: Device
  turn?: DeviceTurn | undefined
  scale: number
}) {
  const spec = deviceSpec(device)
  if (!spec) {
    const w = Math.round(720 * scale)
    const h = Math.round(560 * scale)
    return (
      <span
        aria-hidden="true"
        className="block rounded-[5px] border border-dashed border-muted-foreground"
        style={{ width: w, height: h }}
      />
    )
  }
  const turned = turn === 'landscape' && !spec.deck
  const w = Math.round((turned ? spec.height : spec.width) * scale)
  const h = Math.round((turned ? spec.width : spec.height) * scale)
  const r = Math.max(2, Math.round(spec.r * scale))
  const deckW = spec.deck ? Math.round(w * 1.15) : 0
  const camW = turned
    ? 2
    : spec.cam === 'pill'
      ? Math.max(6, Math.round(130 * scale))
      : spec.cam === 'hole'
        ? Math.max(2, Math.round(40 * scale))
        : 0
  const camH = turned
    ? spec.cam === 'pill'
      ? Math.max(6, Math.round(130 * scale))
      : Math.max(2, Math.round(40 * scale))
    : Math.max(2, Math.round(40 * scale))
  return (
    <span aria-hidden="true" className="relative inline-flex flex-col items-center">
      <span
        className="relative block box-border border-[1.75px] border-foreground bg-card"
        style={{
          width: w,
          height: h,
          borderRadius: spec.deck ? `${r}px ${r}px 0 0` : r,
        }}
      >
        {camW > 0 && camH > 0 ? (
          <span
            className="absolute rounded-full bg-foreground"
            style={{
              width: camW,
              height: camH,
              ...(turned
                ? {
                    left: Math.max(2, Math.round(60 * scale)),
                    top: '50%',
                    transform: 'translate(-50%, -50%)',
                  }
                : {
                    top: Math.max(2, Math.round(60 * scale)),
                    left: '50%',
                    transform: 'translate(-50%, -50%)',
                  }),
            }}
          />
        ) : null}
        {spec.hinge && !turned ? (
          <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-muted-foreground/60" />
        ) : null}
      </span>
      {spec.deck ? (
        <span className="block h-[3px] rounded-b-[2px] bg-foreground" style={{ width: deckW }}>
          <span className="mx-auto block h-[1.5px] w-3 rounded-b bg-muted-foreground/70" />
        </span>
      ) : null}
    </span>
  )
}

function OrientationToggle({
  orientation,
  onChange,
  large,
}: {
  orientation: 'portrait' | 'landscape'
  onChange: (value: 'portrait' | 'landscape') => void
  large: boolean
}) {
  const h = large ? 'h-10' : 'h-[26px]'
  const refs = useRef<Partial<Record<'portrait' | 'landscape', HTMLButtonElement | null>>>({})
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next = orientation === 'portrait' ? 'landscape' : 'portrait'
    onChange(next)
    refs.current[next]?.focus()
  }
  const item = (value: 'portrait' | 'landscape', label: string) => {
    const active = orientation === value
    return (
      <button
        ref={(node) => {
          refs.current[value] = node
        }}
        type="button"
        role="radio"
        aria-checked={active}
        tabIndex={active ? 0 : -1}
        onClick={() => onChange(value)}
        onKeyDown={onKeyDown}
        className={`m-0 inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[6px] border-0 px-2.5 text-xs focus-visible:outline-2 focus-visible:outline-ring ${h} ${
          active
            ? 'bg-secondary font-semibold text-foreground'
            : 'bg-transparent font-medium text-muted-foreground hover:text-foreground'
        }`}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          {value === 'portrait' ? (
            <rect x="7" y="3" width="10" height="18" rx="2" />
          ) : (
            <rect x="3" y="7" width="18" height="10" rx="2" />
          )}
        </svg>
        {label}
      </button>
    )
  }
  return (
    <div
      role="radiogroup"
      aria-label="Orientation"
      className="flex gap-0.5 rounded-[9px] border border-border p-0.5"
    >
      {item('portrait', 'Portrait')}
      {item('landscape', 'Landscape')}
    </div>
  )
}

function PickerPanel({
  selected,
  initialTurn,
  sheet,
  onPick,
  onClose,
}: {
  selected: Device
  initialTurn: DeviceTurn | undefined
  sheet: boolean
  onPick: (device: Device, turn: DeviceTurn | undefined) => void
  onClose: () => void
}) {
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(
    initialTurn === 'landscape' ? 'landscape' : 'portrait',
  )
  const selectedIndex = Math.max(
    0,
    DEVICE_LIST.findIndex((item) => item.id === selected),
  )
  const [focusedIndex, setFocusedIndex] = useState(selectedIndex)
  const tileRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    tileRefs.current[selectedIndex]?.focus()
  }, [selectedIndex])

  const side = orientation === 'landscape'

  const onGridKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    let next = -1
    if (event.key === 'ArrowRight') next = (index + 1) % DEVICE_LIST.length
    else if (event.key === 'ArrowLeft')
      next = (index - 1 + DEVICE_LIST.length) % DEVICE_LIST.length
    else if (event.key === 'ArrowDown')
      next = Math.min(DEVICE_LIST.length - 1, index + GRID_COLUMNS)
    else if (event.key === 'ArrowUp') next = Math.max(0, index - GRID_COLUMNS)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = DEVICE_LIST.length - 1
    else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (next !== -1) {
      event.preventDefault()
      setFocusedIndex(next)
      tileRefs.current[next]?.focus()
    }
  }

  return (
    <div
      dir="ltr"
      lang="en"
      className={
        sheet
          ? 'box-border w-full rounded-t-[14px] bg-popover px-2 pt-2 pb-4 text-popover-foreground shadow-[0_-14px_36px_rgba(20,22,26,0.18)]'
          : 'box-border w-full rounded-[14px] bg-popover text-popover-foreground'
      }
    >
      {sheet ? (
        <div aria-hidden="true" className="mx-auto mb-3 h-1 w-9 rounded-full bg-border-strong" />
      ) : null}
      <div className="flex items-center justify-between gap-2 px-2 pb-3">
        <h2 className="m-0 text-sm font-semibold">Device</h2>
        <OrientationToggle orientation={orientation} onChange={setOrientation} large={sheet} />
      </div>
      <div role="radiogroup" aria-label="Devices" className="grid grid-cols-3 gap-1">
        {DEVICE_LIST.map((item, index) => {
          const isSelected = item.id === selected
          const spec = 'width' in item ? item : null
          const flips = side && spec !== null && !spec.deck
          const note = spec
            ? flips
              ? `${spec.height} × ${spec.width}`
              : `${spec.width} × ${spec.height}`
            : 'Its own size'
          const turn: DeviceTurn | undefined = flips ? 'landscape' : undefined
          return (
            <button
              key={item.id}
              ref={(node) => {
                tileRefs.current[index] = node
              }}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-label={`${item.label}, ${note}`}
              tabIndex={index === focusedIndex ? 0 : -1}
              onFocus={() => setFocusedIndex(index)}
              onClick={() => {
                onPick(item.id, turn)
                onClose()
              }}
              onKeyDown={(event) => onGridKeyDown(index, event)}
              className={`m-0 flex cursor-pointer flex-col items-center rounded-[10px] border-0 px-1 pt-2.5 pb-[9px] text-center text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${
                isSelected
                  ? 'bg-secondary outline-2 -outline-offset-2 outline-ring'
                  : 'bg-transparent hover:bg-secondary/60'
              }`}
            >
              <span className="flex h-[76px] w-full items-center justify-center">
                <DevicePreview
                  device={item.id}
                  turn={turn}
                  scale={item.id === 'laptop' ? 0.055 : 0.061}
                />
              </span>
              <span className="mt-2 text-xs leading-4 font-medium">{item.label}</span>
              <span className="text-[11px] leading-[15px] text-muted-foreground tabular-nums">
                {note}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * The Device row and picker in the Inspector. Opens as a Popover on desktop/tablet
 * and as a modal bottom sheet (Radix Dialog) on a phone so focus stays trapped, the
 * page behind is inert, Escape closes, and focus returns to the trigger row.
 */
export function DevicePicker({
  device,
  turn,
  width,
  height,
  onPick,
}: {
  device: Device
  turn?: DeviceTurn | undefined
  width: number
  height: number
  onPick: (device: Device, turn: DeviceTurn | undefined) => void
}) {
  const mode = useLayoutMode()
  const isPhone = mode === 'phone'
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const spec = deviceSpec(device)
  const label = spec ? spec.label : 'No device'
  const sizeText =
    spec && turn === 'landscape' && !spec.deck
      ? `${width} × ${height}, landscape`
      : `${width} × ${height}`
  const previewScale =
    device === 'laptop'
      ? 0.018
      : device === 'none'
        ? 0.034
        : device === 'tablet' || device === 'fold-open'
          ? 0.028
          : 0.038

  const trigger = (
    <button
      ref={triggerRef}
      type="button"
      aria-label={`Change the device ${label}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      className={`m-0 -mx-2 flex min-h-[52px] w-[calc(100%+16px)] cursor-pointer items-center gap-3 rounded-[10px] border-0 ps-2 pe-1 text-start text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring ${
        open ? 'bg-secondary' : 'bg-transparent'
      }`}
    >
      <span className="flex h-10 w-[34px] shrink-0 items-center justify-center">
        <DevicePreview device={device} turn={turn} scale={previewScale} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm leading-5 font-medium">{label}</span>
        <span dir="ltr" className="truncate text-xs leading-4 text-muted-foreground tabular-nums">
          {sizeText}
        </span>
      </span>
      <ChevronDown aria-hidden="true" className="me-1.5 size-3.5 shrink-0 text-muted-foreground" />
    </button>
  )

  return (
    <section aria-label="Device" className="flex flex-col gap-1">
      <h3 className="m-0 text-xs font-normal text-muted-foreground">Device</h3>
      {isPhone ? (
        <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
          <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-dialog bg-black/35" />
            <DialogPrimitive.Content
              aria-label="Device"
              aria-describedby={undefined}
              className="fixed inset-x-0 bottom-0 z-dialog max-h-[85dvh] overflow-y-auto outline-none"
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                triggerRef.current?.focus()
              }}
            >
              <DialogPrimitive.Title className="sr-only">Device</DialogPrimitive.Title>
              <PickerPanel
                selected={device}
                initialTurn={turn}
                sheet
                onPick={onPick}
                onClose={() => setOpen(false)}
              />
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent
            side="left"
            align="start"
            sideOffset={12}
            aria-label="Device"
            className="w-[352px] rounded-[14px] border border-border p-[14px_12px_12px] shadow-[0_14px_36px_rgba(20,22,26,0.14)]"
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              triggerRef.current?.focus()
            }}
          >
            <PickerPanel
              selected={device}
              initialTurn={turn}
              sheet={false}
              onPick={onPick}
              onClose={() => setOpen(false)}
            />
          </PopoverContent>
        </Popover>
      )}
    </section>
  )
}
