import { extname } from 'node:path'

const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain',
}

/** The content type of a file of `shared/`. */
export const typeOfAsset = (file: string): string => TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'

const unsafe = (segment: string): boolean =>
  segment === '' || segment === '.' || segment === '..' || segment.startsWith('.') || segment.includes('\\')

/** The decoded segments of a path below `shared/`, or null when one is empty, hidden or leaves the folder. */
export const assetSegments = (path: string[]): string[] | null => {
  const segments = path.map((segment) => {
    try {
      return decodeURIComponent(segment)
    } catch {
      return ''
    }
  })
  return segments.length === 0 || segments.some((segment) => unsafe(segment) || segment.includes('/')) ? null : segments
}
