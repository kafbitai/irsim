# Browser detection for the install scripts. It mirrors app/src/lib/browser-path.ts: IRSIM_BROWSER,
# then the browser names on PATH, then the macOS application folders, and the first executable file
# wins. A set IRSIM_BROWSER is never replaced by another browser, so an executable file is enough to
# choose it. Nothing is downloaded.
#
# The chosen file is then run once with --version under a five second limit, only to say so when
# irsim would pick a browser that does not answer. The limit uses timeout, then a sleep watchdog, and
# skips the probe when neither is on PATH, so a file that is present and executable counts as found.
# The app itself never runs --version: it passes the path to Playwright, so a broken browser fails
# later, at the first check.
#
# install.sh is piped from curl and has no checkout to source this file from, so it carries the same
# text between the two `irsim-browser` markers. app/tests/install-browser.test.ts fails when the two
# copies differ.

irsim_executable() {
  [ -f "$1" ] && [ -x "$1" ]
}

irsim_find_browser() {
  local dir name app root platform
  local -a dirs
  platform="${1:-$(uname -s 2>/dev/null)}"
  if [ -n "${IRSIM_BROWSER:-}" ]; then
    if irsim_executable "$IRSIM_BROWSER"; then
      printf '%s\n' "$IRSIM_BROWSER"
      return 0
    fi
    return 1
  fi
  IFS=: read -r -a dirs <<<"${PATH:-}"
  for dir in ${dirs[@]+"${dirs[@]}"}; do
    [ -n "$dir" ] || continue
    for name in google-chrome google-chrome-stable chromium chromium-browser brave brave-browser microsoft-edge microsoft-edge-stable; do
      if irsim_executable "$dir/$name"; then
        printf '%s\n' "$dir/$name"
        return 0
      fi
    done
  done
  if [ "$platform" = Darwin ] || [ "$platform" = darwin ]; then
    for root in /Applications "${HOME:-}/Applications"; do
      for app in "Google Chrome.app/Contents/MacOS/Google Chrome" "Chromium.app/Contents/MacOS/Chromium" "Brave Browser.app/Contents/MacOS/Brave Browser" "Microsoft Edge.app/Contents/MacOS/Microsoft Edge"; do
        if irsim_executable "$root/$app"; then
          printf '%s\n' "$root/$app"
          return 0
        fi
      done
    done
  fi
  return 1
}

irsim_browser_runs() {
  local pid watchdog status=0
  irsim_executable "$1" || return 1
  if command -v timeout >/dev/null 2>&1; then
    { timeout -s KILL 5 "$1" --version </dev/null >/dev/null 2>&1 || status=1; } 2>/dev/null
    return "$status"
  fi
  command -v sleep >/dev/null 2>&1 || return 0
  (
    "$1" --version </dev/null >/dev/null 2>&1 &
    pid=$!
    ( sleep 5; kill -9 "$pid" 2>/dev/null ) </dev/null >/dev/null 2>&1 &
    watchdog=$!
    wait "$pid" || status=$?
    kill "$watchdog" 2>/dev/null || true
    wait "$watchdog" 2>/dev/null || true
    [ "$status" -eq 0 ] || exit 1
  ) 2>/dev/null
}

# irsim_warn_no_browser <prefix> [platform], the platform only to reach the macOS folders in a test.
irsim_warn_no_browser() {
  local prefix="$1" chosen
  chosen="$(irsim_find_browser "${2:-}")" || chosen=""
  if [ -z "$chosen" ]; then
    if [ -n "${IRSIM_BROWSER:-}" ]; then
      printf '%s: IRSIM_BROWSER is set to %s, which is not an executable file, and irsim uses no other browser\n' "$prefix" "$IRSIM_BROWSER" >&2
    else
      printf '%s: no Chrome, Chromium, Brave or Edge on PATH or in the macOS application folders\n' "$prefix" >&2
    fi
  elif ! irsim_browser_runs "$chosen"; then
    printf '%s: irsim uses %s, which is executable but did not answer --version (non-zero exit or over 5s)\n' "$prefix" "$chosen" >&2
  else
    return 0
  fi
  printf '%s: check and thumbnails need a browser that runs, see https://github.com/kafbitai/irsim/blob/main/docs/setup.md#browsers\n' "$prefix" >&2
  printf '%s: the install finished, this is a warning only\n' "$prefix" >&2
}
