import type { RcsChoice } from '../../../shared/rcs-message'
import { normalizeTelephone } from '../contacts'

/** National / E.164 / `00` → format CM `00…`. Vide si ce n’est pas un mobile valide. */
export function toCmNumber(phone: string): string {
  const { value, status } = normalizeTelephone(phone)
  if (status === 'invalid' || !value.startsWith('+')) return ''
  return `00${value.slice(1)}`
}

type CmSuggestion =
  | { action: 'Reply'; label: string; postbackdata: string }
  | {
      action: 'Dial'
      label: string
      postbackdata: string
      dial: { PhoneNumber: string }
    }
  | { action: 'Openurl'; label: string; postbackdata: string; url: string }

export function toCmSuggestions(choices: readonly RcsChoice[]): CmSuggestion[] {
  return choices.map((choice) => {
    const { label } = choice
    switch (choice.type) {
      case 'reply':
        return { action: 'Reply', label, postbackdata: label }
      case 'dial':
        return {
          action: 'Dial',
          label,
          postbackdata: label,
          dial: { PhoneNumber: choice.phone.replace(/[^\d+*#]/g, '') }
        }
      case 'url':
        return {
          action: 'Openurl',
          label,
          postbackdata: label,
          url: choice.url
        }
    }
  })
}
