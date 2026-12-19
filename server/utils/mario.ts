import { MODEL_SPECS } from '../../shared/models'
import { modelDir } from './paths'

export const MARIO_DIR = modelDir('mario')
export const DEFAULT_MAX_TOKENS = 2048
const OVERRIDE_THRESHOLD = 0.8

export const HEADS = ['corps_etat', 'acte', 'lieu', 'espaces', 'signaux'] as const
export const FIELDS = [
  'corps_etat',
  'acte',
  'lieu',
  'espaces',
  'signaux',
  'sous_domaines_carl'
] as const

export type MarioHead = (typeof HEADS)[number]
type MarioField = (typeof FIELDS)[number]
export type MarioResult = Record<MarioField, string[]>
export type NormalizationMode = 'N0' | 'N1' | 'N2'

export type FffdTableRaw = {
  regles: Array<{ de: string; vers: string }>
  mots: Array<{ de: string; vers: string }>
}

export type PreparedFffdTable = {
  regles: Array<{ de: string; dePlie: string; vers: string }>
  mots: Map<string, string>
}

export type MarioTaxonomyIndex = {
  tetes: readonly MarioHead[]
  ordre: Record<MarioHead, readonly string[]>
  lieu_parent: Record<string, string | null>
  pont_carl: Record<string, readonly string[]>
}

export type MarioConfig = {
  normalization_mode?: NormalizationMode
  max_tokens?: number
  temperatures: Record<MarioHead, number>
  seuils_f1: Record<MarioHead, Record<string, number | null>>
  tau_pmr: number
  tau_logt: number
  tau_inexp: number
  seuil_override?: number
}

export async function modelFilesPresent(): Promise<boolean> {
  const present = await Promise.all(
    MODEL_SPECS.mario.files.map((name) => Bun.file(`${MARIO_DIR}/${name}`).exists())
  )
  return present.every(Boolean)
}

export function prepareFffdTable(raw: FffdTableRaw): PreparedFffdTable {
  const regles = [...raw.regles]
    .sort((a, b) => b.de.length - a.de.length)
    .map((regle) => ({ de: regle.de, dePlie: plier(regle.de), vers: regle.vers }))
  const mots = new Map(raw.mots.map((mot) => [mot.de, mot.vers]))
  return { regles, mots }
}

// ---------------------------------------------------------------------------
// Text normalization (S1 -> S10, bit-exact with MARIO/training/normalize.py)
// ---------------------------------------------------------------------------

const FFFD = '\ufffd'
const S1: Record<string, string> = {
  '\u0080': '€',
  '\u0085': '...',
  '\u008c': 'OE',
  '\u0091': "'",
  '\u0092': "'",
  '\u0093': '"',
  '\u0094': '"',
  '\u0096': '-',
  '\u0097': '-',
  '\u009c': 'oe',
  '\u00a0': ' ',
  '\u202f': ' '
}
const TIRETS: Record<string, string> = { '—': '-', '–': '-', '−': '-' }
const APOSTROPHES: Record<string, string> = { '’': "'", '‘': "'", '‛': "'", '´': "'" }
const PREFIXES = ['lorsqu', 'jusqu', 'qu', 'c', 'd', 'j', 'l', 'm', 'n', 's', 't']
const UNITES = ['For', 'ENS', 'ML', 'M2', 'M3', 'U', 'H']
const CIVILITES = ['Monsieur', 'Madame', 'Mlle', 'Mme', 'Mr', 'M.']
const BORD = new Set('.,;:!?·*•|/\\-–—~^"\'«»_')
const EMAIL_LOCAL = new Set('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._%+-')
const EMAIL_DOM = new Set('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.-')

function minuscule(caractere: string): string {
  const repli = caractere.toLowerCase()
  return repli.length === 1 ? repli : caractere
}

function plier(texte: string): string {
  return Array.from(texte, minuscule).join('')
}

function lettre(caractere: string): boolean {
  return /\p{L}/u.test(caractere)
}

function mot(caractere: string): boolean {
  return caractere === '_' || /\p{L}|\p{N}/u.test(caractere)
}

