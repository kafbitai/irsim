"use client";

import type { SectionColor } from "../lib/canvas-layout";
import type { ApprovalState } from "./approvals/use-approvals";
import { formatNumber } from "../lib/format-number";
import Link from "next/link";
import { Input, cn } from "../ui";
import { ChevronDown, LayoutDashboard, LocateFixed } from "../ui/icons";
import {
  Fragment,
  type ReactNode,
  type Ref,
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { CHROME_FORMAT } from "./chrome-format";
import { PageMenu } from "./page-menu";
import { GroupMenu, GroupTitle } from "./page-group-controls";
import { verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { PageGroup } from "./page-groups";
import {
  GroupSortable,
  PageGroupsDnd,
  PageList,
  useGroupItem,
  usePageItem,
} from "./page-groups-dnd";
import { SECTION_TONES } from "./section-colors";
import { byTitle, bySectionTitle, membersOf } from "./sections";
import {
  type BoardFilter,
  countLabel,
  emptyText,
  filterBoards,
  reviewStatus,
} from "./sidebar-filter";
import type { CanvasSection, ManifestBoard, PageSummary } from "./types";
import { UpdateNotice } from "./update-notice";
import { usePageGroups } from "./use-page-groups";
import { useServerDown } from "./use-server-status";
import { readCollapsedSections, writeCollapsedSections } from "./view-storage";
import { revealSelectedSections } from "./board-focus";

type Point = { x: number; y: number };

const row =
  "flex h-8 items-center rounded-md px-2 text-[13px] text-foreground hover:bg-control focus-visible:outline-2 focus-visible:outline-ring";

const BoardRow = memo(function BoardRow({
  board,
  selected,
  status,
  statusTitle,
  indent = 0,
  onFocusBoard,
  onMenu,
}: {
  board: ManifestBoard;
  /** Levels of sections the board sits in; each indents it by 12 px. */
  indent?: number;
  selected: boolean;
  /** The word the review shows for this board, or nothing when it is approved or as first seen. */
  status?: "changed" | "new" | undefined;
  /** Explains which version the badge compares with. */
  statusTitle?: string | undefined;
  onFocusBoard: (name: string) => void;
  onMenu: (name: string, point: Point) => void;
}) {
  const scrollIntoView = useCallback(
    (element: HTMLLIElement | null) => {
      if (selected) element?.scrollIntoView({ block: "nearest" });
    },
    [selected],
  );
  return (
    <li
      ref={scrollIntoView}
      aria-current={selected ? "true" : undefined}
      style={{ marginInlineStart: indent * 12 }}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(board.name, { x: event.clientX, y: event.clientY });
      }}
      className={`group flex items-center gap-1 rounded-md hover:bg-control ${selected ? "bg-control" : ""}`}
    >
      <button
        type="button"
        onClick={() => onFocusBoard(board.name)}
        className="min-w-0 flex-1 cursor-pointer rounded-lg px-2 py-1.5 text-start focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span dir="auto" className="block truncate text-sm text-foreground">
          {board.title}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className="truncate">{board.name}</span>
          {status ? (
            <span
              title={statusTitle}
              className={`inline-flex shrink-0 items-center gap-1 ${
                status === "new" ? "text-info-foreground" : "text-warning-foreground"
              }`}
            >
              <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
              {status === "new" ? "New" : "Changed"}
            </span>
          ) : null}
        </span>
      </button>
      <button
        type="button"
        aria-label={`Focus ${board.title || board.name}`}
        title={`Focus ${board.title || board.name}`}
        onClick={() => onFocusBoard(board.name)}
        className="me-1 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover:opacity-100"
      >
        <LocateFixed aria-hidden="true" className="size-3.5" />
      </button>
    </li>
  );
});

