const SVG_NS = 'http://www.w3.org/2000/svg'
const CYCLE_MS = 9600
const HOVER_PHASES = [0.11, 0.38, 0.56, 0.84] as const
const RAW_COLORS = [
  'var(--cm-amber)',
  'var(--cm-rose)',
  'var(--cm-gold)',
  'var(--cm-amber)'
] as const
const RAW_TARGETS = [0, 0, 1, 2] as const

let plateSequence = 0

type Point = readonly [x: number, y: number]

type EdgeRel = {
  l: number
  r: number
  t: number
  b: number
  cy: number
}

type SourcePort = {
  ring: SVGCircleElement
  pin: SVGCircleElement
}

type PlasmaTrace = {
  points: readonly Point[]
  len: number
  seg: number
  startColor: string
  endColor: string
  glowPath: SVGPathElement
  bloomPath: SVGPathElement
  flowPath: SVGPathElement
  spark: SVGCircleElement
  sparkTrail: SVGCircleElement
  portA: SourcePort | null
  portB: SVGPolygonElement | null
  dockRing: SVGCircleElement | null
}

type PrismNode = {
  x: number
  y: number
  color: string
  frame: SVGPolygonElement
  core: SVGPolygonElement
  ringInner: SVGPolygonElement
  ringOuter: SVGCircleElement
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

function clampRange(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

function easeInOut(t: number): number {
  const x = clamp01(t)
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
  return node
}

function edgeRel(el: Element, base: DOMRect): EdgeRel {
  const r = el.getBoundingClientRect()
  return {
    l: r.left - base.left,
    r: r.right - base.left,
    t: r.top - base.top,
    b: r.bottom - base.top,
    cy: r.top - base.top + r.height / 2
  }
}

function snapPoints(raw: readonly Point[]): readonly Point[] {
  return raw.map(([x, y]) => [Math.round(x) + 0.5, Math.round(y) + 0.5] as const)
}

/** Chanfreine les coudes à 90° en biseaux 45° façon fibre optique / carte RF. */
function chamferPoints(points: readonly Point[], bevel = 7): readonly Point[] {
  if (points.length < 3) return points
  const out: Point[] = []
  const first = points[0]
  if (first) out.push(first)
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]
    const curr = points[i]
    const next = points[i + 1]
    if (!prev || !curr || !next) continue
    const len1 = Math.hypot(curr[0] - prev[0], curr[1] - prev[1])
    const len2 = Math.hypot(next[0] - curr[0], next[1] - curr[1])
    const b = Math.min(bevel, len1 * 0.36, len2 * 0.36)
    if (b < 2) {
      out.push(curr)
      continue
    }
    out.push([
      curr[0] - ((curr[0] - prev[0]) / len1) * b,
      curr[1] - ((curr[1] - prev[1]) / len1) * b
    ])
    out.push([
      curr[0] + ((next[0] - curr[0]) / len2) * b,
      curr[1] + ((next[1] - curr[1]) / len2) * b
    ])
  }
  const last = points[points.length - 1]
  if (last) out.push(last)
  return out
}

function diamondPoints(cx: number, cy: number, radius: number): string {
  return `${cx.toFixed(1)},${(cy - radius).toFixed(1)} ${(cx + radius).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + radius).toFixed(1)} ${(cx - radius).toFixed(1)},${cy.toFixed(1)}`
}

function pathLength(points: readonly Point[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]
    const curr = points[i]
    if (!prev || !curr) continue
    total += Math.hypot(curr[0] - prev[0], curr[1] - prev[1])
  }
  return Math.max(1, total)
}

function pointAlong(points: readonly Point[], distance: number): Point {
  const first = points[0] ?? ([0, 0] as const)
  if (distance <= 0 || points.length < 2) return first
  let remaining = distance
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]
    const curr = points[i]
    if (!prev || !curr) continue
    const segLen = Math.hypot(curr[0] - prev[0], curr[1] - prev[1])
    if (remaining <= segLen || i === points.length - 1) {
      const ratio = segLen > 0 ? clamp01(remaining / segLen) : 0
      return [prev[0] + (curr[0] - prev[0]) * ratio, prev[1] + (curr[1] - prev[1]) * ratio] as const
    }
    remaining -= segLen
  }
  return points[points.length - 1] ?? first
}