function lettreElision(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 0xc0 && code <= 0xff)
}

function alnumSpec(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 0xc0 && code <= 0xff)
  )
}

function alpha(caractere: string): boolean {
  return /\p{L}/u.test(caractere)
}

function upper(caractere: string): boolean {
  return caractere.toLowerCase() !== caractere && caractere.toUpperCase() === caractere
}

function asciiAlpha(caractere: string): boolean {
  return (caractere >= 'A' && caractere <= 'Z') || (caractere >= 'a' && caractere <= 'z')
}

function asciiAlnum(caractere: string): boolean {
  return asciiAlpha(caractere) || (caractere >= '0' && caractere <= '9')
}

function chiffre(caractere: string): boolean {
  return caractere >= '0' && caractere <= '9'
}

function espace(caractere: string): boolean {
  return /\s/u.test(caractere)
}

function controle(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  return (
    code <= 0x08 ||
    code === 0x0b ||
    code === 0x0c ||
    (code >= 0x0e && code <= 0x1f) ||
    (code >= 0x7f && code <= 0x9f)
  )
}

function separateur(caractere: string): boolean {
  return espace(caractere) || '-:•*+/|'.includes(caractere)
}

function casse(source: string, canonique: string): string {
  const lettres = Array.from(source).filter(alpha)
  if (lettres.length > 0 && lettres.every(upper)) return canonique.toUpperCase()
  for (const caractere of source) {
    if (!alpha(caractere)) continue
    return upper(caractere) ? canonique[0]!.toUpperCase() + canonique.slice(1) : canonique
  }
  return canonique
}

function remplacerPlie(texte: string, sourcePliee: string, cible: string): string {
  const textePlie = plier(texte)
  if (!textePlie.includes(sourcePliee)) return texte
  const largeur = Array.from(sourcePliee).length
  const points = Array.from(texte)
  const plies = Array.from(textePlie)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (plies.slice(indice, indice + largeur).join('') === sourcePliee) {
      morceaux.push(casse(points.slice(indice, indice + largeur).join(''), cible))
      indice += largeur
    } else {
      morceaux.push(points[indice]!)
      indice += 1
    }
  }
  return morceaux.join('')
}

function s1(texte: string): string {
  let sortie = ''
  for (const caractere of texte) {
    if (S1[caractere] != null) sortie += S1[caractere]
    else if (!controle(caractere)) sortie += caractere
  }
  if (!sortie.includes('¿')) return sortie
  return remplacerPlie(sortie, "main-d'¿uvre", "main-d'oeuvre").replaceAll('¿', 'oe')
}

function elisions(texte: string): string {
  if (!texte.includes('_')) return texte
  const points = Array.from(texte)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (points[indice] !== '_') {
      morceaux.push(points[indice]!)
      indice += 1
      continue
    }
    let trouve = false
    for (const prefixe of PREFIXES) {
      const debut = indice - Array.from(prefixe).length
      if (debut < 0 || plier(points.slice(debut, indice).join('')) !== prefixe) continue
      if (debut > 0 && mot(points[debut - 1]!)) continue
      if (indice + 1 >= points.length || !lettreElision(points[indice + 1]!)) continue
      morceaux.push("'")
      indice += 1
      trouve = true
      break
    }
    if (!trouve) {
      morceaux.push('_')
      indice += 1
    }
  }
  return morceaux.join('')
}

function traduire(texte: string, tableCaracteres: Record<string, string>): string {
  let sortie = ''
  for (const caractere of texte) sortie += tableCaracteres[caractere] ?? caractere
  return sortie
}

function s2(texte: string): string {
  return elisions(traduire(traduire(texte.normalize('NFKC'), TIRETS), APOSTROPHES))
}

