import { type NextRequest, NextResponse } from 'next/server'
import { fromOutside } from './lib/board-access'

/** Refuses a board, or another website, that calls the API. The matcher keeps it out of the way of every other request. */
export function proxy(request: NextRequest): NextResponse {
  return fromOutside(request.method, request.headers)
    ? NextResponse.json({ error: 'A board cannot call the canvas.' }, { status: 403 })
    : NextResponse.next()
}

export const config = {
  matcher: [
    { source: '/api/:path*', has: [{ type: 'header', key: 'origin', value: 'null' }] },
    { source: '/api/:path*', has: [{ type: 'header', key: 'sec-fetch-site', value: 'cross-site' }] },
  ],
}