function makeBlurFilter(id: string, stdDeviation: number, padPct: number): SVGFilterElement {
  const filter = svgEl('filter', {
    id,
    x: `-${padPct}%`,
    y: `-${padPct}%`,
    width: `${100 + padPct * 2}%`,
    height: `${100 + padPct * 2}%`
  })
  filter.append(svgEl('feGaussianBlur', { stdDeviation, result: 'blur' }))
  const merge = svgEl('feMerge')
  merge.append(svgEl('feMergeNode', { in: 'blur' }), svgEl('feMergeNode', { in: 'SourceGraphic' }))
  filter.append(merge)
  return filter
}

function makeLinearGrad(
  id: string,
  x1: number,
  x2: number,
  stops: ReadonlyArray<readonly [offset: string, color: string]>
): SVGLinearGradientElement {
  const grad = svgEl('linearGradient', {
    id,
    gradientUnits: 'userSpaceOnUse',
    x1: Math.round(x1),
    y1: 0,
    x2: Math.round(x2),
    y2: 0
  })
  for (const [offset, color] of stops) {
    grad.append(svgEl('stop', { offset, 'stop-color': color }))
  }
  return grad
}

function steppedLink(x1: number, y1: number, x2: number, y2: number): readonly Point[] {
  if (Math.abs(y1 - y2) <= 6) {
    const y = (y1 + y2) / 2
    return [
      [x1, y],
      [x2, y]
    ]
  }
  const xm = (x1 + x2) / 2
  return [
    [x1, y1],
    [xm, y1],
    [xm, y2],
    [x2, y2]
  ]
}