function decouper(texte: string): string[] {
  const points = Array.from(texte)
  const segments: string[] = []
  let tampon: string[] = []
  let indice = 0
  while (indice < points.length) {
    const trio = points.slice(indice, indice + 3).join('')
    if (trio === '###' || '\r\n\t|'.includes(points[indice]!)) {
      if (tampon.length) segments.push(tampon.join(''))
      tampon = []
      while (indice < points.length) {
        const suite = points.slice(indice, indice + 3).join('')
        if (suite === '###') indice += 3
        else if ('\r\n\t|'.includes(points[indice]!)) indice += 1
        else break
      }
      continue
    }
    tampon.push(points[indice]!)
    indice += 1
  }
  if (tampon.length) segments.push(tampon.join(''))
  return segments
}

function rogner(segment: string): string {
  const points = Array.from(segment)
  let debut = 0
  const fin = points.length
  while (debut < fin && separateur(points[debut]!)) debut += 1
  let curseur = fin
  while (curseur > debut && separateur(points[curseur - 1]!)) curseur -= 1
  const queue = points.slice(curseur)
  if (
    queue.length &&
    queue.some((caractere) => caractere === '+') &&
    queue.every((caractere) => espace(caractere) || caractere === '+')
  ) {
    return points.slice(debut).join('')
  }
  return points.slice(debut, curseur).join('')
}

function quantiteNulle(segment: string): boolean {
  const plie = plier(segment)
  if (!plie.includes('qt')) return false
  const points = Array.from(segment)
  const plies = Array.from(plie)
  let indice = 0
  while (true) {
    const depart = plies.slice(indice).join('').indexOf('qt')
    if (depart < 0) return false
    const position = indice + depart
    const precedent = position ? points[position - 1]! : ''
    if (!(position === 0 || !mot(precedent) || precedent === '-')) {
      indice = position + 1
      continue
    }
    let curseur = position + 2
    if (curseur >= points.length || !'eé\ufffd'.includes(minuscule(points[curseur]!))) {
      indice = position + 1
      continue
    }
    curseur += 1
    while (curseur < points.length && espace(points[curseur]!)) curseur += 1
    if (curseur >= points.length || points[curseur] !== ':') {
      indice = position + 1
      continue
    }
    curseur += 1
    while (curseur < points.length && espace(points[curseur]!)) curseur += 1
    if (curseur >= points.length || points[curseur] !== '0') {
      indice = position + 1
      continue
    }
    while (curseur < points.length && points[curseur] === '0') curseur += 1
    if (
      curseur + 1 < points.length &&
      '.,'.includes(points[curseur]!) &&
      points[curseur + 1] === '0'
    ) {
      curseur += 2
      while (curseur < points.length && points[curseur] === '0') curseur += 1
    }
    if (curseur >= points.length || espace(points[curseur]!)) return true
    indice = position + 1
  }
}

function retirerArt(segment: string): string {
  const plie = plier(segment)
  if (!plie.includes('art')) return segment
  const points = Array.from(segment)
  const plies = Array.from(plie)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (
      plies.slice(indice, indice + 3).join('') === 'art' &&
      (indice === 0 || !mot(points[indice - 1]!))
    ) {
      let curseur = indice + 3
      while (curseur < points.length && espace(points[curseur]!)) curseur += 1
      if (curseur < points.length && points[curseur] === ':') {
        curseur += 1
        while (curseur < points.length && espace(points[curseur]!)) curseur += 1
        const debutCode = curseur
        while (curseur < points.length && (mot(points[curseur]!) || points[curseur] === '-')) {
          if (alpha(points[curseur]!) && !asciiAlpha(points[curseur]!) && points[curseur] !== '-') {
            break
          }
          if (
            !asciiAlnum(points[curseur]!) &&
            points[curseur] !== '-' &&
            !/\p{N}/u.test(points[curseur]!)
          ) {
            break
          }
          curseur += 1
        }
        if (curseur > debutCode && (curseur >= points.length || !mot(points[curseur]!))) {
          indice = curseur
          continue
        }
      }
    }
    morceaux.push(points[indice]!)
    indice += 1
  }
  return morceaux.join('')
}

