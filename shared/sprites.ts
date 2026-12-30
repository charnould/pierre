export type PixelSprite = {
  palette: Readonly<Record<string, string>>
  rows: readonly string[]
}

const GRID_SIZE = 16
const CANVAS_SIZE = 512
const CANONICAL_EYE_INK = '#111827'
const HEX_COLOR_RE = /^#[0-9A-F]{6}$/

export const PIERRE_SPRITE: PixelSprite = {
  palette: {
    '0': '#52F2A8',
    '1': '#18C785',
    '2': '#1A5CFF',
    '3': '#102A78',
    '4': '#47D6FF',
    '5': '#FFE66D',
    '6': '#FF7D54',
    '7': '#FF2E63',
    '8': '#111827',
    '9': '#9E113A'
  },
  rows: [
    '....00000.......',
    '..00011100......',
    '.0011222200.....',
    '.01222222203....',
    '012233332233....',
    '012333333233....',
    '012344333233....',
    '322333433553..66',
    '.33344435567..66',
    '..33335578777766',
    '...3335577777776',
    '....33557777777.',
    '.....3666777779.',
    '......66779999..',
    '......667.9..9..',
    '......99..9..9..'
  ]
}

export const OTTO_SPRITE: PixelSprite = {
  palette: {
    L: '#C4FF3D',
    G: '#2AE07F',
    P: '#FF3370',
    Y: '#FFE64D',
    T: '#0E97B8',
    E: '#111827',
    B: '#1B3AA8',
    O: '#FF7D3B'
  },
  rows: [
    '.........LLL....',
    '........LLGGL...',
    '.......LLGGGL...',
    '....LLLGGGGGG...',
    '..LLGGGPGGGPYYG.',
    '.LGGTTTPTTTPYYYG',
    '.GTTTTTPTTTPYEYG',
    'LGTTTTTPTTTPYYTT',
    'GTTBBBTTTTTTTTTT',
    'TTBBBBBBBBBBBBT.',
    'TBB...BBBBBBBB..',
    'TB.BB..BBBBBB...',
    'BB.BB...B...B...',
    'BBBBB...B...B...',
    '.BBB...BB..BB...',
    '.......OO..OO...'
  ]
}

const CARL_SPRITE: PixelSprite = {
  palette: {
    C: '#5CE1FF',
    O: '#FF7F32',
    R: '#F02E38',
    M: '#C41D30',
    D: '#8F1228',
    Y: '#FFE042',
    E: '#111827'
  },
  rows: [
    '.CC........OO...',
    '...CC.....OORO..',
    '.....CC..OORROO.',
    '.......C.ORRRYOO',
    '........COR.....',
    '.....OOOOOR..OOO',
    '...OORRRROERRRRO',
    '..ORRMORRRRMRRRO',
    '.ORRMRRMRRRRRRO.',
    'ORRMDRRMRRRRM...',
    'DRRMDDRRMMMMD...',
    'DDMD..DDDDDD....',
    '.DD...D..D..D...',
    '......D..D..D...',
    '.....D...D...D..',
    '.....DD..DD..DD.'
  ]
}

const PEPIN_SPRITE: PixelSprite = {
  palette: {
    H: '#FF99C8',
    M: '#FF3B8D',
    P: '#FFD1E6',
    S: '#C4165E',
    E: '#111827',
    B: '#FFD13B',
    N: '#16358C',
    L: '#FFA62B',
    O: '#D96B16'
  },
  rows: [
    '..........HHH...',
    '.........HMEMBB.',
    '.........HM..BNN',
    '........HM.....N',
    '........HM......',
    '.........HM.....',
    '...HHHH..HMM....',
    '..HHMMHHHMMMS...',
    '.HHMPPMMMMMMS...',
    'HHMPPPMMMMSS....',
    '.HMSSSSSSSM.....',
    '......L..L......',
    '......L...L.....',
    '......L.OL......',
    '......L.........',
    '.....LLO........'
  ]
}