function SectionHeader({
  title,
  count,
  color,
  depth,
  collapsed,
  onToggle,
  onSelect,
  onFocus,
  onArrange,
  onMenu,
}: {
  title: string;
  count: number;
  color: SectionColor;
  depth: number;
  collapsed: boolean;
  onToggle: () => void;
  onSelect: () => void;
  onFocus: () => void;
  onArrange: () => void;
  onMenu: (point: Point) => void;
}) {
  return (
    <li
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY });
      }}
      className="group mt-2 flex items-center gap-1 rounded-lg py-1.5 ps-1 pe-2 hover:bg-accent"
      style={{ marginInlineStart: depth * 12 }}
    >
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-label={collapsed ? "Expand section" : "Collapse section"}
        onClick={onToggle}
        className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={cn("transition-transform", collapsed && "-rotate-90")}
        />
      </button>
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-start focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span
          aria-hidden="true"
          data-color={color}
          className="size-2 shrink-0 rounded-full"
          style={{ background: SECTION_TONES[color].dot }}
        />
        <span
          dir="auto"
          className="min-w-0 flex-1 truncate text-[13px] font-semibold"
        >
          {title}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {count}
        </span>
      </button>
      <button
        type="button"
        aria-label={`Focus ${title}`}
        title={`Focus ${title}`}
        onClick={onFocus}
        className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover:opacity-100"
      >
        <LocateFixed aria-hidden="true" className="size-3.5" />
      </button>
      <button
        type="button"
        aria-label={`Arrange ${title}`}
        title={`Arrange ${title}`}
        onClick={onArrange}
        className="me-1 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover:opacity-100"
      >
        <LayoutDashboard aria-hidden="true" className="size-3.5" />
      </button>
    </li>
  );
}

function PageRow({
  page,
  pageId,
  indent,
  store,
}: {
  page: PageSummary;
  pageId: string;
  indent: number;
  store: ReturnType<typeof usePageGroups>;
}) {
  const item = usePageItem(page.id);
  return (
    <div
      ref={item.setNodeRef}
      style={item.style}
      className="relative"
      {...item.listeners}
    >
      {item.marked ? (
        <span
          aria-hidden="true"
          className="absolute inset-x-2 top-0 h-0.5 rounded-full bg-ring"
          style={{ marginInlineStart: indent }}
        />
      ) : null}
      <PageMenu
        page={page}
        store={store}
        iconSize={14}
        iconClassName="shrink-0"
        titleClassName="min-w-0 flex-1 truncate"
      >
        {({ icon, title, renaming }) => (
          <div
            style={{ marginInlineStart: indent }}
            className={cn(
              row,
              "relative flex items-center gap-2",
              page.id === pageId
                ? "bg-control font-medium text-foreground"
                : "text-muted-foreground",
              item.dragging && "opacity-40",
            )}
          >
            <Link
              href={`/p/${encodeURIComponent(page.id)}`}
              aria-current={page.id === pageId ? "page" : undefined}
              aria-label={page.title}
              draggable={false}
              className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
            />
            <span className="relative inline-flex">{icon}</span>
            <span
              className={cn(
                "pointer-events-none flex min-w-0 flex-1",
                renaming && "pointer-events-auto relative",
              )}
            >
              {title}
            </span>
            <span className="pointer-events-none text-xs text-muted-foreground tabular-nums">
              {formatNumber(page.boardCount, CHROME_FORMAT)}
            </span>
          </div>
        )}
      </PageMenu>
    </div>
  );
}

function PageRows({
  ids,
  group,
  byId,
  pageId,
  indent,
  store,
}: {
  ids: string[];
  group: string | null;
  byId: Map<string, PageSummary>;
  pageId: string;
  indent: number;
  store: ReturnType<typeof usePageGroups>;
}) {
  return (
    <PageList group={group} ids={ids} strategy={verticalListSortingStrategy}>
      {ids.map((id) => {
        const page = byId.get(id);
        return page ? (
          <PageRow
            key={id}
            page={page}
            pageId={pageId}
            indent={indent}
            store={store}
          />
        ) : null;
      })}
    </PageList>
  );
}

function GroupBlock({
  group,
  byId,
  pageId,
  store,
}: {
  group: PageGroup;
  byId: Map<string, PageSummary>;
  pageId: string;
  store: ReturnType<typeof usePageGroups>;
}) {
  const [renaming, setRenaming] = useState(false);
  const item = useGroupItem(group.id, renaming);
  return (
    <div
      ref={item.setNodeRef}
      style={item.style}
      className={cn(item.dragging && "opacity-40")}
    >
      <GroupMenu
        onRename={() => setRenaming(true)}
        onUngroup={() => store.ungroup(group.id)}
      >
        <div
          ref={item.setHeaderRef}
          {...item.listeners}
          className={cn(
            "mt-1 flex items-center gap-1 rounded-lg px-2 py-1",
            !renaming && "cursor-grab",
            item.highlighted && "bg-accent outline-1 outline-dashed outline-ring",
          )}
        >
          <button
            type="button"
            aria-expanded={!group.collapsed}
            aria-label={group.collapsed ? "Expand group" : "Collapse group"}
            onClick={() => store.toggle(group.id)}
            className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ChevronDown
              size={12}
              aria-hidden="true"
              className={cn(
                "transition-transform",
                group.collapsed && "-rotate-90",
              )}
            />
          </button>
          <GroupTitle
            title={group.title}
            renaming={renaming}
            onRename={(title) => {
              store.rename(group.id, title);
              setRenaming(false);
            }}
            onCancel={() => setRenaming(false)}
            className="min-w-0 flex-1 truncate text-xs font-semibold text-muted-foreground"
          />
          <span className="text-xs text-muted-foreground tabular-nums">
            {group.pages.length}
          </span>
        </div>
      </GroupMenu>
      {group.collapsed ? null : (
        <PageRows
          ids={group.pages}
          group={group.id}
          byId={byId}
          pageId={pageId}
          indent={12}
          store={store}
        />
      )}
    </div>
  );
}

