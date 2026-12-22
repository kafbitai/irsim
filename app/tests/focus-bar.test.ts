import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FocusBar } from '../src/canvas/focus-bar'

describe('FocusBar', () => {
  it('keeps the pill, shortcut hint, and Exit button on a single line for long RTL/mixed titles', () => {
    const html = renderToStaticMarkup(
      createElement(FocusBar, {
        title: 'العملاء: تصفية — قائمة المصدر الطويلة جداً',
        onExit: () => {},
      }),
    )

    expect(html).toContain('role="status"')
    expect(html).toContain('dir="ltr"')
    expect(html).toMatch(/role="status"[^>]*class="[^"]*whitespace-nowrap[^"]*"/)
    expect(html).toMatch(/role="status"[^>]*class="[^"]*max-w-\[calc\(100%-2rem\)\][^"]*"/)
    expect(html).toMatch(/<span class="min-w-0 max-w-64 truncate"><bdi class="font-medium">/)
    expect(html).toMatch(/<span class="shrink-0 whitespace-nowrap text-muted-foreground"><kbd/)
    expect(html).toMatch(/<button[^>]*class="[^"]*shrink-0[^"]*whitespace-nowrap[^"]*"[^>]*>Exit<\/button>/)
  })
})