function retirerQuantite(segment: string): string {
  const plie = plier(segment)
  if (!plie.includes('qt')) return segment
  const points = Array.from(segment)
  const plies = Array.from(plie)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    let depart = indice
    if (points[indice] === '-') {
      depart = indice + 1
      while (depart < points.length && espace(points[depart]!)) depart += 1
    }
    if (plies.slice(depart, depart + 2).join('') === 'qt') {
      let curseur = depart + 2
      if (curseur < points.length && 'eé\ufffd'.includes(minuscule(points[curseur]!))) {
        curseur += 1
        while (curseur < points.length && espace(points[curseur]!)) curseur += 1
        if (curseur < points.length && points[curseur] === ':') {
          curseur += 1
          while (curseur < points.length && espace(points[curseur]!)) curseur += 1
          const debutNombre = curseur
          while (
            curseur < points.length &&
            (chiffre(points[curseur]!) || '.,'.includes(points[curseur]!))
          ) {
            curseur += 1
          }
          if (curseur > debutNombre) {
            indice = curseur
            continue
          }
        }
      }
    }
    morceaux.push(points[indice]!)
    indice += 1
  }
  return morceaux.join('')
}

function retirerRefs(segment: string): string {
  const plie = plier(segment)
  if (!plie.includes('hp') && !plie.includes('de')) return segment
  const points = Array.from(segment)
  const plies = Array.from(plie)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (
      plies.slice(indice, indice + 2).join('') === 'hp' &&
      (indice === 0 || !mot(points[indice - 1]!))
    ) {
      let curseur = indice + 2
      let chiffres = 0
      while (curseur < points.length && chiffre(points[curseur]!)) {
        curseur += 1
        chiffres += 1
      }
      if (chiffres >= 3) {
        while (curseur < points.length && espace(points[curseur]!)) curseur += 1
        if (plies.slice(curseur, curseur + 3).join('') === 'lot') {
          let apres = curseur + 3
          let lots = 0
          while (apres < points.length && chiffre(points[apres]!)) {
            apres += 1
            lots += 1
          }
          if (lots >= 1 && (apres >= points.length || !mot(points[apres]!))) {
            indice = apres
            continue
          }
        }
      }
    }
    if (
      plies.slice(indice, indice + 2).join('') === 'de' &&
      (indice === 0 || !mot(points[indice - 1]!))
    ) {
      let curseur = indice + 2
      let chiffres = 0
      while (curseur < points.length && chiffre(points[curseur]!)) {
        curseur += 1
        chiffres += 1
      }
      if (chiffres >= 5 && (curseur >= points.length || !mot(points[curseur]!))) {
        indice = curseur
        continue
      }
    }
    morceaux.push(points[indice]!)
    indice += 1
  }
  return morceaux.join('')
}

function uniteCollee(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  return (
    (code >= 48 && code <= 57) ||
    (code >= 97 && code <= 122) ||
    (code >= 0xe0 && code <= 0xff) ||
    '²³)'.includes(caractere)
  )
}

function retirerUnite(segment: string): string {
  const points = Array.from(segment)
  let fin = points.length
  while (fin > 0 && espace(points[fin - 1]!)) fin -= 1
  const corps = points.slice(0, fin).join('')
  for (const unite of UNITES) {
    if (
      corps.length > unite.length &&
      corps.endsWith(unite) &&
      uniteCollee(corps[corps.length - unite.length - 1]!)
    ) {
      return corps.slice(0, -unite.length) + points.slice(fin).join('')
    }
  }
  return segment
}

function retirerEmail(segment: string): string {
  if (!segment.includes('@')) return segment
  const points = Array.from(segment)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (points[indice] === '@') {
      let debut = indice
      while (debut > 0 && EMAIL_LOCAL.has(points[debut - 1]!)) debut -= 1
      let curseur = indice + 1
      let domaine = 0
      while (curseur < points.length && EMAIL_DOM.has(points[curseur]!)) {
        curseur += 1
        domaine += 1
      }
      if (debut < indice && domaine && curseur < points.length && points[curseur] === '.') {
        curseur += 1
        let tld = 0
        while (curseur < points.length && asciiAlpha(points[curseur]!)) {
          curseur += 1
          tld += 1
        }
        if (tld >= 2) {
          indice = curseur
          continue
        }
      }
    }
    morceaux.push(points[indice]!)
    indice += 1
  }
  return morceaux.join('')
}

