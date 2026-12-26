import type { ApprovalState } from "./approvals/use-approvals";
import type { ManifestBoard } from "./types";

export type BoardFilter = "all" | "changed";

/**
 * The word the sidebar row and the filter count use. An approved board, and a board that is as it
 * was first seen, show nothing: only a board that needs a look is named.
 */
export const reviewStatus = (
  state: ApprovalState | undefined,
): "changed" | "new" | undefined =>
  state === "changed" || state === "new" ? state : undefined;

/** The boards of a page the filter and the search both keep. A board stays when the filter is All,
 * or when its review status is Changed or New. */
export const filterBoards = (
  boards: ManifestBoard[],
  {
    filter,
    query,
    statusOf,
  }: {
    filter: BoardFilter;
    query: string;
    statusOf: (name: string) => ApprovalState | undefined;
  },
): ManifestBoard[] => {
  const needle = query.trim().toLowerCase();
  return boards.filter(
    (board) =>
      (filter === "all" || reviewStatus(statusOf(board.name)) !== undefined) &&
      (needle === "" ||
        board.name.toLowerCase().includes(needle) ||
        board.title.toLowerCase().includes(needle)),
  );
};

/** How many boards the list shows, and of how many the page has when the filter is Changed. */
export const countLabel = (
  shown: number,
  total: number,
  filter: BoardFilter,
): string =>
  filter === "changed"
    ? `${shown} of ${total} boards`
    : `${shown} ${shown === 1 ? "board" : "boards"}`;

/** The line in place of the list. Without a search, a filter that keeps nothing is the good case. */
export const emptyText = (filter: BoardFilter, query: string, total: number): string =>
  total === 0 && query.trim() === ""
    ? "No boards yet"
    : filter === "changed" && query.trim() === ""
      ? "No boards to review."
      : "No boards match";
