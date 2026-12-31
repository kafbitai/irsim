---
description: Open the irsim design canvas and listen for its comments
---

# /irsim

Open the irsim design canvas for this project$ARGUMENTS.

Call the `design_canvas` tool from the `irsim` MCP server with `{"action":"open"}`. When the argument is a page id or a board name, pass it as `"page"` or let the tool resolve it with `"target"`. Give the user the URL it returns. It opens no browser: add `"open":true` only when the user asks for one.

Then follow the `irsim-workflow`, `irsim-design` and `irsim-review` skills for any change to what a screen shows: load the board first, change the board, check it and look at the picture with `irsim-review`, report clickable full irsim URLs (`[BoardName](http://localhost:<port>/p/<page>?board=<Board>)`) or inline screenshots (never raw `design/*.html` or `design/canvas.json` files or `file://` links), and stop for the user before writing app code. Follow the active question mode (`auto` or `interview`) reported in each turn. Comments arrive as context between turns; answer each with `design_canvas {"action":"reply","id":"…","body":"…"}`, ask batched clarifying questions in interview mode with `design_canvas {"action":"ask","id":"…","questions":[…]}`, and resolve handled threads with `{"action":"resolve","id":"…"}`.
