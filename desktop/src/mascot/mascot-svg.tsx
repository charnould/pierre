import { useId } from 'react'

import { cn } from '@/shared/lib/utils'

import {
  clamp,
  DEFAULT_MASCOT_LOOK,
  MASCOT_REST_GAZE,
  mascotBodyPaint,
  type MascotLook
} from './look'
import { orbitArcs, orbitEyes, orbitIdleBlend, pastilleLayout } from './orbit'
import {
  BODY_R,
  MASCOT_VIEWBOX_MIN,
  MASCOT_VIEWBOX_SIZE,
  mascotBodyPath,
  type MascotFit,
  mascotRadii,
  mascotViewBox
} from './profiles'

type OrbitArc = ReturnType<typeof orbitArcs>[number]

function OrbitArcs({
  arcs,
  side,
  uid
}: {
  arcs: readonly OrbitArc[]
  side: 'front' | 'back'
  uid: string
}) {
  return (
    <>
      {arcs.map((a) =>
        a[side] ? (
          <path
            key={`${a.id}-${side}`}
            d={a[side]}
            fill="none"
            stroke={`url(#${uid}-${a.id})`}
            strokeWidth={a.width}
            strokeLinecap="round"
            opacity={a.opacity}
          />
        ) : null
      )}
    </>
  )
}

const EYE = {
  x: -5.1,
  y: -8.67,
  width: 10.2,
  height: 17.34,
  rx: 5.1,
  fill: '#fff'
} as const
function box(pad = 0) {
  return {
    x: MASCOT_VIEWBOX_MIN - pad,
    y: MASCOT_VIEWBOX_MIN - pad,
    width: MASCOT_VIEWBOX_SIZE + pad * 2,
    height: MASCOT_VIEWBOX_SIZE + pad * 2
  }
}
const VB = box()

type MascotSvgProps = Partial<MascotLook> & {
  gazeX?: number
  gazeY?: number
  blink?: number
  squash?: number
  showPastille?: boolean
  pastilleScale?: number
  orbitT?: number | null
  face?: boolean
  fit?: MascotFit
  className?: string
}

type RadialGeom = { cx: number; cy: number; r: number }

export function MascotSvg(p: MascotSvgProps) {
  const shape = p.shape ?? DEFAULT_MASCOT_LOOK.shape
  const squash = p.squash ?? 1
  const orbitT = p.orbitT ?? null
  const fit = p.fit ?? 'scene'
  const uid = useId().replace(/:/g, '')
  const radii = mascotRadii(shape)
  const eyelid = clamp(p.blink ?? 1, 0.18, 1)
  const arcs = orbitT === null ? [] : orbitArcs(orbitT)
  const { vol, pools, rim } = mascotBodyPaint(p.color ?? DEFAULT_MASCOT_LOOK.color)
  const pastille = p.showPastille ? pastilleLayout(radii, p.pastilleScale ?? 1) : null
  function layer(name: string) {
    return <rect key={name} {...VB} fill={`url(#${uid}-${name})`} />
  }
  function rg(id: string, g: RadialGeom, stops: [string, string, number?][]) {
    return (
      <radialGradient key={id} id={`${uid}-${id}`} gradientUnits="userSpaceOnUse" {...g}>
        {stops.map(([o, c, op], i) => (
          <stop key={i} offset={o} stopColor={c} stopOpacity={op} />
        ))}
      </radialGradient>
    )
  }

  const gx = (p.gazeX ?? MASCOT_REST_GAZE.x) * 14
  const gy = (p.gazeY ?? MASCOT_REST_GAZE.y) * 12
  const idleFace = (
    <g transform={`translate(${gx} ${gy}) rotate(10)`}>
      {[-10.965, 10.965].map((cx) => (
        <rect key={cx} transform={`translate(${cx} 0) scale(1 ${eyelid})`} {...EYE} />
      ))}
    </g>
  )

  const blend = orbitT === null ? 1 : orbitIdleBlend(orbitT)
  const faceNode =
    p.face === false ? null : orbitT === null ? (
      idleFace
    ) : (
      <>
        {blend < 1 ? (
          <g opacity={1 - blend}>
            {orbitEyes(orbitT, radii, eyelid).map((eye, i) => (
              <path key={i} {...eye} fill="#fff" />
            ))}
          </g>
        ) : null}
        {blend > 0 ? <g opacity={blend}>{idleFace}</g> : null}
      </>
    )

  const badge = p.badgeColor ?? DEFAULT_MASCOT_LOOK.badgeColor
  const volG = { cx: vol.cx, cy: vol.cy, r: vol.r }
  const rimG = { cx: 0, cy: 0, r: BODY_R + 2 }
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={mascotViewBox(fit)}
      className={cn(
        fit === 'body' ? 'block overflow-hidden' : 'block overflow-visible',
        p.className
      )}
      style={{
        transform: `scale(${squash}, ${1 + (squash - 1) * 1.2})`,
        transformOrigin: 'center'
      }}
      aria-hidden
    >
      <defs>
        <mask
          id={`mascot-body-${uid}`}
          maskUnits="userSpaceOnUse"
          maskContentUnits="userSpaceOnUse"
          {...VB}
        >
          <path d={mascotBodyPath(shape)} fill="#fff" />
          {pastille ? (
            <circle cx={pastille.cx} cy={pastille.cy} r={pastille.notch} fill="#000" />
          ) : null}
        </mask>
        <filter
          id={`${uid}-diffuse`}
          filterUnits="userSpaceOnUse"
          {...box(28)}
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="11" />
        </filter>
        {rg('vol', volG, [
          ['0%', vol.lit],
          ['18%', vol.wash],
          ['46%', vol.mid],
          ['74%', vol.blush],
          ['100%', vol.dim]
        ])}
        {pools.map((q) =>
          rg(q.id, { cx: q.cx, cy: q.cy, r: q.r }, [
            ['0%', q.color, q.opacity],
            ['100%', q.color, 0]
          ])
        )}
        {rg('rim', rimG, [
          ['0%', rim.color, 0],
          ['55%', rim.color, 0],
          ['82%', rim.color, rim.opacity * 0.4],
          ['100%', rim.color, rim.opacity]
        ])}
        {arcs.map((a) => (
          <linearGradient key={a.id} id={`${uid}-${a.id}`} {...a.box}>
            {a.stops.map((stop, i) => (
              <stop key={i} offset={`${i * 50}%`} stopColor={stop} />
            ))}
          </linearGradient>
        ))}
      </defs>
      <OrbitArcs arcs={arcs} side="back" uid={uid} />
      <g mask={`url(#mascot-body-${uid})`}>
        {layer('vol')}
        <g filter={`url(#${uid}-diffuse)`}>{pools.map((q) => layer(q.id))}</g>
        {layer('rim')}
        {faceNode}
      </g>
      <OrbitArcs arcs={arcs} side="front" uid={uid} />
      {pastille ? <circle cx={pastille.cx} cy={pastille.cy} r={pastille.r} fill={badge} /> : null}
    </svg>
  )
}
