# Algorithms first for board and section layout

## Goal
Deterministic code computes board positions by default. Agents state structure: section, order, layout mode, links.

## Approach
- `layout-engine.mjs` (app/src/lib and bin/lib, byte-identical): section index with cached areas, grid/row/column/wrap/flow, bottom-up layout of nested sections, collision removal.
- `irsim build`, disk sync and the canvas read path call one function, `layoutPage`.
- `irsim arrange` recomputes positions on request.
- Agent-facing texts tell agents to omit x and y.

## Decisions
- A drag on the canvas stores `"placed": "hand"`. Build and sync never move such a board; an arrange does and clears the mark. Boards placed before this change carry no mark and can be pushed by a collision, as disk sync did before.
- No new dependency: layered layout is small; dagre and elkjs are larger than the need.
- No UI change, so no board change.
