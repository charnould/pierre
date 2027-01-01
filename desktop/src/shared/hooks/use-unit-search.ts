import { UNIT_SEARCH_MIN_CHARS, type UnitSearchResult } from '@pierre/shared/units'
import { useRef, useState } from 'react'

/** `result` est null quand la recherche a échoué. */
export type UnitSearchAnswer = { query: string; result: UnitSearchResult | null }

/**
 * Sans chiffre, allonger une saisie ne peut que réduire ses résultats : inutile de redemander.
 * Un téléphone en cours de frappe fait exception : « 0033 » ne trouve rien, « 00336 » si.
 */
function staysEmpty(last: UnitSearchAnswer | null, query: string) {
  return last?.result?.total === 0 && query.startsWith(last.query) && !/\d/.test(query)
}

/** Une seule requête en vol ; au retour, seule la dernière saisie est cherchée. */
export function useUnitSearch(fetchUnits: (query: string) => Promise<UnitSearchResult | null>) {
  const [answer, setAnswer] = useState<UnitSearchAnswer | null>(null)
  const live = useRef({
    wanted: '',
    last: null as UnitSearchAnswer | null,
    loop: null as Promise<void> | null
  })

  async function run() {
    const s = live.current
    while (s.wanted && s.wanted !== s.last?.query) {
      const query = s.wanted
      const result = staysEmpty(s.last, query)
        ? s.last!.result
        : await fetchUnits(query).catch(() => null)
      if (!s.wanted) return
      s.last = { query, result }
      setAnswer(s.last)
    }
  }

  /** Rend la réponse à la dernière saisie, null si elle est trop courte pour être cherchée. */
  async function search(text: string): Promise<UnitSearchAnswer | null> {
    const s = live.current
    const query = text.trim()
    s.wanted = query.length >= UNIT_SEARCH_MIN_CHARS ? query : ''
    if (!s.wanted) {
      s.last = null
      setAnswer(null)
    }
    s.loop ??= run().finally(() => {
      s.loop = null
    })
    await s.loop
    return s.last
  }

  return { answer, search }
}