const MORSE_SPRITE: PixelSprite = {
  palette: {
    C: '#5CE1FF',
    A: '#1D9BF0',
    B: '#1B4FD8',
    D: '#14328C',
    E: '#111827',
    W: '#FFD166',
    M: '#E68A1E',
    N: '#B86214',
    T: '#F2DFA8',
    V: '#C29B52'
  },
  rows: [
    '.........CCC....',
    '........CAACC...',
    '........CAAEA...',
    '......CCAAABWW..',
    '....CCAAABBWWWW.',
    '...CCAAABBBWWMWW',
    '..CCAAABBBBMWMNM',
    '..CAABBBBBBBT.T.',
    '.CCABBBBBBBBT.T.',
    '.CABBBBBABBDT.T.',
    '.CBBBBBBAABDT.T.',
    '.CBBBBBBABBDV.V.',
    'CCDBBBBBBBDD....',
    'CCDDDDDBBBDDD...',
    '.DDDDDDDDDDDDD..',
    '.DDD....DDDDDD..'
  ]
}

export const BRAND_SPRITES: Readonly<Record<string, PixelSprite>> = {
  pierre: PIERRE_SPRITE,
  otto: OTTO_SPRITE,
  carl: CARL_SPRITE,
  pepin: PEPIN_SPRITE,
  morse: MORSE_SPRITE
}

export function validateSprite(name: string, sprite: PixelSprite): void {
  if (sprite.rows.length !== GRID_SIZE) {
    throw new Error(`${name}: expected ${GRID_SIZE} rows, got ${sprite.rows.length}`)
  }
  const usedKeys = new Set<string>()
  let minX = GRID_SIZE
  let maxX = 0
  let minY = GRID_SIZE
  let maxY = 0
  let hasEyeInk = false

  for (const [key, fill] of Object.entries(sprite.palette)) {
    if (key.length !== 1 || key === '.') {
      throw new Error(`${name}: invalid palette key "${key}"`)
    }
    if (!HEX_COLOR_RE.test(fill)) {
      throw new Error(`${name}: invalid hex color "${fill}" for key "${key}"`)
    }
  }

  for (let y = 0; y < GRID_SIZE; y++) {
    const row = sprite.rows[y] ?? ''
    if (row.length !== GRID_SIZE) {
      throw new Error(`${name}: row ${y} must be ${GRID_SIZE} chars, got ${row.length}`)
    }
    for (let x = 0; x < GRID_SIZE; x++) {
      const code = row[x] ?? '.'
      if (code === '.') continue
      const fill = sprite.palette[code]
      if (!fill) {
        throw new Error(`${name}: unknown palette key "${code}" at (${x}, ${y})`)
      }
      usedKeys.add(code)
      if (fill === CANONICAL_EYE_INK) hasEyeInk = true
      if (x < minX) minX = x
      if (x + 1 > maxX) maxX = x + 1
      if (y < minY) minY = y
      if (y + 1 > maxY) maxY = y + 1
    }
  }

  for (const key of Object.keys(sprite.palette)) {
    if (!usedKeys.has(key)) {
      throw new Error(`${name}: unused palette key "${key}"`)
    }
  }
  if (minX !== 0 || maxX !== GRID_SIZE || minY !== 0 || maxY !== GRID_SIZE) {
    throw new Error(
      `${name}: bounding box must be exact full-bleed 16x16 ([0..16)x[0..16)), got [${minX}..${maxX})x[${minY}..${maxY})`
    )
  }
  if (!hasEyeInk) {
    throw new Error(`${name}: missing canonical eye ink ${CANONICAL_EYE_INK}`)
  }
}

export function renderSpriteSvg(sprite: PixelSprite): string {
  const segmentsByFill = new Map<string, string[]>()

  for (let y = 0; y < sprite.rows.length; y++) {
    const row = sprite.rows[y] ?? ''
    let x = 0
    while (x < row.length) {
      const code = row[x] ?? '.'
      if (code === '.') {
        x++
        continue
      }
      let endX = x + 1
      while (endX < row.length && row[endX] === code) endX++
      const fill = sprite.palette[code]
      if (fill) {
        let segments = segmentsByFill.get(fill)
        if (!segments) {
          segments = []
          segmentsByFill.set(fill, segments)
        }
        segments.push(`M${x} ${y}h${endX - x}v1H${x}z`)
      }
      x = endX
    }
  }

  const paths = [...segmentsByFill.entries()].map(
    ([fill, segments]) => `  <path fill="${fill}" d="${segments.join('')}" />`
  )
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS_SIZE}" height="${CANVAS_SIZE}" viewBox="0 0 ${GRID_SIZE} ${GRID_SIZE}" fill="none" shape-rendering="crispEdges">\n${paths.join('\n')}\n</svg>\n`
}
