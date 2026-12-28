import type { Context } from 'hono'

type JsonBodyErrorOptions = {
  code?: string
  invalidJsonMessage?: string
  validationMessage?: string
}

export async function readJsonBody(
  c: Context,
  message = 'JSON requis',
  code = 'invalid_body'
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  try {
    return { ok: true, data: await c.req.json() }
  } catch {
    return { ok: false, response: c.json({ error: { code, message } }, 400) }
  }
}

type SafeParseSchema<T> = {
  safeParse: (
    data: unknown
  ) =>
    | { success: true; data: T }
    | { success: false; error: { issues: ReadonlyArray<{ message: string }> } }
}

export async function parseJsonBody<T>(
  c: Context,
  schema: SafeParseSchema<T>,
  optionsOrMessage: string | JsonBodyErrorOptions = 'JSON requis'
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  const opts: JsonBodyErrorOptions =
    typeof optionsOrMessage === 'string'
      ? { invalidJsonMessage: optionsOrMessage }
      : optionsOrMessage
  const code = opts.code ?? 'invalid_body'
  const raw = await readJsonBody(c, opts.invalidJsonMessage ?? 'JSON requis', code)
  if (!raw.ok) return raw
  const parsed = schema.safeParse(raw.data)
  if (!parsed.success) {
    return {
      ok: false,
      response: c.json(
        {
          error: {
            code,
            message:
              opts.validationMessage ?? parsed.error.issues.map((issue) => issue.message).join('; ')
          }
        },
        400
      )
    }
  }
  return { ok: true, data: parsed.data }
}

type DomainHttpStatus = 400 | 403 | 404 | 409 | 503

function domainErrorStatus(code: string): DomainHttpStatus {
  if (code === 'not_found') return 404
  if (code === 'forbidden') return 403
  if (code === 'conflict') return 409
  if (code === 'unavailable') return 503
  return 400
}

export function jsonDomainError(c: Context, error: { code: string; message: string }): Response {
  return c.json(
    { error: { code: error.code, message: error.message } },
    domainErrorStatus(error.code)
  )
}