function PageNav({ pages, pageId }: { pages: PageSummary[]; pageId: string }) {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const store = usePageGroups(pages.map((page) => page.id));
  const { state } = store;
  const serverDown = useServerDown();

  return (
    <nav
      aria-label="Pages"
      inert={serverDown}
      className="flex max-h-64 shrink-0 flex-col overflow-y-auto inert:opacity-50"
    >
      <Link
        href="/design-system"
        className="mb-1 flex items-center gap-2 rounded-[10px] px-2 py-1.5 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="inline-flex size-5.5 shrink-0 items-center justify-center rounded-md bg-muted text-xs text-foreground">
          ❖
        </span>
        <span className="min-w-0 flex-1 truncate">Design system</span>
      </Link>
      <div className="flex items-center justify-between ps-0 pe-1">
        <Link href="/" className={`${row} flex-1 text-muted-foreground`}>
          All pages
        </Link>
      </div>
      <PageGroupsDnd store={store}>
        <GroupSortable groups={state.groups.map((group) => group.id)}>
          {state.groups.map((group) => (
            <GroupBlock
              key={group.id}
              group={group}
              byId={byId}
              pageId={pageId}
              store={store}
            />
          ))}
        </GroupSortable>
        <PageRows
          ids={state.loose}
          group={null}
          byId={byId}
          pageId={pageId}
          indent={0}
          store={store}
        />
      </PageGroupsDnd>
    </nav>
  );
}

