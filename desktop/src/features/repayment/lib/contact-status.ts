import type { VariantProps } from 'class-variance-authority'

import type { badgeVariants } from '@/shared/components/ui/badge'

export type ContactStatusBadge = {
  label: string
  variant: NonNullable<VariantProps<typeof badgeVariants>['variant']>
}

const MAP: Record<'email' | 'telephone', Record<string, ContactStatusBadge>> = {
  email: {
    ok: { label: 'OK', variant: 'secondary' },
    invalid: { label: 'Invalide', variant: 'destructive' },
    soft_bounce: { label: 'Soft bounce', variant: 'destructive' },
    hard_bounce: { label: 'Hard bounce', variant: 'destructive' }
  },
  telephone: {
    sms_compatible: { label: 'SMS', variant: 'secondary' },
    rcs_compatible: { label: 'RCS', variant: 'secondary' },
    invalid: { label: 'Invalide', variant: 'destructive' }
  }
}

function str(v: unknown) {
  return typeof v === 'string' || typeof v === 'number' ? String(v).trim() || null : null
}

export function resolveContactStatusBadge(
  value: unknown,
  status: unknown,
  kind: 'email' | 'telephone'
): ContactStatusBadge | null {
  const key = str(value) ? str(status) : null
  return key ? (MAP[kind][key] ?? null) : null
}
export function formatContactValue(v: unknown) {
  return str(v) ?? 'Non renseigné'
}
export function hasContactValue(v: unknown) {
  return str(v) != null
}
