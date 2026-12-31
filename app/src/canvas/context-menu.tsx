'use client'

import { useServerDown } from './use-server-status'
import { Fragment, useMemo, useState } from 'react'
import { DropdownMenu as Radix } from 'radix-ui'
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui'
import {
  BoxSelect,
  ChevronRight,
  CopyIcon,
  DeleteIcon,
  Download,
  EditIcon,
  FileCode,
  FileText,
  GitCompare,
  Image,
  LayoutDashboard,
  LinkIcon,
  LocateFixed,
  LogOut,
  Maximize,
  MessageSquare,
  PanelLeft,
  PanelTop,
  Play,
  Rows3,
  Scan,
  Smartphone,
  SmilePlus,
  Sparkles,
  Users,
  SquareSquare,
} from '../ui/icons'
import { SplitIcon } from '../ui/icons-custom'
import { Spinner } from '../ui/spinner'
import { useSession } from './comments/use-session'
import { type MenuItem, type MenuItemId, offlineGroups } from './context-menu-model'
import { itemClass, stop, surfaceClass } from './page-menu'

const ICON = 'size-4'

const ICONS: Record<MenuItemId, React.ReactNode> = {
  'ask-agent': <Sparkles className={ICON} />,
  copy: <CopyIcon className={ICON} />,
  'copy-name': <CopyIcon className={ICON} />,
  'copy-png': <Image className={ICON} />,
  'copy-screen': <Scan className={ICON} />,
  'copy-full': <FileText className={ICON} />,
  'save-image': <Download className={ICON} />,
  'save-screen': <Download className={ICON} />,
  'save-full': <Download className={ICON} />,
  'copy-html': <FileCode className={ICON} />,
  play: <Play className={ICON} />,
  comment: <MessageSquare className={ICON} />,
  changes: <GitCompare className={ICON} />,
  'compare-boards': <GitCompare className={ICON} />,
  variants: <SplitIcon size={16} className={ICON} />,
  council: <Users className={ICON} />,
  section: <PanelTop className={ICON} />,
  'create-section': <PanelTop className={ICON} />,
  'create-sub-section': <SquareSquare className={ICON} />,
  'remove-from-section': <LogOut className={ICON} />,
  'rename-section': <EditIcon className={ICON} />,
  'delete-section': <DeleteIcon className={ICON} />,
  'show-on-canvas': <LocateFixed className={ICON} />,
  arrange: <LayoutDashboard className={ICON} />,
  'arrange-as': <Rows3 className={ICON} />,
  'arrange-page': <LayoutDashboard className={ICON} />,
  page: <EditIcon className={ICON} />,
  view: <Maximize className={ICON} />,
  'copy-page-name': <CopyIcon className={ICON} />,
  'copy-page-link': <LinkIcon className={ICON} />,
  'select-all': <BoxSelect className={ICON} />,
  'zoom-fit': <Maximize className={ICON} />,
  'zoom-100': <Scan className={ICON} />,
  'toggle-sidebar': <PanelLeft className={ICON} />,
  'rename-page': <EditIcon className={ICON} />,
  'change-icon': <SmilePlus className={ICON} />,
  reorganize: <Sparkles className={ICON} />,
  'choose-icon': <Sparkles className={ICON} />,
}