function initCoreModelsPlasma(root: HTMLElement) {
  const stageEl = root.querySelector<HTMLElement>('[data-cm-stage]')
  const svgRef = root.querySelector<SVGSVGElement>('[data-cm-rails]')
  const rawBox = root.querySelector<HTMLElement>('[data-cm-raw-box]')
  const outBox = root.querySelector<HTMLElement>('[data-cm-out-box]')

  if (!stageEl || !svgRef || !rawBox || !outBox) return
  const stage = stageEl
  const svg = svgRef
  const rawCard = rawBox
  const outCard = outBox

  const seq = ++plateSequence
  const glowFilterId = `cm-glow-${seq}`
  const sparkFilterId = `cm-spark-${seq}`
  const gradModelId = `cm-grad-model-${seq}`
  const gradForkId = `cm-grad-fork-${seq}`

  const cols = Array.from(root.querySelectorAll<HTMLElement>('[data-cm-col]'))
  const files = Array.from(root.querySelectorAll<HTMLElement>('[data-cm-file]'))
  const models = Array.from(root.querySelectorAll<HTMLElement>('[data-cm-model]'))
  const groups = Array.from(root.querySelectorAll<HTMLElement>('[data-cm-group]'))
  const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-cm-row]'))
  const dests = Array.from(root.querySelectorAll<HTMLElement>('[data-cm-dest]'))

  const traces = new Map<string, PlasmaTrace>()
  let forkNode: PrismNode | null = null
  const reducedMedia = window.matchMedia('(prefers-reduced-motion: reduce)')
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)')

  function addTrace(
    id: string,
    rawPoints: readonly Point[],
    strokeRef: string,
    endColor: string,
    opts: { portA?: boolean; portB?: boolean; startColor?: string } = {}
  ) {
    const points = chamferPoints(snapPoints(rawPoints), 7)
    const d = points
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`)
      .join(' ')
    const len = pathLength(points)
    const seg = Math.max(20, Math.min(78, len * 0.48))
    const start = points[0] ?? ([0, 0] as const)
    const end = points[points.length - 1] ?? ([0, 0] as const)

    const basePath = svgEl('path', { d, class: 'cm-rail-base' })
    const glowPath = svgEl('path', { d, stroke: strokeRef, class: 'cm-rail-glow' })
    const bloomPath = svgEl('path', {
      d,
      stroke: strokeRef,
      filter: `url(#${glowFilterId})`,
      class: 'cm-rail-bloom'
    })
    const flowPath = svgEl('path', { d, stroke: strokeRef, class: 'cm-rail-flow' })

    const dash = `${seg.toFixed(1)} ${(len + seg * 2).toFixed(1)}`
    bloomPath.style.strokeDasharray = dash
    bloomPath.style.strokeDashoffset = seg.toFixed(1)
    flowPath.style.strokeDasharray = dash
    flowPath.style.strokeDashoffset = seg.toFixed(1)
    svg.append(basePath, glowPath, bloomPath, flowPath)

    let portA: SourcePort | null = null
    if (opts.portA !== false) {
      const cx = start[0].toFixed(1)
      const cy = start[1].toFixed(1)
      const ring = svgEl('circle', { cx, cy, r: 3.4, class: 'cm-port-ring' })
      const pin = svgEl('circle', { cx, cy, r: 1.4, class: 'cm-port-pin' })
      svg.append(ring, pin)
      portA = { ring, pin }
    }

    let portB: SVGPolygonElement | null = null
    let dockRing: SVGCircleElement | null = null
    if (opts.portB !== false) {
      const [px, py] = end
      portB = svgEl('polygon', {
        points: `${(px - 6.2).toFixed(1)},${(py - 3.4).toFixed(1)} ${(px + 0.6).toFixed(1)},${py.toFixed(1)} ${(px - 6.2).toFixed(1)},${(py + 3.4).toFixed(1)}`,
        class: 'cm-port-tip'
      })
      dockRing = svgEl('circle', {
        cx: px.toFixed(1),
        cy: py.toFixed(1),
        r: 4,
        stroke: endColor,
        class: 'cm-dock-ring'
      })
      svg.append(portB, dockRing)
    }

    const sparkTrail = svgEl('circle', {
      cx: start[0].toFixed(1),
      cy: start[1].toFixed(1),
      r: 1.3,
      filter: `url(#${sparkFilterId})`,
      class: 'cm-spark-trail'
    })
    const spark = svgEl('circle', {
      cx: start[0].toFixed(1),
      cy: start[1].toFixed(1),
      r: 2.3,
      filter: `url(#${sparkFilterId})`,
      class: 'cm-spark'
    })
    svg.append(sparkTrail, spark)

    traces.set(id, {
      points,
      len,
      seg,
      startColor: opts.startColor ?? endColor,
      endColor,
      glowPath,
      bloomPath,
      flowPath,
      spark,
      sparkTrail,
      portA,
      portB,
      dockRing
    })
  }

  function buildRails() {
    svg.replaceChildren()
    traces.clear()
    forkNode = null
    if (getComputedStyle(svg).display === 'none') return

    const [m0, m1, m2] = models
    const [g0, g1, g2] = groups
    const [d0, d1, d2] = dests
    if (!m0 || !m1 || !m2 || !g0 || !g1 || !g2 || !d0 || !d1 || !d2) return

    const base = stage.getBoundingClientRect()
    const rRaw = edgeRel(rawCard, base)
    const rModels = [edgeRel(m0, base), edgeRel(m1, base), edgeRel(m2, base)] as const
    const rOut = edgeRel(outCard, base)
    const rGroups = [edgeRel(g0, base), edgeRel(g1, base), edgeRel(g2, base)] as const
    const rD0 = edgeRel(d0, base)
    const rD1 = edgeRel(d1, base)
    const rD2 = edgeRel(d2, base)
    const xFork = (rOut.r + rD0.l) / 2

    const defs = svgEl('defs')
    defs.append(
      makeBlurFilter(glowFilterId, 3.8, 80),
      makeBlurFilter(sparkFilterId, 2.8, 200),
      makeLinearGrad(gradModelId, rModels[0].r, rOut.l, [
        ['0%', '#00f0ff'],
        ['100%', '#b478ff']
      ]),
      makeLinearGrad(gradForkId, rOut.r, xFork, [
        ['0%', '#b478ff'],
        ['100%', '#ff3d7f']
      ])
    )
    svg.append(defs)

    // 1. Entrées brutes -> Core Models · CPU (2 fibres -> CARL, 1 -> PÉPIN, 1 -> MORSE)
    files.forEach((file, i) => {
      const targetIdx = RAW_TARGETS[i] ?? 0
      const target = rModels[targetIdx]
      if (!target) return
      const fy = edgeRel(file, base).cy
      const ty = clampRange(fy, target.t + 10, target.b - 10)
      const col = RAW_COLORS[i] ?? 'var(--cm-amber)'
      addTrace(`raw-${i}`, steppedLink(rRaw.r, fy, target.l, ty), col, col)
    })

    // 2. Core Models · CPU -> Signaux structurés (3 fibres cyan -> ultraviolet)
    rModels.forEach((rm, i) => {
      const rg = rGroups[i]
      if (!rg) return
      addTrace(
        `model-${i}`,
        steppedLink(rm.r, rm.cy, rOut.l, rg.cy),
        `url(#${gradModelId})`,
        'var(--cm-violet)',
        { startColor: 'var(--cm-cyan)' }
      )
    })

    // 3. Signaux structurés -> prisme ◇ -> 3 destinataires
    addTrace(
      'out-fork',
      [
        [rOut.r, rD1.cy],
        [xFork, rD1.cy]
      ],
      `url(#${gradForkId})`,
      'var(--cm-coral)',
      { portB: false, startColor: 'var(--cm-violet)' }
    )
    addTrace(
      'to-pierre',
      [
        [xFork, rD1.cy],
        [xFork, rD0.cy],
        [rD0.l, rD0.cy]
      ],
      'var(--cm-coral)',
      'var(--cm-coral)',
      { portA: false }
    )
    addTrace(
      'to-sql',
      [
        [xFork, rD1.cy],
        [rD1.l, rD1.cy]
      ],
      'var(--cm-sky)',
      'var(--cm-sky)',
      { portA: false }
    )
    addTrace(
      'to-open',
      [
        [xFork, rD1.cy],
        [xFork, rD2.cy],
        [rD2.l, rD2.cy]
      ],
      'var(--cm-solar)',
      'var(--cm-solar)',
      { portA: false }
    )

    const fx = Math.round(xFork) + 0.5
    const fy = Math.round(rD1.cy) + 0.5
    const frame = svgEl('polygon', { points: diamondPoints(fx, fy, 7.2), class: 'cm-node-frame' })
    const core = svgEl('polygon', { points: diamondPoints(fx, fy, 2.8), class: 'cm-node-core' })
    const ringInner = svgEl('polygon', {
      points: diamondPoints(fx, fy, 8),
      stroke: '#ffffff',
      class: 'cm-dock-ring'
    })
    const ringOuter = svgEl('circle', {
      cx: fx.toFixed(1),
      cy: fy.toFixed(1),
      r: 9,
      stroke: 'var(--cm-coral)',
      class: 'cm-dock-ring'
    })
    svg.append(frame, core, ringInner, ringOuter)
    forkNode = { x: fx, y: fy, color: 'var(--cm-coral)', frame, core, ringInner, ringOuter }
  }

  function setTrace(id: string, glowOpacity: number, flowT: number) {
    const tr = traces.get(id)
    if (!tr) return
    const op = clamp01(glowOpacity)
    tr.glowPath.style.opacity = op.toFixed(2)
    const hot = op > 0.3
    if (tr.portA) {
      tr.portA.ring.style.stroke = hot ? tr.startColor : 'var(--cm-line-strong)'
      tr.portA.pin.style.fill = hot ? '#ffffff' : 'var(--cm-line-strong)'
    }
    if (tr.portB) tr.portB.style.fill = hot ? tr.endColor : 'var(--cm-line-strong)'

    if (flowT > 0 && flowT < 1 && !reducedMedia.matches) {
      const eased = easeInOut(flowT)
      const offset = (tr.seg - eased * (tr.len + tr.seg)).toFixed(1)
      const env = Math.sin(clamp01(flowT) * Math.PI)

      tr.bloomPath.style.strokeDashoffset = offset
      tr.bloomPath.style.opacity = Math.min(0.96, env * 1.4).toFixed(2)
      tr.flowPath.style.strokeDashoffset = offset
      tr.flowPath.style.opacity = Math.min(1, env * 1.9).toFixed(2)

      const headDist = eased * tr.len
      const [sx, sy] = pointAlong(tr.points, headDist)
      tr.spark.setAttribute('cx', sx.toFixed(1))
      tr.spark.setAttribute('cy', sy.toFixed(1))
      tr.spark.style.opacity = Math.min(1, env * 2).toFixed(2)

      const trailDist = headDist - Math.min(12, tr.len * 0.25)
      if (trailDist > 0) {
        const [tx, ty] = pointAlong(tr.points, trailDist)
        tr.sparkTrail.setAttribute('cx', tx.toFixed(1))
        tr.sparkTrail.setAttribute('cy', ty.toFixed(1))
        tr.sparkTrail.style.opacity = Math.min(0.85, env * 1.3).toFixed(2)
      } else {
        tr.sparkTrail.style.opacity = '0'
      }

      if (tr.dockRing) {
        if (flowT > 0.74) {
          const dp = (flowT - 0.74) / 0.26
          tr.dockRing.setAttribute('r', (3.5 + dp * 9).toFixed(1))
          tr.dockRing.style.opacity = ((1 - dp) * 0.95).toFixed(2)
        } else {
          tr.dockRing.style.opacity = '0'
        }
      }
    } else {
      tr.bloomPath.style.opacity = '0'
      tr.flowPath.style.opacity = '0'
      tr.spark.style.opacity = '0'
      tr.sparkTrail.style.opacity = '0'
      if (tr.dockRing) tr.dockRing.style.opacity = '0'
    }
  }

  function setPrism(active: boolean, pulseT: number) {
    if (!forkNode) return
    forkNode.frame.style.stroke = active ? forkNode.color : 'var(--cm-line-strong)'
    forkNode.core.style.fill = active ? '#ffffff' : 'var(--cm-line-strong)'
    if (pulseT > 0 && pulseT < 1 && !reducedMedia.matches) {
      forkNode.ringInner.setAttribute(
        'points',
        diamondPoints(forkNode.x, forkNode.y, 7.5 + pulseT * 9)
      )
      forkNode.ringInner.style.opacity = ((1 - pulseT) * 0.95).toFixed(2)
      const outerT = clamp01((pulseT - 0.12) / 0.88)
      forkNode.ringOuter.setAttribute('r', (8.5 + outerT * 12).toFixed(1))
      forkNode.ringOuter.style.opacity = ((1 - outerT) * 0.85).toFixed(2)
    } else {
      forkNode.ringInner.style.opacity = '0'
      forkNode.ringOuter.style.opacity = '0'
    }
  }

  let totalElapsed = 0
  let hoveredCol: number | null = null
  let inView = true
  let lastTs: number | null = null
  let raf = 0
  let resizeRaf = 0

  function renderReduced() {
    rawCard.classList.remove('is-hot')
    files.forEach((f) => f.classList.remove('is-fire'))
    models.forEach((m) => m.classList.remove('is-hot'))
    outCard.classList.remove('is-hot')
    rows.forEach((r) => r.classList.remove('is-lit'))
    dests.forEach((d) => d.classList.add('is-on'))
    for (const id of traces.keys()) setTrace(id, 0.58, -1)
    setPrism(true, -1)
  }

  function renderAt(u: number) {
    if (reducedMedia.matches) {
      renderReduced()
      return
    }

    // Col 1 : Entrées brutes -> Core Models · CPU
    rawCard.classList.toggle('is-hot', u < 0.28)
    files.forEach((f, i) => {
      const t = (u - i * 0.032) / 0.15
      const active = t > 0 && t < 1
      f.classList.toggle('is-fire', active)
      setTrace(`raw-${i}`, active ? 0.96 : u >= 0.24 ? 0.26 : 0.12, t)
    })

    // Col 2 : CARL, PÉPIN, MORSE -> Signaux structurés
    const modelWindows: ReadonlyArray<readonly [start: number, end: number, outStart: number]> = [
      [0.16, 0.44, 0.28],
      [0.24, 0.5, 0.35],
      [0.31, 0.56, 0.41]
    ]
    models.forEach((m, i) => {
      const win = modelWindows[i]
      if (!win) return
      const [start, end, outStart] = win
      m.classList.toggle('is-hot', u >= start && u < end)
      const outT = (u - outStart) / 0.15
      setTrace(`model-${i}`, outT > 0 && outT < 1 ? 0.98 : u >= outStart + 0.13 ? 0.36 : 0.14, outT)
    })

    // Col 3 : Signaux structurés
    outCard.classList.toggle('is-hot', u >= 0.36 && u < 0.72)
    rows.forEach((row, i) => {
      const start = 0.37 + i * 0.025
      row.classList.toggle('is-lit', u >= start && u <= start + 0.18)
    })

    // Col 4 : Prisme ◇ -> Destinataires
    const forkT = (u - 0.6) / 0.12
    const toPierreT = (u - 0.71) / 0.12
    const toSqlT = (u - 0.715) / 0.115
    const toOpenT = (u - 0.72) / 0.11
    const deliveryHot = u >= 0.64 && u < 0.96

    setTrace('out-fork', forkT > 0 && forkT < 1 ? 1 : deliveryHot ? 0.54 : 0.18, forkT)
    setPrism(u >= 0.7 && u < 0.96, (u - 0.71) / 0.09)
    setTrace('to-pierre', toPierreT > 0 && toPierreT < 1 ? 1 : deliveryHot ? 0.54 : 0.18, toPierreT)
    setTrace('to-sql', toSqlT > 0 && toSqlT < 1 ? 1 : deliveryHot ? 0.5 : 0.18, toSqlT)
    setTrace('to-open', toOpenT > 0 && toOpenT < 1 ? 1 : deliveryHot ? 0.5 : 0.18, toOpenT)

    dests.forEach((d, i) => {
      d.classList.toggle('is-on', u >= 0.77 + i * 0.015 && u < 0.96)
    })
  }

  function tick(ts: number) {
    if (lastTs !== null && inView && hoveredCol === null && !reducedMedia.matches) {
      totalElapsed += Math.min(50, ts - lastTs)
    }
    lastTs = ts
    const cycleU = (totalElapsed % CYCLE_MS) / CYCLE_MS
    renderAt(hoveredCol !== null ? (HOVER_PHASES[hoveredCol] ?? cycleU) : cycleU)
    raf = requestAnimationFrame(tick)
  }

  function scheduleBuild() {
    cancelAnimationFrame(resizeRaf)
    resizeRaf = requestAnimationFrame(() => {
      buildRails()
      renderAt((totalElapsed % CYCLE_MS) / CYCLE_MS)
    })
  }

  cols.forEach((col, idx) => {
    col.addEventListener('mouseenter', () => {
      if (finePointer.matches) hoveredCol = idx
    })
    col.addEventListener('mouseleave', () => {
      if (hoveredCol === idx) hoveredCol = null
    })
  })

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) lastTs = null
  })

  reducedMedia.addEventListener('change', () => {
    if (reducedMedia.matches) {
      cancelAnimationFrame(raf)
      raf = 0
      renderReduced()
    } else if (!raf) {
      lastTs = null
      raf = requestAnimationFrame(tick)
    }
  })

  new ResizeObserver(scheduleBuild).observe(stage)
  new IntersectionObserver(
    (entries) => {
      inView = entries[0]?.isIntersecting ?? true
      if (!inView) lastTs = null
    },
    { threshold: 0.04 }
  ).observe(stage)

  buildRails()
  if (reducedMedia.matches) {
    renderReduced()
  } else {
    renderAt(0)
    raf = requestAnimationFrame(tick)
  }
  void document.fonts?.ready.then(scheduleBuild)
}

for (const el of document.querySelectorAll<HTMLElement>('[data-core-models-plasma]')) {
  initCoreModelsPlasma(el)
}
