export type NormalizationMode = 'N0' | 'N1' | 'N2'

export type FffdTableRaw = {
  regles: Array<{ de: string; vers: string }>
  mots: Array<{ de: string; vers: string }>
}

export type PreparedFffdTable = {
  regles: Array<{ de: string; dePlie: string; vers: string }>
  mots: Map<string, string>
}

export function prepareFffdTable(raw: FffdTableRaw): PreparedFffdTable {
  const regles = [...raw.regles]
    .toSorted((a, b) => b.de.length - a.de.length)
    .map((regle) => ({
      de: regle.de,
      dePlie: foldCase(regle.de),
      vers: regle.vers
    }))
  const mots = new Map(raw.mots.map((entry) => [entry.de, entry.vers]))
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
const DASHES: Record<string, string> = { '—': '-', '–': '-', '−': '-' }
const APOSTROPHES: Record<string, string> = {
  '’': "'",
  '‘': "'",
  '‛': "'",
  '´': "'"
}
const PREFIXES = ['lorsqu', 'jusqu', 'qu', 'c', 'd', 'j', 'l', 'm', 'n', 's', 't']
const UNITS = ['For', 'ENS', 'ML', 'M2', 'M3', 'U', 'H']
const HONORIFICS = ['Monsieur', 'Madame', 'Mlle', 'Mme', 'Mr', 'M.']
const EDGE_CHARS = new Set('.,;:!?·*•|/\\-–—~^"\'«»_')
const EMAIL_LOCAL = new Set('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._%+-')
const EMAIL_DOM = new Set('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.-')

function toLowerChar(caractere: string): string {
  const repli = caractere.toLowerCase()
  return repli.length === 1 ? repli : caractere
}

function foldCase(texte: string): string {
  return Array.from(texte, toLowerChar).join('')
}

function isLetter(caractere: string): boolean {
  return /\p{L}/u.test(caractere)
}

function isWordChar(caractere: string): boolean {
  return caractere === '_' || /\p{L}|\p{N}/u.test(caractere)
}

function isElisionLetter(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 0xc0 && code <= 0xff)
}

function isAlnumOrSpec(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 0xc0 && code <= 0xff)
  )
}

function isAlpha(caractere: string): boolean {
  return /\p{L}/u.test(caractere)
}

function isUpper(caractere: string): boolean {
  return caractere.toLowerCase() !== caractere && caractere.toUpperCase() === caractere
}

function isAsciiAlpha(caractere: string): boolean {
  return (caractere >= 'A' && caractere <= 'Z') || (caractere >= 'a' && caractere <= 'z')
}

function isAsciiAlnum(caractere: string): boolean {
  return isAsciiAlpha(caractere) || (caractere >= '0' && caractere <= '9')
}

function isDigit(caractere: string): boolean {
  return caractere >= '0' && caractere <= '9'
}

function isWhitespace(caractere: string): boolean {
  return /\s/u.test(caractere)
}

function isControl(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  return (
    code <= 0x08 ||
    code === 0x0b ||
    code === 0x0c ||
    (code >= 0x0e && code <= 0x1f) ||
    (code >= 0x7f && code <= 0x9f)
  )
}

function isSeparator(caractere: string): boolean {
  return isWhitespace(caractere) || '-:•*+/|'.includes(caractere)
}

function matchCase(source: string, canonique: string): string {
  const lettres = Array.from(source).filter(isAlpha)
  if (lettres.length > 0 && lettres.every(isUpper)) return canonique.toUpperCase()
  for (const caractere of source) {
    if (!isAlpha(caractere)) continue
    return isUpper(caractere) ? canonique[0]!.toUpperCase() + canonique.slice(1) : canonique
  }
  return canonique
}

