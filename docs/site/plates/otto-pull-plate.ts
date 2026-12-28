const SVG_NS = 'http://www.w3.org/2000/svg'
const CYCLE_MS = 9600
const HOVER_PHASES = [0.14, 0.48, 0.84] as const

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
  color: string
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

function initOttoPull(root: HTMLElement) {
  const stageEl = root.querySelector<HTMLElement>('[data-ou-stage]')
  const svgRef = root.querySelector<SVGSVGElement>('[data-ou-rails]')

  if (!stageEl || !svgRef) return
  const stage = stageEl
  const svg = svgRef
  const seq = ++plateSequence
  const glowFilterId = `ou-glow-${seq}`
  const sparkFilterId = `ou-spark-${seq}`
  const gradApiId = `ou-grad-api-${seq}`
  const gradForkId = `ou-grad-fork-${seq}`

  const cols = Array.from(root.querySelectorAll<HTMLElement>('[data-ou-col]'))
  const boxes = Array.from(root.querySelectorAll<HTMLElement>('[data-ou-box]'))
  const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-ou-row]'))
  const routes = Array.from(root.querySelectorAll<HTMLElement>('[data-ou-route]'))
  const dests = Array.from(root.querySelectorAll<HTMLElement>('[data-ou-dest]'))
  const dropEl = root.querySelector<HTMLElement>('[data-ou-drop]')
  const pullDrop: VerticalDrop | undefined = dropEl
    ? { el: dropEl, glow: dropEl.querySelector<HTMLElement>('.ou-vdrop-glow') }
    : undefined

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

    const basePath = svgEl('path', { d, class: 'ou-rail-base' })
    const glowPath = svgEl('path', { d, stroke: strokeRef, class: 'ou-rail-glow' })
    const bloomPath = svgEl('path', {
      d,
      stroke: strokeRef,
      filter: `url(#${glowFilterId})`,
      class: 'ou-rail-bloom'
    })
    const flowPath = svgEl('path', { d, stroke: strokeRef, class: 'ou-rail-flow' })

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
      const ring = svgEl('circle', { cx, cy, r: 3.4, class: 'ou-port-ring' })
      const pin = svgEl('circle', { cx, cy, r: 1.4, class: 'ou-port-pin' })
      svg.append(ring, pin)
      portA = { ring, pin }
    }

    let portB: SVGPolygonElement | null = null
    let dockRing: SVGCircleElement | null = null
    if (opts.portB !== false) {
      const [px, py] = end
      portB = svgEl('polygon', {
        points: `${(px - 6.2).toFixed(1)},${(py - 3.4).toFixed(1)} ${(px + 0.6).toFixed(1)},${py.toFixed(1)} ${(px - 6.2).toFixed(1)},${(py + 3.4).toFixed(1)}`,
        class: 'ou-port-tip'
      })
      dockRing = svgEl('circle', {
        cx: px.toFixed(1),
        cy: py.toFixed(1),
        r: 4,
        stroke: endColor,
        class: 'ou-dock-ring'
      })
      svg.append(portB, dockRing)
    }

    const sparkTrail = svgEl('circle', {
      cx: start[0].toFixed(1),
      cy: start[1].toFixed(1),
      r: 1.3,
      filter: `url(#${sparkFilterId})`,
      class: 'ou-spark-trail'
    })
    const spark = svgEl('circle', {
      cx: start[0].toFixed(1),
      cy: start[1].toFixed(1),
      r: 2.3,
      filter: `url(#${sparkFilterId})`,
      class: 'ou-spark'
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

  function addPrism(x: number, y: number, color: string): PrismNode {
    const fx = Math.round(x) + 0.5
    const fy = Math.round(y) + 0.5
    const frame = svgEl('polygon', { points: diamondPoints(fx, fy, 7.2), class: 'ou-node-frame' })
    const core = svgEl('polygon', { points: diamondPoints(fx, fy, 2.8), class: 'ou-node-core' })
    const ringInner = svgEl('polygon', {
      points: diamondPoints(fx, fy, 8),
      stroke: '#ffffff',
      class: 'ou-dock-ring'
    })
    const ringOuter = svgEl('circle', {
      cx: fx.toFixed(1),
      cy: fy.toFixed(1),
      r: 9,
      stroke: color,
      class: 'ou-dock-ring'
    })
    svg.append(frame, core, ringInner, ringOuter)
    return { x: fx, y: fy, color, frame, core, ringInner, ringOuter }
  }

  function buildRails() {
    svg.replaceChildren()
    traces.clear()
    forkNode = null
    if (getComputedStyle(svg).display === 'none') return

    const [pierre, api] = boxes
    const [bi, ged, erp] = dests
    if (!pierre || !api || !bi || !ged || !erp) return

    const base = stage.getBoundingClientRect()
    const rPierre = edgeRel(pierre, base)
    const rApi = edgeRel(api, base)
    const rBi = edgeRel(bi, base)
    const rGed = edgeRel(ged, base)
    const rErp = edgeRel(erp, base)
    const xFork = (rApi.r + rBi.l) / 2

    const defs = svgEl('defs')
    defs.append(
      makeBlurFilter(glowFilterId, 3.8, 80),
      makeBlurFilter(sparkFilterId, 2.8, 200),
      makeLinearGrad(gradApiId, rPierre.r, rApi.l, [
        ['0%', '#ff3d7f'],
        ['100%', '#b478ff']
      ]),
      makeLinearGrad(gradForkId, rApi.r, xFork, [
        ['0%', '#b478ff'],
        ['100%', '#38bdf8']
      ])
    )
    svg.append(defs)

    addTrace(
      'pierre-api',
      [
        [rPierre.r, rApi.cy],
        [rApi.l, rApi.cy]
      ],
      `url(#${gradApiId})`,
      'var(--ou-violet)',
      { startColor: 'var(--ou-coral)' }
    )

    addTrace(
      'api-fork',
      [
        [rApi.r, rApi.cy],
        [xFork, rApi.cy],
        [xFork, rErp.cy]
      ],
      `url(#${gradForkId})`,
      'var(--ou-sky)',
      { portB: false, startColor: 'var(--ou-violet)' }
    )
    addTrace(
      'to-bi',
      [
        [xFork, rErp.cy],
        [xFork, rBi.cy],
        [rBi.l, rBi.cy]
      ],
      'var(--ou-sky)',
      'var(--ou-sky)',
      { portA: false }
    )
    addTrace(
      'to-ged',
      [
        [xFork, rErp.cy],
        [xFork, rGed.cy],
        [rGed.l, rGed.cy]
      ],
      'var(--ou-solar)',
      'var(--ou-solar)',
      { portA: false }
    )
    addTrace(
      'to-erp',
      [
        [xFork, rErp.cy],
        [rErp.l, rErp.cy]
      ],
      'var(--ou-amber)',
      'var(--ou-amber)',
      { portA: false }
    )

    forkNode = addPrism(xFork, rErp.cy, 'var(--ou-sky)')
  }

  function setTrace(id: string, glowOpacity: number, flowT: number) {
    const tr = traces.get(id)
    if (!tr) return
    const op = clamp01(glowOpacity)
    tr.glowPath.style.opacity = op.toFixed(2)
    const hot = op > 0.3
    if (tr.portA) {
      tr.portA.ring.style.stroke = hot ? tr.startColor : 'var(--ou-line-strong)'
      tr.portA.pin.style.fill = hot ? '#ffffff' : 'var(--ou-line-strong)'
    }
    if (tr.portB) tr.portB.style.fill = hot ? tr.endColor : 'var(--ou-line-strong)'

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

  function setPrism(node: PrismNode | null, active: boolean, pulseT: number) {
    if (!node) return
    node.frame.style.stroke = active ? node.color : 'var(--ou-line-strong)'
    node.core.style.fill = active ? '#ffffff' : 'var(--ou-line-strong)'
    if (pulseT > 0 && pulseT < 1 && !reducedMedia.matches) {
      node.ringInner.setAttribute('points', diamondPoints(node.x, node.y, 7.5 + pulseT * 9))
      node.ringInner.style.opacity = ((1 - pulseT) * 0.95).toFixed(2)
      const outerT = clamp01((pulseT - 0.12) / 0.88)
      node.ringOuter.setAttribute('r', (8.5 + outerT * 12).toFixed(1))
      node.ringOuter.style.opacity = ((1 - outerT) * 0.85).toFixed(2)
    } else {
      node.ringInner.style.opacity = '0'
      node.ringOuter.style.opacity = '0'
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
    rows.forEach((r) => r.classList.remove('is-lit'))
    routes.forEach((r) => r.classList.remove('is-lit'))
    dests.forEach((d) => d.classList.add('is-on'))
    renderDrop(pullDrop, -1, true, 22)
    for (const id of traces.keys()) setTrace(id, 0.58, -1)
    setPrism(forkNode, true, -1)
  }

  function renderAt(u: number) {
    if (reducedMedia.matches) {
      renderReduced()
      return
    }

    boxes[0]?.classList.toggle('is-hot', u < 0.26)
    rows.forEach((row, i) => {
      const start = 0.02 + i * 0.028
      row.classList.toggle('is-lit', u >= start && u <= start + 0.16)
    })
    const pierreOut = (u - 0.1) / 0.16
    setTrace(
      'pierre-api',
      pierreOut > 0 && pierreOut < 1 ? 0.98 : u >= 0.24 ? 0.34 : 0.14,
      pierreOut
    )

    boxes[1]?.classList.toggle('is-hot', u >= 0.2 && u < 0.58)
    routes.forEach((route, i) => {
      const start = 0.22 + i * 0.028
      route.classList.toggle('is-lit', u >= start && u <= start + 0.16)
    })

    const pullHot = u >= 0.46 && u < 0.78
    renderDrop(pullDrop, (u - 0.4) / 0.1, pullHot, 22)
    boxes[2]?.classList.toggle('is-hot', pullHot)

    const apiOut = (u - 0.56) / 0.14
    const toBiT = (u - 0.68) / 0.12
    const toGedT = (u - 0.69) / 0.115
    const toErpT = (u - 0.7) / 0.11
    const siHot = u >= 0.6 && u < 0.96
    setTrace('api-fork', apiOut > 0 && apiOut < 1 ? 1 : siHot ? 0.5 : 0.16, apiOut)
    setPrism(forkNode, u >= 0.68 && u < 0.96, (u - 0.7) / 0.09)
    setTrace('to-bi', toBiT > 0 && toBiT < 1 ? 1 : siHot ? 0.5 : 0.16, toBiT)
    setTrace('to-ged', toGedT > 0 && toGedT < 1 ? 1 : siHot ? 0.48 : 0.16, toGedT)
    setTrace('to-erp', toErpT > 0 && toErpT < 1 ? 1 : siHot ? 0.5 : 0.16, toErpT)

    dests.forEach((dest, i) => {
      dest.classList.toggle('is-on', u >= 0.74 + i * 0.02 && u < 0.97)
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

for (const el of document.querySelectorAll<HTMLElement>('[data-otto-pull]')) initOttoPull(el)