export function ContextMenu({
  menu,
  groups,
  onSelect,
  onClose,
}: {
  menu: { x: number; y: number } | null
  groups: (connected: boolean) => MenuItem[][]
  onSelect: (id: MenuItemId, sessionId: string | null) => void
  onClose: () => void
}) {
  const { sessionId } = useSession()
  const [last, setLast] = useState(menu)
  if (menu !== null && menu !== last) setLast(menu)
  const shown = menu ?? last
  const [kept, setKept] = useState<MenuItem[][]>([])
  const current = useMemo(() => (menu ? groups(sessionId !== null) : null), [menu, groups, sessionId])
  if (current !== null && current !== kept) setKept(current)
  const serverDown = useServerDown()
  const listed = serverDown ? offlineGroups(kept) : kept
  return (
    <DropdownMenu dir="ltr" modal={false} open={menu !== null} onOpenChange={(open) => !open && onClose()}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden="true"
          className="pointer-events-none fixed size-0"
          style={{ left: shown?.x ?? 0, top: shown?.y ?? 0 }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent lang="en" align="start" side="bottom" sideOffset={0} className="w-60">
        {serverDown ? (
          <p role="status" className="m-0 px-2.5 py-1.5 text-xs text-muted-foreground">
            irsim is not answering. Some items are off.
          </p>
        ) : null}
        {listed.map((group, index) => (
          <Fragment key={group[0]?.id}>
            {index > 0 ? <DropdownMenuSeparator /> : null}
            {group.map((item) =>
              item.children ? (
                <Radix.Sub key={item.id}>
                  <Radix.SubTrigger className={itemClass}>
                    {ICONS[item.id]}
                    <span className="flex-1">{item.label}</span>
                    <ChevronRight />
                  </Radix.SubTrigger>
                  <Radix.Portal>
                    <Radix.SubContent
                      lang="en"
                      sideOffset={4}
                      aria-label={item.label}
                      className={cn(surfaceClass, item.id === 'copy' ? 'w-[300px]' : 'w-60')}
                      {...stop}
                    >
                      {item.children.map((child) => {
                        const icon =
                          child.id === 'copy-png' && child.note ? (
                            <Smartphone className={ICON} />
                          ) : (
                            ICONS[child.id]
                          )
                        if (child.saveId) {
                          return (
                            <div
                              key={child.id}
                              className="flex items-center rounded-md hover:bg-accent"
                            >
                              <Radix.Item
                                disabled={child.disabled}
                                onSelect={() => onSelect(child.id, sessionId)}
                                className={cn(
                                  itemClass,
                                  'flex-1 min-w-0',
                                  child.note && 'min-h-[50px] py-1.5',
                                  child.danger && 'text-destructive',
                                )}
                              >
                                {icon}
                                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                  <span className="leading-5">{child.label}</span>
                                  {child.note ? (
                                    <span className="text-xs leading-4 font-normal text-muted-foreground">
                                      {child.note}
                                    </span>
                                  ) : null}
                                </span>
                                {child.busy ? <Spinner className="ms-auto size-3.5" /> : null}
                              </Radix.Item>
                              <button
                                type="button"
                                disabled={child.disabled}
                                aria-label={child.saveLabel ?? 'Save'}
                                title={child.saveLabel ?? 'Save'}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  onSelect(child.saveId!, sessionId)
                                  onClose()
                                }}
                                className="me-1 grid size-[30px] shrink-0 cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
                              >
                                <Download className="size-[15px]" aria-hidden="true" />
                              </button>
                            </div>
                          )
                        }
                        return (
                          <Radix.Item
                            key={child.id}
                            disabled={child.disabled}
                            onSelect={() => onSelect(child.id, sessionId)}
                            className={cn(
                              itemClass,
                              child.note && 'min-h-[50px] py-1.5',
                              child.danger && 'text-destructive',
                            )}
                          >
                            {icon}
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="leading-5">{child.label}</span>
                              {child.note ? (
                                <span className="text-xs leading-4 font-normal text-muted-foreground">
                                  {child.note}
                                </span>
                              ) : null}
                            </span>
                            {child.busy ? <Spinner className="ms-auto size-3.5" /> : null}
                            {child.shortcut ? (
                              <span className="ms-auto text-xs text-muted-foreground">{child.shortcut}</span>
                            ) : null}
                          </Radix.Item>
                        )
                      })}
                    </Radix.SubContent>
                  </Radix.Portal>
                </Radix.Sub>
              ) : (
                <DropdownMenuItem
                  key={item.id}
                  variant={item.danger ? 'destructive' : 'default'}
                  disabled={item.disabled}
                  onSelect={() => onSelect(item.id, sessionId)}
                >
                  {ICONS[item.id]}
                  {item.label}
                  {item.shortcut ? (
                    <span className="ms-auto text-xs text-muted-foreground">{item.shortcut}</span>
                  ) : null}
                </DropdownMenuItem>
              ),
            )}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