function retirerTelephone(segment: string): string {
  if (!segment.includes('0') && !segment.includes('+33')) return segment
  const points = Array.from(segment)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    let curseur = indice
    if (points.slice(indice, indice + 3).join('') === '+33') curseur = indice + 3
    else if (
      points[indice] === '0' &&
      indice + 1 < points.length &&
      '123456789'.includes(points[indice + 1]!)
    ) {
      curseur = indice + 2
    } else {
      morceaux.push(points[indice]!)
      indice += 1
      continue
    }
    let valide = true
    for (let groupe = 0; groupe < 4; groupe += 1) {
      if (
        curseur < points.length &&
        (espace(points[curseur]!) || '.-'.includes(points[curseur]!))
      ) {
        curseur += 1
      }
      if (
        curseur + 1 >= points.length ||
        !chiffre(points[curseur]!) ||
        !chiffre(points[curseur + 1]!)
      ) {
        valide = false
        break
      }
      curseur += 2
    }
    if (valide) {
      indice = curseur
      continue
    }
    morceaux.push(points[indice]!)
    indice += 1
  }
  return morceaux.join('')
}

function retirerIban(segment: string): string {
  if (!segment.includes('FR')) return segment
  const points = Array.from(segment)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (
      points.slice(indice, indice + 2).join('') === 'FR' &&
      (indice === 0 || !mot(points[indice - 1]!))
    ) {
      let curseur = indice + 2
      if (
        curseur + 1 < points.length &&
        chiffre(points[curseur]!) &&
        chiffre(points[curseur + 1]!)
      ) {
        curseur += 2
        let valide = true
        for (let bloc = 0; bloc < 5 && valide; bloc += 1) {
          if (curseur < points.length && points[curseur] === ' ') curseur += 1
          for (let position = 0; position < 4; position += 1) {
            if (curseur >= points.length || !asciiAlnum(points[curseur]!)) {
              valide = false
              break
            }
            curseur += 1
          }
        }
        if (valide) {
          if (curseur < points.length && points[curseur] === ' ') curseur += 1
          let reste = curseur
          for (let position = 0; position < 3; position += 1) {
            if (reste >= points.length || !asciiAlnum(points[reste]!)) {
              valide = false
              break
            }
            reste += 1
          }
          if (valide && (reste >= points.length || !mot(points[reste]!))) {
            indice = reste
            continue
          }
        }
      }
    }
    morceaux.push(points[indice]!)
    indice += 1
  }
  return morceaux.join('')
}

function nomCapital(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  const haut = caractere.toUpperCase()
  return (haut >= 'A' && haut <= 'Z') || (code >= 0xc0 && code <= 0x0178)
}

function lettreNom(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  return asciiAlpha(caractere) || (code >= 0xc0 && code <= 0xff) || caractere === '-'
}

function retirerCivilite(segment: string): string {
  if (!segment.includes('M')) return segment
  const points = Array.from(segment)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    let retire = false
    if (indice === 0 || !mot(points[indice - 1]!)) {
      for (const civilite of CIVILITES) {
        const taille = Array.from(civilite).length
        if (points.slice(indice, indice + taille).join('') !== civilite) continue
        let curseur = indice + taille
        if (curseur >= points.length || !espace(points[curseur]!)) continue
        while (curseur < points.length && espace(points[curseur]!)) curseur += 1
        if (curseur >= points.length || !nomCapital(points[curseur]!)) continue
        const debutNom = curseur
        curseur += 1
        while (curseur < points.length && lettreNom(points[curseur]!)) curseur += 1
        if (curseur > debutNom + 1) {
          indice = curseur
          retire = true
          break
        }
      }
    }
    if (retire) continue
    morceaux.push(points[indice]!)
    indice += 1
  }
  return morceaux.join('')
}

