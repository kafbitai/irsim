/** Whether an `If-None-Match` header names this ETag. */
export const etagMatches = (header: string | null, etag: string): boolean =>
  header !== null &&
  header
    .split(',')
    .map((part) => part.trim().replace(/^W\//, ''))
    .some((part) => part === etag || part === '*')
