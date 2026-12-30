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
import { ChevronDown, Plus, X } from '../ui/icons'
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
  mode = 'change',
  selected,
  usedDevices,
  initialTurn,
  sheet,
  onPick,
  onClose,
}: {
  mode?: 'change' | 'add'
  selected: Device
  usedDevices?: ReadonlySet<Device>
  initialTurn: DeviceTurn | undefined
  sheet: boolean
  onPick: (device: Device, turn: DeviceTurn | undefined) => void
  onClose: () => void
}) {
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(
    initialTurn === 'landscape' ? 'landscape' : 'portrait',
  )
  const items = mode === 'add' ? DEVICE_LIST.filter((item) => item.id !== 'none') : DEVICE_LIST
  const selectedIndex = Math.max(
    0,
    items.findIndex((item) => (mode === 'add' ? !usedDevices?.has(item.id) : item.id === selected)),
  )
  const [focusedIndex, setFocusedIndex] = useState(selectedIndex)
  const tileRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    tileRefs.current[selectedIndex]?.focus()
  }, [selectedIndex])

  const side = orientation === 'landscape'

  const onGridKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    let next = -1
    if (event.key === 'ArrowRight') next = (index + 1) % items.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length
    else if (event.key === 'ArrowDown') next = Math.min(items.length - 1, index + GRID_COLUMNS)
    else if (event.key === 'ArrowUp') next = Math.max(0, index - GRID_COLUMNS)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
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
        <h2 className="m-0 text-sm font-semibold">{mode === 'add' ? 'Add a device' : 'Device'}</h2>
        <OrientationToggle orientation={orientation} onChange={setOrientation} large={sheet} />
      </div>
      <div role="radiogroup" aria-label="Devices" className="grid grid-cols-3 gap-1">
        {items.map((item, index) => {
          const isUsed = mode === 'add' && Boolean(usedDevices?.has(item.id))
          const isSelected = mode === 'change' && item.id === selected
          const spec = 'width' in item ? item : null
          const flips = side && spec !== null && !spec.deck
          const sizeNote = spec
            ? flips
              ? `${spec.height} × ${spec.width}`
              : `${spec.width} × ${spec.height}`
            : 'Its own size'
          const note = isUsed ? 'On the canvas' : sizeNote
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
              aria-disabled={isUsed || undefined}
              aria-label={`${item.label}, ${note}`}
              tabIndex={index === focusedIndex ? 0 : -1}
              onFocus={() => setFocusedIndex(index)}
              onClick={() => {
                if (isUsed) return
                onPick(item.id, turn)
                onClose()
              }}
              onKeyDown={(event) => onGridKeyDown(index, event)}
              className={`m-0 flex flex-col items-center rounded-[10px] border-0 px-1 pt-2.5 pb-[9px] text-center text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${
                isUsed
                  ? 'cursor-default bg-transparent'
                  : isSelected
                    ? 'cursor-pointer bg-secondary outline-2 -outline-offset-2 outline-ring'
                    : 'cursor-pointer bg-transparent hover:bg-secondary/60'
              }`}
            >
              <span
                className={`flex h-[76px] w-full items-center justify-center ${isUsed ? 'opacity-45' : ''}`}
              >
                <DevicePreview
                  device={item.id}
                  turn={turn}
                  scale={item.id === 'laptop' ? 0.055 : 0.061}
                />
              </span>
              <span
                className={`mt-2 text-xs leading-4 font-medium ${isUsed ? 'opacity-45' : ''}`}
              >
                {item.label}
              </span>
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

export type DeviceEntry = {
  name: string
  device: Device
  turn?: DeviceTurn | undefined
  width: number
  height: number
}

function previewScaleOf(device: Device): number {
  return device === 'laptop'
    ? 0.018
    : device === 'none'
      ? 0.034
      : device === 'tablet' || device === 'fold-open'
        ? 0.028
        : 0.038
}

function DeviceRowItem({
  entry,
  removable,
  isPhone,
  onPick,
  onRemove,
}: {
  entry: DeviceEntry
  removable: boolean
  isPhone: boolean
  onPick: (device: Device, turn: DeviceTurn | undefined) => void
  onRemove?: (() => void) | undefined
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const spec = deviceSpec(entry.device)
  const label = spec ? spec.label : 'No device'
  const sizeText =
    spec && entry.turn === 'landscape' && !spec.deck
      ? `${entry.width} × ${entry.height}, landscape`
      : `${entry.width} × ${entry.height}`

  const trigger = (
    <button
      ref={triggerRef}
      type="button"
      aria-label={`Change the device ${label}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      className="m-0 flex min-h-[52px] min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[10px] border-0 bg-transparent ps-2 pe-1 text-start text-foreground focus-visible:outline-2 focus-visible:outline-ring"
    >
      <span className="flex h-10 w-[34px] shrink-0 items-center justify-center">
        <DevicePreview device={entry.device} turn={entry.turn} scale={previewScaleOf(entry.device)} />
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
    <div
      role="listitem"
      className={`flex items-center gap-1 rounded-[10px] pe-1 hover:bg-secondary ${
        open ? 'bg-secondary' : ''
      }`}
    >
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
                selected={entry.device}
                initialTurn={entry.turn}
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
              selected={entry.device}
              initialTurn={entry.turn}
              sheet={false}
              onPick={onPick}
              onClose={() => setOpen(false)}
            />
          </PopoverContent>
        </Popover>
      )}
      {removable && onRemove ? (
        <button
          type="button"
          aria-label={`Remove ${label}`}
          title={`Remove the ${label.toLowerCase()}. The board stays.`}
          onClick={onRemove}
          className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent p-0 text-muted-foreground hover:bg-border-strong hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring ${
            isPhone ? 'size-11' : 'size-7'
          }`}
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  )
}

/**
 * The Device(s) section and picker in the Inspector. Supports one or more side-by-side
 * device frames sharing the same board file, adding/removing devices, and warning when
 * fixed-width content does not fill a wider device.
 */
export function DevicePicker({
  device,
  turn,
  width,
  height,
  entries,
  usedDevices,
  fixedWarning,
  onAskFixWidth,
  onPick,
  onPickEntry,
  onAddDevice,
  onRemoveDevice,
}: {
  device: Device
  turn?: DeviceTurn | undefined
  width: number
  height: number
  entries?: readonly DeviceEntry[] | undefined
  usedDevices?: ReadonlySet<Device> | undefined
  fixedWarning?: { contentWidth: number; deviceLabel: string } | null | undefined
  onAskFixWidth?: (() => void) | undefined
  onPick: (device: Device, turn: DeviceTurn | undefined) => void
  onPickEntry?: ((name: string, device: Device, turn: DeviceTurn | undefined) => void) | undefined
  onAddDevice?: ((device: Device, turn: DeviceTurn | undefined) => void) | undefined
  onRemoveDevice?: ((name: string) => void) | undefined
}) {
  const mode = useLayoutMode()
  const isPhone = mode === 'phone'
  const [addOpen, setAddOpen] = useState(false)
  const addRef = useRef<HTMLButtonElement>(null)

  const list: readonly DeviceEntry[] =
    entries && entries.length > 0
      ? entries
      : [{ name: '', device, turn, width, height }]
  const multiple = list.length > 1
  const canAdd = Boolean(onAddDevice) && device !== 'none'
  const used = usedDevices ?? new Set(list.map((e) => e.device).filter((d) => d !== 'none'))

  const addButton = (
    <button
      ref={addRef}
      type="button"
      aria-haspopup="dialog"
      aria-expanded={addOpen}
      className={`m-0 -mx-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-0 px-2 text-[13px] font-medium text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring ${
        isPhone ? 'h-11' : 'h-[34px]'
      } ${addOpen ? 'bg-secondary' : 'bg-transparent'}`}
    >
      <Plus aria-hidden="true" className="size-4" />
      Add a device
    </button>
  )

  return (
    <section aria-label="Devices" className="flex flex-col gap-1">
      <h3 className="m-0 mb-1 text-xs font-normal text-muted-foreground">
        {multiple ? `Devices (${list.length})` : 'Device'}
      </h3>
      <div role="list" className="-mx-2 flex flex-col gap-1">
        {list.map((entry, idx) => (
          <DeviceRowItem
            key={entry.name || `${entry.device}-${idx}`}
            entry={entry}
            removable={multiple && Boolean(onRemoveDevice) && Boolean(entry.name)}
            isPhone={isPhone}
            onPick={(next, nextTurn) => {
              if (onPickEntry && entry.name) onPickEntry(entry.name, next, nextTurn)
              else onPick(next, nextTurn)
            }}
            onRemove={
              onRemoveDevice && entry.name ? () => onRemoveDevice(entry.name) : undefined
            }
          />
        ))}
      </div>
      {fixedWarning ? (
        <div
          role="status"
          className="mt-1 flex flex-col items-start gap-2 rounded-[10px] bg-warning px-3 py-2.5 text-[13px] leading-[18px] text-warning-foreground"
        >
          <span>
            This board stays {fixedWarning.contentWidth} px wide, so it does not fill the{' '}
            {fixedWarning.deviceLabel.toLowerCase()}.
          </span>
          {onAskFixWidth ? (
            <button
              type="button"
              onClick={onAskFixWidth}
              className="m-0 inline-flex h-[30px] cursor-pointer items-center justify-center rounded-[10px] border border-border-strong bg-background px-2.5 text-[13px] font-medium text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
            >
              Ask the agent to fix it
            </button>
          ) : null}
        </div>
      ) : null}
      {canAdd ? (
        <div className="mt-0.5">
          {isPhone ? (
            <DialogPrimitive.Root open={addOpen} onOpenChange={setAddOpen}>
              <DialogPrimitive.Trigger asChild>{addButton}</DialogPrimitive.Trigger>
              <DialogPrimitive.Portal>
                <DialogPrimitive.Overlay className="fixed inset-0 z-dialog bg-black/35" />
                <DialogPrimitive.Content
                  aria-label="Add a device"
                  aria-describedby={undefined}
                  className="fixed inset-x-0 bottom-0 z-dialog max-h-[85dvh] overflow-y-auto outline-none"
                  onCloseAutoFocus={(event) => {
                    event.preventDefault()
                    addRef.current?.focus()
                  }}
                >
                  <DialogPrimitive.Title className="sr-only">Add a device</DialogPrimitive.Title>
                  <PickerPanel
                    mode="add"
                    selected={device}
                    usedDevices={used}
                    initialTurn={turn}
                    sheet
                    onPick={(next, nextTurn) => onAddDevice?.(next, nextTurn)}
                    onClose={() => setAddOpen(false)}
                  />
                </DialogPrimitive.Content>
              </DialogPrimitive.Portal>
            </DialogPrimitive.Root>
          ) : (
            <Popover open={addOpen} onOpenChange={setAddOpen}>
              <PopoverTrigger asChild>{addButton}</PopoverTrigger>
              <PopoverContent
                side="left"
                align="start"
                sideOffset={12}
                aria-label="Add a device"
                className="w-[352px] rounded-[14px] border border-border p-[14px_12px_12px] shadow-[0_14px_36px_rgba(20,22,26,0.14)]"
                onCloseAutoFocus={(event) => {
                  event.preventDefault()
                  addRef.current?.focus()
                }}
              >
                <PickerPanel
                  mode="add"
                  selected={device}
                  usedDevices={used}
                  initialTurn={turn}
                  sheet={false}
                  onPick={(next, nextTurn) => onAddDevice?.(next, nextTurn)}
                  onClose={() => setAddOpen(false)}
                />
              </PopoverContent>
            </Popover>
          )}
        </div>
      ) : null}
    </section>
  )
}