function appartement(segment: string): string {
  const plie = plier(segment)
  if (!plie.startsWith('appartemen')) return segment
  const points = Array.from(segment)
  let curseur = 'appartemen'.length
  while (curseur < points.length && espace(points[curseur]!)) curseur += 1
  if (curseur < points.length && points[curseur] === '-') {
    curseur += 1
    while (curseur < points.length && espace(points[curseur]!)) curseur += 1
    return `Appartement : ${points.slice(curseur).join('')}`
  }
  return segment
}

function retirerBruit(segment: string): string {
  return appartement(
    retirerCivilite(
      retirerIban(
        retirerTelephone(
          retirerEmail(retirerUnite(retirerRefs(retirerQuantite(retirerArt(segment)))))
        )
      )
    )
  )
}

function reglesFffd(texte: string, table: PreparedFffdTable): string {
  let sortie = texte
  for (const regle of table.regles) {
    if (!sortie.includes(FFFD)) break
    sortie = remplacerPlie(sortie, regle.dePlie, regle.vers)
  }
  return sortie
}

function bornesFffd(texte: string): string {
  const points = Array.from(texte)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (
      indice + 2 < points.length &&
      'mM'.includes(points[indice]!) &&
      'mM'.includes(points[indice + 1]!) &&
      points[indice + 2] === FFFD &&
      (indice === 0 || !lettre(points[indice - 1]!)) &&
      (indice + 3 >= points.length || !lettre(points[indice + 3]!))
    ) {
      morceaux.push(upper(points[indice]!) && upper(points[indice + 1]!) ? 'MM²' : 'mm²')
      indice += 3
      continue
    }
    if (
      indice + 1 < points.length &&
      'mM'.includes(points[indice]!) &&
      points[indice + 1] === FFFD &&
      (indice === 0 || !lettre(points[indice - 1]!)) &&
      (indice + 2 >= points.length || !lettre(points[indice + 2]!))
    ) {
      morceaux.push(upper(points[indice]!) ? 'M²' : 'm²')
      indice += 2
      continue
    }
    if (
      indice + 1 < points.length &&
      'oO'.includes(points[indice]!) &&
      points[indice + 1] === FFFD &&
      (indice === 0 || !lettre(points[indice - 1]!)) &&
      (indice + 2 >= points.length || !lettre(points[indice + 2]!))
    ) {
      morceaux.push(upper(points[indice]!) ? 'OÙ' : 'où')
      indice += 2
      continue
    }
    if (
      points[indice] === FFFD &&
      (indice === 0 || espace(points[indice - 1]!)) &&
      (indice + 1 >= points.length || espace(points[indice + 1]!))
    ) {
      morceaux.push('à')
      indice += 1
      continue
    }
    morceaux.push(points[indice]!)
    indice += 1
  }
  return morceaux.join('')
}

function lexiqueFffd(texte: string, table: PreparedFffdTable): string {
  const points = Array.from(texte)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (lettre(points[indice]!) || points[indice] === FFFD) {
      let curseur = indice + 1
      while (curseur < points.length && (lettre(points[curseur]!) || points[curseur] === FFFD)) {
        curseur += 1
      }
      const tige = points.slice(indice, curseur).join('')
      const canonique = tige.includes(FFFD) ? table.mots.get(plier(tige)) : undefined
      morceaux.push(canonique ? casse(tige, canonique) : tige)
      indice = curseur
      continue
    }
    morceaux.push(points[indice]!)
    indice += 1
  }
  return morceaux.join('')
}

function repliFffd(texte: string): string {
  const points = Array.from(texte)
  return points
    .map((caractere, indice) => {
      if (caractere !== FFFD) return caractere
      const precedent = indice ? points[indice - 1]! : ''
      const suivant = indice + 1 < points.length ? points[indice + 1]! : ''
      return lettre(precedent) || lettre(suivant) ? 'e' : ' '
    })
    .join('')
}

function reparerFffd(texte: string, table: PreparedFffdTable): string {
  if (!texte.includes(FFFD)) return texte
  return repliFffd(lexiqueFffd(bornesFffd(reglesFffd(texte, table)), table)).normalize('NFKC')
}

