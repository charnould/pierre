const SVG_NS = 'http://www.w3.org/2000/svg'
const CYCLE_MS = 9600
const HOVER_PHASES = [0.11, 0.31, 0.62, 0.87] as const
const RAW_COLORS = ['var(--op-amber)', 'var(--op-rose)', 'var(--op-gold)'] as const

let plateSequence = 0

type Point = readonly [x: number, y: number]

type EdgeRel = {
  l: number
  r: number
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
  frame: SVGPolygonElement
  core: SVGPolygonElement
  ringInner: SVGPolygonElement
  ringOuter: SVGCircleElement
}

type VerticalDrop = {
  el: HTMLElement
  glow: HTMLElement | null
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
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

function renderDrop(
  drop: VerticalDrop | undefined,
  t: number,
  stayOn: boolean,
  fallbackHeight: number
) {
  if (!drop) return
  const active = t > 0 && t < 1
  drop.el.classList.toggle('is-on', active || stayOn)
  if (!drop.glow) return
  if (active) {
    const travel = Math.max(8, (drop.el.clientHeight || fallbackHeight) - 8)
    drop.glow.style.opacity = Math.sin(clamp01(t) * Math.PI).toFixed(2)
    drop.glow.style.transform = `translateY(${(easeInOut(t) * travel).toFixed(1)}px)`
  } else {
    drop.glow.style.opacity = '0'
  }
}

function initOttoPlasma(root: HTMLElement) {
  const stageEl = root.querySelector<HTMLElement>('[data-op-stage]')
  const svgRef = root.querySelector<SVGSVGElement>('[data-op-rails]')
  const matrixEl = root.querySelector<HTMLElement>('[data-op-matrix]')
  const benchEl = root.querySelector<HTMLElement>('[data-op-bench]')

  if (!stageEl || !svgRef || !matrixEl) return
  const stage = stageEl
  const svg = svgRef
  const seq = ++plateSequence
  const glowFilterId = `op-glow-${seq}`
  const sparkFilterId = `op-spark-${seq}`
  const gradBuildId = `op-grad-build-${seq}`
  const gradBusId = `op-grad-bus-${seq}`

  const cols = Array.from(root.querySelectorAll<HTMLElement>('[data-op-col]'))
  const boxes = Array.from(root.querySelectorAll<HTMLElement>('[data-op-box]'))
  const files = Array.from(root.querySelectorAll<HTMLElement>('[data-op-file]'))
  const norms = Array.from(root.querySelectorAll<HTMLElement>('[data-op-norm]'))
  const bands = Array.from(root.querySelectorAll<HTMLElement>('[data-op-band]'))
  const agents = Array.from(root.querySelectorAll<HTMLElement>('[data-op-agent]'))
  const [pushDrop, benchDrop] = Array.from(
    root.querySelectorAll<HTMLElement>('[data-op-drop]')
  ).map((el): VerticalDrop => ({ el, glow: el.querySelector<HTMLElement>('.op-vdrop-glow') }))

  // Matrice 10×5 toujours posée à 49/50
  const cells: Array<{ el: HTMLElement; diag: number }> = []
  matrixEl.replaceChildren()
  for (let i = 0; i < 50; i++) {
    const cell = document.createElement('i')
    if (i === 49) {
      cell.classList.add('is-miss')
    } else {
      if (i >= 40) cell.classList.add('is-top')
      else if (i >= 20) cell.classList.add('is-mid')
      cells.push({ el: cell, diag: (i % 10) + Math.floor(i / 10) * 1.35 })
    }
    matrixEl.appendChild(cell)
  }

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

    const basePath = svgEl('path', { d, class: 'op-rail-base' })
    const glowPath = svgEl('path', { d, stroke: strokeRef, class: 'op-rail-glow' })
    const bloomPath = svgEl('path', {
      d,
      stroke: strokeRef,
      filter: `url(#${glowFilterId})`,
      class: 'op-rail-bloom'
    })
    const flowPath = svgEl('path', { d, stroke: strokeRef, class: 'op-rail-flow' })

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
      const ring = svgEl('circle', { cx, cy, r: 3.4, class: 'op-port-ring' })
      const pin = svgEl('circle', { cx, cy, r: 1.4, class: 'op-port-pin' })
      svg.append(ring, pin)
      portA = { ring, pin }
    }

    let portB: SVGPolygonElement | null = null
    let dockRing: SVGCircleElement | null = null
    if (opts.portB !== false) {
      const [px, py] = end
      portB = svgEl('polygon', {
        points: `${(px - 6.2).toFixed(1)},${(py - 3.4).toFixed(1)} ${(px + 0.6).toFixed(1)},${py.toFixed(1)} ${(px - 6.2).toFixed(1)},${(py + 3.4).toFixed(1)}`,
        class: 'op-port-tip'
      })
      dockRing = svgEl('circle', {
        cx: px.toFixed(1),
        cy: py.toFixed(1),
        r: 4,
        stroke: endColor,
        class: 'op-dock-ring'
      })
      svg.append(portB, dockRing)
    }

    const sparkTrail = svgEl('circle', {
      cx: start[0].toFixed(1),
      cy: start[1].toFixed(1),
      r: 1.3,
      filter: `url(#${sparkFilterId})`,
      class: 'op-spark-trail'
    })
    const spark = svgEl('circle', {
      cx: start[0].toFixed(1),
      cy: start[1].toFixed(1),
      r: 2.3,
      filter: `url(#${sparkFilterId})`,
      class: 'op-spark'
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

    const [b0, b1, b2, b3] = boxes
    const [a0, a1, a2] = agents
    if (!b0 || !b1 || !b2 || !b3 || !a0 || !a1 || !a2) return

    const base = stage.getBoundingClientRect()
    const r0 = edgeRel(b0, base)
    const r1 = edgeRel(b1, base)
    const r2 = edgeRel(b2, base)
    const r3 = edgeRel(b3, base)
    const ra0 = edgeRel(a0, base)
    const ra1 = edgeRel(a1, base)
    const ra2 = edgeRel(a2, base)
    const xFork = (r3.r + ra0.l) / 2

    const defs = svgEl('defs')
    defs.append(
      makeBlurFilter(glowFilterId, 3.8, 80),
      makeBlurFilter(sparkFilterId, 2.8, 200),
      makeLinearGrad(gradBuildId, r1.r, r2.l, [
        ['0%', '#00f0ff'],
        ['100%', '#b478ff']
      ]),
      makeLinearGrad(gradBusId, r3.r, xFork, [
        ['0%', '#00f0ff'],
        ['55%', '#b478ff'],
        ['100%', '#ff3d7f']
      ])
    )
    svg.append(defs)

    // 1. SI/ERP -> OTTO (6 fibres magma)
    files.forEach((f, i) => {
      const cy = edgeRel(f, base).cy
      const col = RAW_COLORS[i % RAW_COLORS.length] ?? 'var(--op-amber)'
      addTrace(
        `raw-${i}`,
        [
          [r0.r, cy],
          [r1.l, cy]
        ],
        col,
        col
      )
    })

    // 2. OTTO (`otto build`) -> Core Data HLM
    addTrace(
      'otto-build',
      [
        [r1.r, r2.cy],
        [r2.l, r2.cy]
      ],
      `url(#${gradBuildId})`,
      'var(--op-violet)',
      { startColor: 'var(--op-cyan)' }
    )

    // 3. Relais `otto push` -> prisme ◇ -> 3 destinataires
    addTrace(
      'push-out',
      [
        [r3.r, r3.cy],
        [xFork, r3.cy],
        [xFork, ra2.cy]
      ],
      `url(#${gradBusId})`,
      'var(--op-coral)',
      { portB: false, startColor: 'var(--op-cyan)' }
    )
    addTrace(
      'to-pierre',
      [
        [xFork, ra2.cy],
        [xFork, ra0.cy],
        [ra0.l, ra0.cy]
      ],
      'var(--op-coral)',
      'var(--op-coral)',
      { portA: false }
    )
    addTrace(
      'to-peers',
      [
        [xFork, ra2.cy],
        [xFork, ra1.cy],
        [ra1.l, ra1.cy]
      ],
      'var(--op-sky)',
      'var(--op-sky)',
      { portA: false }
    )
    addTrace(
      'to-open',
      [
        [xFork, ra2.cy],
        [ra2.l, ra2.cy]
      ],
      'var(--op-solar)',
      'var(--op-solar)',
      { portA: false }
    )

    const fx = Math.round(xFork) + 0.5
    const fy = Math.round(ra2.cy) + 0.5
    const frame = svgEl('polygon', { points: diamondPoints(fx, fy, 7.2), class: 'op-node-frame' })
    const core = svgEl('polygon', { points: diamondPoints(fx, fy, 2.8), class: 'op-node-core' })
    const ringInner = svgEl('polygon', {
      points: diamondPoints(fx, fy, 8),
      stroke: '#ffffff',
      class: 'op-dock-ring'
    })
    const ringOuter = svgEl('circle', {
      cx: fx.toFixed(1),
      cy: fy.toFixed(1),
      r: 9,
      stroke: 'var(--op-coral)',
      class: 'op-dock-ring'
    })
    svg.append(frame, core, ringInner, ringOuter)
    forkNode = { x: fx, y: fy, frame, core, ringInner, ringOuter }
  }

  function setTrace(id: string, glowOpacity: number, flowT: number) {
    const tr = traces.get(id)
    if (!tr) return
    const op = clamp01(glowOpacity)
    tr.glowPath.style.opacity = op.toFixed(2)
    const hot = op > 0.3
    if (tr.portA) {
      tr.portA.ring.style.stroke = hot ? tr.startColor : 'var(--op-line-strong)'
      tr.portA.pin.style.fill = hot ? '#ffffff' : 'var(--op-line-strong)'
    }
    if (tr.portB) tr.portB.style.fill = hot ? tr.endColor : 'var(--op-line-strong)'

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
    forkNode.frame.style.stroke = active ? 'var(--op-coral)' : 'var(--op-line-strong)'
    forkNode.core.style.fill = active ? '#ffffff' : 'var(--op-line-strong)'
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
    boxes.forEach((b) => b.classList.remove('is-hot'))
    files.forEach((f) => f.classList.remove('is-fire'))
    norms.forEach((n) => n.classList.remove('is-lit'))
    bands.forEach((b) => b.classList.remove('is-lit'))
    agents.forEach((a) => a.classList.add('is-on'))
    renderDrop(pushDrop, -1, true, 22)
    renderDrop(benchDrop, -1, true, 18)
    benchEl?.classList.add('is-on')
    cells.forEach((c) => c.el.classList.remove('is-shimmer'))
    for (const id of traces.keys()) setTrace(id, 0.58, -1)
    setPrism(true, -1)
  }

  function renderAt(u: number) {
    if (reducedMedia.matches) {
      renderReduced()
      return
    }

    // Col 1 : Exports bruts ERP -> OTTO
    boxes[0]?.classList.toggle('is-hot', u < 0.25)
    files.forEach((f, i) => {
      const t = (u - i * 0.024) / 0.14
      const active = t > 0 && t < 1
      f.classList.toggle('is-fire', active)
      setTrace(`raw-${i}`, active ? 0.96 : u >= 0.21 ? 0.26 : 0.12, t)
    })

    // Col 2 : OTTO (`otto build`)
    boxes[1]?.classList.toggle('is-hot', u >= 0.18 && u < 0.5)
    norms.forEach((n, i) => {
      const start = 0.19 + i * 0.022
      n.classList.toggle('is-lit', u >= start && u <= start + 0.11)
    })
    const buildOut = (u - 0.34) / 0.16
    setTrace('otto-build', buildOut > 0 && buildOut < 1 ? 0.98 : u >= 0.46 ? 0.36 : 0.14, buildOut)

    // Col 3 : Core Data HLM -> relais `otto push`
    boxes[2]?.classList.toggle('is-hot', u >= 0.38 && u < 0.66)
    bands.forEach((b, i) => {
      const start = 0.38 + i * 0.024
      b.classList.toggle('is-lit', u >= start && u <= start + 0.18)
    })
    const pushHot = u >= 0.58 && u < 0.84
    renderDrop(pushDrop, (u - 0.52) / 0.1, pushHot, 22)
    boxes[3]?.classList.toggle('is-hot', pushHot)

    // Col 4 : Prisme ◇ -> Destinataires -> OTTO-bench
    const pushOutT = (u - 0.61) / 0.14
    const toPierreT = (u - 0.73) / 0.12
    const toPeersT = (u - 0.735) / 0.115
    const toOpenT = (u - 0.74) / 0.105
    const deliveryHot = u >= 0.64 && u < 0.95

    setTrace('push-out', pushOutT > 0 && pushOutT < 1 ? 1 : deliveryHot ? 0.54 : 0.18, pushOutT)
    setPrism(u >= 0.72 && u < 0.95, (u - 0.74) / 0.09)
    setTrace('to-pierre', toPierreT > 0 && toPierreT < 1 ? 1 : deliveryHot ? 0.54 : 0.18, toPierreT)
    setTrace('to-peers', toPeersT > 0 && toPeersT < 1 ? 1 : deliveryHot ? 0.5 : 0.18, toPeersT)
    setTrace('to-open', toOpenT > 0 && toOpenT < 1 ? 1 : deliveryHot ? 0.5 : 0.18, toOpenT)

    const agentsOn = u >= 0.78 && u < 0.96
    agents.forEach((a) => a.classList.toggle('is-on', agentsOn))

    const benchOn = u >= 0.84 && u < 0.99
    renderDrop(benchDrop, (u - 0.81) / 0.08, benchOn, 18)
    benchEl?.classList.toggle('is-on', benchOn)

    const waveT = (u - 0.83) / 0.16
    const wavePos = waveT > 0 && waveT < 1 ? waveT * 16.5 - 1 : -10
    cells.forEach((item) => {
      item.el.classList.toggle('is-shimmer', wavePos > -5 && Math.abs(item.diag - wavePos) < 1.3)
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

for (const el of document.querySelectorAll<HTMLElement>('[data-otto-plasma]')) initOttoPlasma(el)
