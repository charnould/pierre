import type { Context } from 'hono'

export async function readJsonBody(
  c: Context,
  message = 'JSON requis'
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  try {
    return { ok: true, data: await c.req.json() }
  } catch {
    return { ok: false, response: c.json({ error: { code: 'invalid_body', message } }, 400) }
  }
}
