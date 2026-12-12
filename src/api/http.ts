/** JSON envelope helpers shared by the host routes. */

export const NO_STORE_HEADERS = { 'cache-control': 'no-store' } as const

export function jsonOk<T>(data: T, status = 200): Response {
  return Response.json({ ok: true, data }, { status, headers: NO_STORE_HEADERS })
}

export function jsonError(status: number, code: string, message: string, details?: unknown): Response {
  return Response.json(
    {
      ok: false,
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    { status, headers: NO_STORE_HEADERS },
  )
}

/**
 * Person acting on a request, for the case handling log. Behind Google Cloud IAP the proxy sets the
 * signed-in user's address in `x-goog-authenticated-user-email`; otherwise the log says "Người dùng".
 */
export function actorFromRequest(req: Request): string {
  const raw = req.headers.get('x-goog-authenticated-user-email')?.trim()
  const email = raw?.replace(/^accounts\.google\.com:/i, '').trim()
  return email && email.length <= 120 ? email : 'Người dùng'
}