function s7(segment: string): string {
  let texte = ''
  let blanc = false
  for (const caractere of segment) {
    if (espace(caractere)) {
      blanc = true
      continue
    }
    if (blanc && texte) texte += ' '
    blanc = false
    texte += caractere
  }
  texte = texte.trim()
  while (true) {
    const points = Array.from(texte)
    let debut = 0
    let fin = points.length
    while (debut < fin && BORD.has(points[debut]!)) debut += 1
    while (fin > debut && BORD.has(points[fin - 1]!)) fin -= 1
    const rogne = points.slice(debut, fin).join('').trim()
    if (rogne === texte) break
    texte = rogne
  }
  if (!Array.from(texte).some(alnumSpec)) return ''
  return texte
}

function clore(segment: string, table: PreparedFffdTable): string {
  let courant = reparerFffd(segment, table)
  while (true) {
    const suivant = s7(courant)
    const sansUnite = s7(retirerUnite(suivant))
    if (sansUnite === suivant) return suivant
    courant = sansUnite
  }
}

function dedupliquer(segments: string[]): string[] {
  const vus = new Set<string>()
  const gardes: string[] = []
  for (const segment of segments) {
    const cle = plier(segment).split(/\s+/u).filter(Boolean).join(' ')
    if (vus.has(cle)) continue
    vus.add(cle)
    gardes.push(segment)
  }
  return gardes
}

function projeter(texte: string, mode: NormalizationMode): string {
  if (mode === 'N0') return texte
  const minuscules = texte.toLowerCase()
  if (mode === 'N1') return minuscules
  return minuscules.normalize('NFD').replace(/\p{M}/gu, '')
}

export function normalize(
  raw: string,
  fffd: PreparedFffdTable,
  mode: NormalizationMode = 'N0'
): string {
  const texte = s2(s1(raw))
  const prets: string[] = []
  for (const segment of decouper(texte)) {
    const rogne = rogner(segment)
    if (!rogne.trim() || quantiteNulle(rogne)) continue
    const nettoye = clore(retirerBruit(rogne), fffd)
    if (nettoye) prets.push(nettoye)
  }
  return projeter(dedupliquer(prets).join(' | '), mode)
}

// ---------------------------------------------------------------------------
// Probabilistic post-processing (L1 -> L4, bit-exact with MARIO/legalize.py)
// ---------------------------------------------------------------------------

function sigmoid(value: number): number {
  if (value >= 0) {
    const expNeg = Math.exp(-value)
    return 1 / (1 + expNeg)
  }
  const expPos = Math.exp(value)
  return expPos / (1 + expPos)
}

function buildResult(
  labels: Record<MarioHead, string[]>,
  pontCarl: Record<string, readonly string[]>
): MarioResult {
  const carlSubdomains: string[] = []
  for (const head of ['corps_etat', 'signaux'] as const) {
    for (const label of labels[head]) {
      for (const mapped of pontCarl[label] ?? []) {
        if (!carlSubdomains.includes(mapped)) carlSubdomains.push(mapped)
      }
    }
  }
  return {
    corps_etat: labels.corps_etat,
    acte: labels.acte,
    lieu: labels.lieu,
    espaces: labels.espaces,
    signaux: labels.signaux,
    sous_domaines_carl: carlSubdomains
  }
}

export function unusableResult(): MarioResult {
  return {
    corps_etat: [],
    acte: [],
    lieu: [],
    espaces: [],
    signaux: ['inexploitable'],
    sous_domaines_carl: ['inexploitable']
  }
}