/** Pages with their board counts, then this page's boards with a search (`/` focuses it). */
export const Sidebar = memo(function Sidebar({
  pages,
  pageId,
  boards,
  sections,
  selected,
  searchRef,
  statusOf,
  hasApproval,
  onFocusBoard,
  onSelectBoards,
  onFocusSection,
  onArrangeSection,
  onFrameMenu,
  onSectionMenu,
}: {
  pages: PageSummary[];
  pageId: string;
  boards: ManifestBoard[];
  sections: CanvasSection[];
  selected: string[];
  searchRef: Ref<HTMLInputElement>;
  /** The approval state of a board, which the review filter and each row read. */
  statusOf: (name: string) => ApprovalState | undefined;
  /** Whether a board has a prior approval, so tooltips name the version compared against. */
  hasApproval?: (name: string) => boolean;
  onFocusBoard: (name: string) => void;
  onSelectBoards: (names: string[]) => void;
  onFocusSection: (id: string) => void;
  onArrangeSection: (id: string) => void;
  onFrameMenu: (name: string, point: Point) => void;
  onSectionMenu: (id: string, point: Point) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<BoardFilter>("all");
  const tabRefs = useRef<Record<BoardFilter, HTMLButtonElement | null>>({
    all: null,
    changed: null,
  });
  const [collapsed, setCollapsed] = useState<string[]>([]);
  useEffect(() => {
    setCollapsed(readCollapsedSections(pageId));
    setFilter("all");
  }, [pageId]);
  useEffect(() => {
    setCollapsed((current) =>
      revealSelectedSections(current, selected, boards, sections),
    );
  }, [selected, boards, sections, pageId]);
  const toggleSection = (id: string) => {
    const next = collapsed.includes(id)
      ? collapsed.filter((item) => item !== id)
      : [...collapsed, id];
    setCollapsed(next);
    writeCollapsedSections(pageId, next);
  };
  const needle = query.trim().toLowerCase();
  const shown = filterBoards(boards, { filter, query, statusOf });
  const reviewCount = boards.filter(
    (board) => reviewStatus(statusOf(board.name)) !== undefined,
  ).length;

  const known = new Set(sections.map((section) => section.id));
  const loose = shown
    .filter((board) => !board.section || !known.has(board.section))
    .sort(byTitle);
  const chosen = new Set(selected);
  const anyApproved = hasApproval ? boards.some((board) => hasApproval(board.name)) : false;
  const changedTabTitle = anyApproved
    ? "Changed since your last approval"
    : "Changed since the first version seen";
  const statusTitleOf = (name: string, status: "changed" | "new" | undefined): string | undefined => {
    if (!status) return undefined;
    const prefix = status === "new" ? "New" : "Changed";
    return hasApproval?.(name)
      ? `${prefix} since your last approval`
      : `${prefix} since the first version seen`;
  };
  const renderBoard = (board: ManifestBoard, indent: number) => {
    const status = reviewStatus(statusOf(board.name));
    return (
      <BoardRow
        key={board.name}
        board={board}
        selected={chosen.has(board.name)}
        status={status}
        statusTitle={statusTitleOf(board.name, status)}
        indent={indent}
        onFocusBoard={onFocusBoard}
        onMenu={onFrameMenu}
      />
    );
  };
  // A section, its own boards, then its sub-sections, one level further in. A section with nothing
  // to show under the search is left out.
  const renderSection = (
    section: CanvasSection,
    depth: number,
    path: string[],
  ): ReactNode => {
    if (path.includes(section.id)) return null;
    const own = shown
      .filter((board) => board.section === section.id)
      .sort(byTitle);
    // A collapsed section could hide the changed boards the Changed tab counts, so the filter opens all.
    const closed =
      needle === "" && filter === "all" && collapsed.includes(section.id);
    const subtree = membersOf(section.id, shown, sections);
    if (subtree.length === 0) return null;
    return (
      <Fragment key={section.id}>
        <SectionHeader
          title={section.title}
          count={subtree.length}
          color={section.color ?? "gray"}
          depth={depth}
          collapsed={closed}
          onToggle={() => toggleSection(section.id)}
          onSelect={() => onSelectBoards(subtree)}
          onFocus={() => onFocusSection(section.id)}
          onArrange={() => onArrangeSection(section.id)}
          onMenu={(point) => onSectionMenu(section.id, point)}
        />
        {closed ? null : own.map((board) => renderBoard(board, depth + 1))}
        {closed
          ? null
          : sections
              .filter((child) => child.parent === section.id)
              .sort(bySectionTitle)
              .map((child) =>
                renderSection(child, depth + 1, [...path, section.id]),
              )}
      </Fragment>
    );
  };
  // A section whose parent is missing is shown at the top level, as a section with no parent.
  const roots = sections
    .filter((section) => !section.parent || !known.has(section.parent))
    .sort(bySectionTitle);

  return (
    <aside className="flex w-72 shrink-0 flex-col gap-3 border-e border-border bg-panel p-3">
      <PageNav pages={pages} pageId={pageId} />
      <Input
        ref={searchRef}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search boards"
        aria-label="Search boards"
        dir="ltr"
        lang="en"
        className="h-8 rounded-md border-0 bg-control text-[13px] focus-visible:ring-2 focus-visible:ring-ring max-sm:h-11 max-sm:text-base"
      />
      <div
        role="tablist"
        aria-label="Show boards"
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
          event.preventDefault()
          const next = filter === "all" ? "changed" : "all"
          setFilter(next)
          tabRefs.current[next]?.focus()
        }}
        className="flex items-center gap-1 border-0 p-0"
      >
        {(
          [
            ["all", "All", boards.length],
            ["changed", "Changed", reviewCount],
          ] as const
        ).map(([value, text, count]) => (
          <button
            key={value}
            ref={(node) => {
              tabRefs.current[value] = node
            }}
            type="button"
            role="tab"
            id={`boards-tab-${value}`}
            title={value === "changed" ? changedTabTitle : undefined}
            aria-selected={filter === value}
            aria-controls="boards-list"
            tabIndex={filter === value ? 0 : -1}
            onClick={() => setFilter(value)}
            className={`inline-flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border-0 px-2.5 text-[13px] focus-visible:outline-2 focus-visible:outline-ring ${
              filter === value
                ? "bg-control font-semibold text-foreground"
                : "bg-transparent font-medium text-muted-foreground"
            }`}
          >
            {text}
            <span className="font-normal text-muted-foreground tabular-nums">{count}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {countLabel(shown.length, boards.length, filter)}
      </p>
      <ul
        id="boards-list"
        role="tabpanel"
        aria-labelledby={`boards-tab-${filter}`}
        className="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        {loose.map((board) => renderBoard(board, 0))}
        {roots.map((section) => renderSection(section, 0, []))}
        {shown.length === 0 ? (
          <li className="px-2 py-6 text-center text-sm text-muted-foreground">
            {emptyText(filter, query, boards.length)}
          </li>
        ) : null}
      </ul>
      <UpdateNotice />
    </aside>
  );
})
