export function inlineSharedCss(css: string, path: string, files: ReadonlySet<string>): string
export function keySharedCss(css: string, key: string): string
export function keySharedStyles(html: string, key: string): string
export function moveSharedCss(css: string, addressOf: (path: string) => string | undefined): string