export function decodeLogits(
  logits: Record<MarioHead, ArrayLike<number>>,
  config: MarioConfig,
  taxonomy: MarioTaxonomyIndex
): MarioResult {
  const probabilities = {} as Record<MarioHead, Record<string, number>>
  for (const head of HEADS) {
    const temperature = config.temperatures[head]
    if (!Number.isFinite(temperature) || temperature <= 0) {
      throw new Error(`température invalide: ${head}`)
    }
    const values = logits[head]
    const names = taxonomy.ordre[head]
    if (values.length !== names.length) {
      throw new Error(`logits ${head}: ${names.length} valeurs attendues`)
    }
    const map: Record<string, number> = {}
    for (let index = 0; index < names.length; index += 1) {
      map[names[index]!] = sigmoid((values[index] ?? 0) / temperature)
    }
    probabilities[head] = map
  }

  // L1 — Upward spatial coherence
  for (const [space, parent] of Object.entries(taxonomy.lieu_parent)) {
    if (parent) {
      probabilities.lieu[parent] = Math.max(
        probabilities.lieu[parent] ?? 0,
        probabilities.espaces[space] ?? 0
      )
    }
  }
  probabilities.lieu['toit_facade'] = Math.max(
    probabilities.lieu['toit_facade'] ?? 0,
    probabilities.corps_etat['enveloppe'] ?? 0
  )
  if (
    (probabilities.signaux['adaptation_pmr'] ?? 0) < config.tau_pmr ||
    (probabilities.lieu['logement'] ?? 0) < config.tau_logt
  ) {
    probabilities.lieu['parties_communes'] = Math.max(
      probabilities.lieu['parties_communes'] ?? 0,
      probabilities.corps_etat['ascenseur'] ?? 0
    )
  }

  // Apply calibrated F1 thresholds
  const labels = {} as Record<MarioHead, string[]>
  for (const head of HEADS) {
    const active: string[] = []
    for (const label of taxonomy.ordre[head]) {
      const threshold = config.seuils_f1[head]?.[label]
      if (threshold != null && (probabilities[head][label] ?? 0) >= threshold) {
        active.push(label)
      }
    }
    labels[head] = active
  }

  // L2 — inexploitable arbitration with high-confidence trade/act override
  const unusableProb = probabilities.signaux['inexploitable'] ?? 0
  const maxTradeProb = Math.max(
    ...Object.values(probabilities.corps_etat),
    ...Object.values(probabilities.acte)
  )
  const keepUnusable =
    unusableProb >= config.tau_inexp && maxTradeProb < (config.seuil_override ?? OVERRIDE_THRESHOLD)

  if (keepUnusable) {
    for (const head of HEADS) labels[head] = []
    labels.signaux = ['inexploitable']
  } else {
    labels.signaux = labels.signaux.filter((label) => label !== 'inexploitable')
  }

  // L3 — Asbestos coherence
  const acts = new Set(labels.acte)
  if (
    (acts.size === 1 && (acts.has('diagnostic') || acts.has('fourniture'))) ||
    (acts.has('desamiantage') && !acts.has('intervention') && !acts.has('mise_en_securite'))
  ) {
    labels.signaux = labels.signaux.filter((label) => label !== 'risque_amiante_invasif')
  }

  // L4 — Deterministic CARL projection
  return buildResult(labels, taxonomy.pont_carl)
}

/**
 * Truncates to `maxTokens` while preserving `<eos>` at the final slot (parity with
 * HuggingFace `PreTrainedTokenizerFast(truncation=True, max_length=2048)`), then pads
 * to a multiple of 8 >= 8 (matching ONNX export `Dim("seq", min=8, max=2048)`).
 */
export function padTokens(
  ids: readonly number[],
  padId: number,
  maxTokens: number = DEFAULT_MAX_TOKENS,
  eosId?: number
): { inputIds: BigInt64Array; attentionMask: BigInt64Array } {
  const trimmed =
    ids.length > maxTokens
      ? eosId !== undefined
        ? [...ids.slice(0, maxTokens - 1), eosId]
        : ids.slice(0, maxTokens)
      : ids
  const paddedLength = Math.min(maxTokens, Math.max(8, Math.ceil(trimmed.length / 8) * 8))
  const inputIds = new BigInt64Array(paddedLength)
  const attentionMask = new BigInt64Array(paddedLength)
  inputIds.fill(BigInt(padId))
  for (let index = 0; index < trimmed.length; index += 1) {
    inputIds[index] = BigInt(trimmed[index] ?? padId)
    attentionMask[index] = 1n
  }
  return { inputIds, attentionMask }
}