function replaceFolded(texte: string, sourcePliee: string, cible: string): string {
  const textePlie = foldCase(texte)
  if (!textePlie.includes(sourcePliee)) return texte
  const largeur = Array.from(sourcePliee).length
  const points = Array.from(texte)
  const plies = Array.from(textePlie)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (plies.slice(indice, indice + largeur).join('') === sourcePliee) {
      morceaux.push(matchCase(points.slice(indice, indice + largeur).join(''), cible))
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
    else if (!isControl(caractere)) sortie += caractere
  }
  if (!sortie.includes('¿')) return sortie
  return replaceFolded(sortie, "main-d'¿uvre", "main-d'oeuvre").replaceAll('¿', 'oe')
}

function normalizeElisions(texte: string): string {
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
      if (debut < 0 || foldCase(points.slice(debut, indice).join('')) !== prefixe) continue
      if (debut > 0 && isWordChar(points[debut - 1]!)) continue
      if (indice + 1 >= points.length || !isElisionLetter(points[indice + 1]!)) continue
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

function translateChars(texte: string, tableCaracteres: Record<string, string>): string {
  let sortie = ''
  for (const caractere of texte) sortie += tableCaracteres[caractere] ?? caractere
  return sortie
}

function s2(texte: string): string {
  return normalizeElisions(
    translateChars(translateChars(texte.normalize('NFKC'), DASHES), APOSTROPHES)
  )
}

function splitSegments(texte: string): string[] {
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

function trimSegment(segment: string): string {
  const points = Array.from(segment)
  let debut = 0
  const fin = points.length
  while (debut < fin && isSeparator(points[debut]!)) debut += 1
  let curseur = fin
  while (curseur > debut && isSeparator(points[curseur - 1]!)) curseur -= 1
  const queue = points.slice(curseur)
  if (
    queue.length &&
    queue.some((caractere) => caractere === '+') &&
    queue.every((caractere) => isWhitespace(caractere) || caractere === '+')
  ) {
    return points.slice(debut).join('')
  }
  return points.slice(debut, curseur).join('')
}

function isZeroQuantity(segment: string): boolean {
  const plie = foldCase(segment)
  if (!plie.includes('qt')) return false
  const points = Array.from(segment)
  const plies = Array.from(plie)
  let indice = 0
  while (true) {
    const depart = plies.slice(indice).join('').indexOf('qt')
    if (depart < 0) return false
    const position = indice + depart
    const precedent = position ? points[position - 1]! : ''
    if (!(position === 0 || !isWordChar(precedent) || precedent === '-')) {
      indice = position + 1
      continue
    }
    let curseur = position + 2
    if (curseur >= points.length || !'eé\ufffd'.includes(toLowerChar(points[curseur]!))) {
      indice = position + 1
      continue
    }
    curseur += 1
    while (curseur < points.length && isWhitespace(points[curseur]!)) curseur += 1
    if (curseur >= points.length || points[curseur] !== ':') {
      indice = position + 1
      continue
    }
    curseur += 1
    while (curseur < points.length && isWhitespace(points[curseur]!)) curseur += 1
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
    if (curseur >= points.length || isWhitespace(points[curseur]!)) return true
    indice = position + 1
  }
}

function stripArticlePrefix(segment: string): string {
  const plie = foldCase(segment)
  if (!plie.includes('art')) return segment
  const points = Array.from(segment)
  const plies = Array.from(plie)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (
      plies.slice(indice, indice + 3).join('') === 'art' &&
      (indice === 0 || !isWordChar(points[indice - 1]!))
    ) {
      let curseur = indice + 3
      while (curseur < points.length && isWhitespace(points[curseur]!)) curseur += 1
      if (curseur < points.length && points[curseur] === ':') {
        curseur += 1
        while (curseur < points.length && isWhitespace(points[curseur]!)) curseur += 1
        const debutCode = curseur
        while (
          curseur < points.length &&
          (isWordChar(points[curseur]!) || points[curseur] === '-')
        ) {
          if (
            isAlpha(points[curseur]!) &&
            !isAsciiAlpha(points[curseur]!) &&
            points[curseur] !== '-'
          ) {
            break
          }
          if (
            !isAsciiAlnum(points[curseur]!) &&
            points[curseur] !== '-' &&
            !/\p{N}/u.test(points[curseur]!)
          ) {
            break
          }
          curseur += 1
        }
        if (curseur > debutCode && (curseur >= points.length || !isWordChar(points[curseur]!))) {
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

function stripQuantity(segment: string): string {
  const plie = foldCase(segment)
  if (!plie.includes('qt')) return segment
  const points = Array.from(segment)
  const plies = Array.from(plie)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    let depart = indice
    if (points[indice] === '-') {
      depart = indice + 1
      while (depart < points.length && isWhitespace(points[depart]!)) depart += 1
    }
    if (plies.slice(depart, depart + 2).join('') === 'qt') {
      let curseur = depart + 2
      if (curseur < points.length && 'eé\ufffd'.includes(toLowerChar(points[curseur]!))) {
        curseur += 1
        while (curseur < points.length && isWhitespace(points[curseur]!)) curseur += 1
        if (curseur < points.length && points[curseur] === ':') {
          curseur += 1
          while (curseur < points.length && isWhitespace(points[curseur]!)) curseur += 1
          const debutNombre = curseur
          while (
            curseur < points.length &&
            (isDigit(points[curseur]!) || '.,'.includes(points[curseur]!))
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

function stripReferences(segment: string): string {
  const plie = foldCase(segment)
  if (!plie.includes('hp') && !plie.includes('de')) return segment
  const points = Array.from(segment)
  const plies = Array.from(plie)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (
      plies.slice(indice, indice + 2).join('') === 'hp' &&
      (indice === 0 || !isWordChar(points[indice - 1]!))
    ) {
      let curseur = indice + 2
      let chiffres = 0
      while (curseur < points.length && isDigit(points[curseur]!)) {
        curseur += 1
        chiffres += 1
      }
      if (chiffres >= 3) {
        while (curseur < points.length && isWhitespace(points[curseur]!)) curseur += 1
        if (plies.slice(curseur, curseur + 3).join('') === 'lot') {
          let apres = curseur + 3
          let lots = 0
          while (apres < points.length && isDigit(points[apres]!)) {
            apres += 1
            lots += 1
          }
          if (lots >= 1 && (apres >= points.length || !isWordChar(points[apres]!))) {
            indice = apres
            continue
          }
        }
      }
    }
    if (
      plies.slice(indice, indice + 2).join('') === 'de' &&
      (indice === 0 || !isWordChar(points[indice - 1]!))
    ) {
      let curseur = indice + 2
      let chiffres = 0
      while (curseur < points.length && isDigit(points[curseur]!)) {
        curseur += 1
        chiffres += 1
      }
      if (chiffres >= 5 && (curseur >= points.length || !isWordChar(points[curseur]!))) {
        indice = curseur
        continue
      }
    }
    morceaux.push(points[indice]!)
    indice += 1
  }
  return morceaux.join('')
}

function isUnitSuffix(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  return (
    (code >= 48 && code <= 57) ||
    (code >= 97 && code <= 122) ||
    (code >= 0xe0 && code <= 0xff) ||
    '²³)'.includes(caractere)
  )
}

function stripUnit(segment: string): string {
  const points = Array.from(segment)
  let fin = points.length
  while (fin > 0 && isWhitespace(points[fin - 1]!)) fin -= 1
  const corps = points.slice(0, fin).join('')
  for (const unite of UNITS) {
    if (
      corps.length > unite.length &&
      corps.endsWith(unite) &&
      isUnitSuffix(corps[corps.length - unite.length - 1]!)
    ) {
      return corps.slice(0, -unite.length) + points.slice(fin).join('')
    }
  }
  return segment
}

function stripEmail(segment: string): string {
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
        while (curseur < points.length && isAsciiAlpha(points[curseur]!)) {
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

function stripPhone(segment: string): string {
  if (!segment.includes('0') && !segment.includes('+33')) return segment
  const points = Array.from(segment)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    let curseur: number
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
        (isWhitespace(points[curseur]!) || '.-'.includes(points[curseur]!))
      ) {
        curseur += 1
      }
      if (
        curseur + 1 >= points.length ||
        !isDigit(points[curseur]!) ||
        !isDigit(points[curseur + 1]!)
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

function stripIban(segment: string): string {
  if (!segment.includes('FR')) return segment
  const points = Array.from(segment)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (
      points.slice(indice, indice + 2).join('') === 'FR' &&
      (indice === 0 || !isWordChar(points[indice - 1]!))
    ) {
      let curseur = indice + 2
      if (
        curseur + 1 < points.length &&
        isDigit(points[curseur]!) &&
        isDigit(points[curseur + 1]!)
      ) {
        curseur += 2
        let valide = true
        for (let bloc = 0; bloc < 5 && valide; bloc += 1) {
          if (curseur < points.length && points[curseur] === ' ') curseur += 1
          for (let position = 0; position < 4; position += 1) {
            if (curseur >= points.length || !isAsciiAlnum(points[curseur]!)) {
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
            if (reste >= points.length || !isAsciiAlnum(points[reste]!)) {
              valide = false
              break
            }
            reste += 1
          }
          if (valide && (reste >= points.length || !isWordChar(points[reste]!))) {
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

function isCapitalNameChar(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  const haut = caractere.toUpperCase()
  return (haut >= 'A' && haut <= 'Z') || (code >= 0xc0 && code <= 0x0178)
}

function isNameLetter(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0
  return isAsciiAlpha(caractere) || (code >= 0xc0 && code <= 0xff) || caractere === '-'
}

function stripHonorific(segment: string): string {
  if (!segment.includes('M')) return segment
  const points = Array.from(segment)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    let retire = false
    if (indice === 0 || !isWordChar(points[indice - 1]!)) {
      for (const civilite of HONORIFICS) {
        const taille = Array.from(civilite).length
        if (points.slice(indice, indice + taille).join('') !== civilite) continue
        let curseur = indice + taille
        if (curseur >= points.length || !isWhitespace(points[curseur]!)) continue
        while (curseur < points.length && isWhitespace(points[curseur]!)) curseur += 1
        if (curseur >= points.length || !isCapitalNameChar(points[curseur]!)) continue
        const debutNom = curseur
        curseur += 1
        while (curseur < points.length && isNameLetter(points[curseur]!)) curseur += 1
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

function stripApartment(segment: string): string {
  const plie = foldCase(segment)
  if (!plie.startsWith('appartemen')) return segment
  const points = Array.from(segment)
  let curseur = 'appartemen'.length
  while (curseur < points.length && isWhitespace(points[curseur]!)) curseur += 1
  if (curseur < points.length && points[curseur] === '-') {
    curseur += 1
    while (curseur < points.length && isWhitespace(points[curseur]!)) curseur += 1
    return `Appartement : ${points.slice(curseur).join('')}`
  }
  return segment
}

function stripNoise(segment: string): string {
  return stripApartment(
    stripHonorific(
      stripIban(
        stripPhone(
          stripEmail(stripUnit(stripReferences(stripQuantity(stripArticlePrefix(segment)))))
        )
      )
    )
  )
}

function applyFffdRules(texte: string, table: PreparedFffdTable): string {
  let sortie = texte
  for (const regle of table.regles) {
    if (!sortie.includes(FFFD)) break
    sortie = replaceFolded(sortie, regle.dePlie, regle.vers)
  }
  return sortie
}

function repairFffdBoundaries(texte: string): string {
  const points = Array.from(texte)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (
      indice + 2 < points.length &&
      'mM'.includes(points[indice]!) &&
      'mM'.includes(points[indice + 1]!) &&
      points[indice + 2] === FFFD &&
      (indice === 0 || !isLetter(points[indice - 1]!)) &&
      (indice + 3 >= points.length || !isLetter(points[indice + 3]!))
    ) {
      morceaux.push(isUpper(points[indice]!) && isUpper(points[indice + 1]!) ? 'MM²' : 'mm²')
      indice += 3
      continue
    }
    if (
      indice + 1 < points.length &&
      'mM'.includes(points[indice]!) &&
      points[indice + 1] === FFFD &&
      (indice === 0 || !isLetter(points[indice - 1]!)) &&
      (indice + 2 >= points.length || !isLetter(points[indice + 2]!))
    ) {
      morceaux.push(isUpper(points[indice]!) ? 'M²' : 'm²')
      indice += 2
      continue
    }
    if (
      indice + 1 < points.length &&
      'oO'.includes(points[indice]!) &&
      points[indice + 1] === FFFD &&
      (indice === 0 || !isLetter(points[indice - 1]!)) &&
      (indice + 2 >= points.length || !isLetter(points[indice + 2]!))
    ) {
      morceaux.push(isUpper(points[indice]!) ? 'OÙ' : 'où')
      indice += 2
      continue
    }
    if (
      points[indice] === FFFD &&
      (indice === 0 || isWhitespace(points[indice - 1]!)) &&
      (indice + 1 >= points.length || isWhitespace(points[indice + 1]!))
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

function applyFffdLexicon(texte: string, table: PreparedFffdTable): string {
  const points = Array.from(texte)
  const morceaux: string[] = []
  let indice = 0
  while (indice < points.length) {
    if (isLetter(points[indice]!) || points[indice] === FFFD) {
      let curseur = indice + 1
      while (curseur < points.length && (isLetter(points[curseur]!) || points[curseur] === FFFD)) {
        curseur += 1
      }
      const tige = points.slice(indice, curseur).join('')
      const canonique = tige.includes(FFFD) ? table.mots.get(foldCase(tige)) : undefined
      morceaux.push(canonique ? matchCase(tige, canonique) : tige)
      indice = curseur
      continue
    }
    morceaux.push(points[indice]!)
    indice += 1
  }
  return morceaux.join('')
}

function fallbackFffd(texte: string): string {
  const points = Array.from(texte)
  return points
    .map((caractere, indice) => {
      if (caractere !== FFFD) return caractere
      const precedent = indice ? points[indice - 1]! : ''
      const suivant = indice + 1 < points.length ? points[indice + 1]! : ''
      return isLetter(precedent) || isLetter(suivant) ? 'e' : ' '
    })
    .join('')
}

function repairFffd(texte: string, table: PreparedFffdTable): string {
  if (!texte.includes(FFFD)) return texte
  return fallbackFffd(
    applyFffdLexicon(repairFffdBoundaries(applyFffdRules(texte, table)), table)
  ).normalize('NFKC')
}

function s7(segment: string): string {
  let texte = ''
  let blanc = false
  for (const caractere of segment) {
    if (isWhitespace(caractere)) {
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
    while (debut < fin && EDGE_CHARS.has(points[debut]!)) debut += 1
    while (fin > debut && EDGE_CHARS.has(points[fin - 1]!)) fin -= 1
    const rogne = points.slice(debut, fin).join('').trim()
    if (rogne === texte) break
    texte = rogne
  }
  if (!Array.from(texte).some(isAlnumOrSpec)) return ''
  return texte
}

function finalizeSegment(segment: string, table: PreparedFffdTable): string {
  let courant = repairFffd(segment, table)
  while (true) {
    const suivant = s7(courant)
    const sansUnite = s7(stripUnit(suivant))
    if (sansUnite === suivant) return suivant
    courant = sansUnite
  }
}

function dedupeSegments(segments: string[]): string[] {
  const vus = new Set<string>()
  const gardes: string[] = []
  for (const segment of segments) {
    const cle = foldCase(segment).split(/\s+/u).filter(Boolean).join(' ')
    if (vus.has(cle)) continue
    vus.add(cle)
    gardes.push(segment)
  }
  return gardes
}

function projectMode(texte: string, mode: NormalizationMode): string {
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
  for (const segment of splitSegments(texte)) {
    const rogne = trimSegment(segment)
    if (!rogne.trim() || isZeroQuantity(rogne)) continue
    const nettoye = finalizeSegment(stripNoise(rogne), fffd)
    if (nettoye) prets.push(nettoye)
  }
  return projectMode(dedupeSegments(prets).join(' | '), mode)
}
