import { useId } from 'react'
import type { TransportType } from '../data/catalog'

interface Props {
  colors: string[]
  signboard: string | null
  type: TransportType
  className?: string
}

const HEX = /^#[0-9a-f]{6}$/i

/** Ilustración frontal de la unidad con su cromática y el letrero del parabrisas. */
export function VehicleIllustration({ colors, signboard, type, className }: Props) {
  const uid = useId().replace(/:/g, '')
  const valid = colors.filter((c) => HEX.test(c))
  const body = valid[0] ?? '#e2e8f0'
  const stripe = valid[1] ?? '#0f766e'
  const accent = valid[2] ?? stripe
  const text = (signboard ?? '').trim().toUpperCase()
  // Combi: más baja y redondeada; autobús/micro/tren: más alto y cuadrado.
  const isVan = type === 'combi'
  const top = isVan ? 34 : 18
  const radius = isVan ? 34 : 16

  return (
    <svg viewBox="0 0 240 200" className={className} role="img" aria-label={`Ilustración de la unidad${text ? `: ${text}` : ''}`}>
      <defs>
        <clipPath id={`body-${uid}`}>
          <rect x="30" y={top} width="180" height={168 - top} rx={radius} />
        </clipPath>
        <linearGradient id={`glass-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#334155" />
          <stop offset="1" stopColor="#0f172a" />
        </linearGradient>
      </defs>
      {/* sombra */}
      <ellipse cx="120" cy="188" rx="96" ry="7" fill="#0f172a" opacity=".15" />
      {/* llantas */}
      <rect x="44" y="160" width="28" height="26" rx="6" fill="#1e293b" />
      <rect x="168" y="160" width="28" height="26" rx="6" fill="#1e293b" />
      {/* espejos */}
      <rect x="16" y={top + 46} width="16" height="24" rx="4" fill={stripe} stroke="#0f172a" strokeOpacity=".3" />
      <rect x="208" y={top + 46} width="16" height="24" rx="4" fill={stripe} stroke="#0f172a" strokeOpacity=".3" />
      {/* carrocería */}
      <g clipPath={`url(#body-${uid})`}>
        <rect x="30" y={top} width="180" height={168 - top} fill={body} />
        {/* techo / franja superior */}
        <rect x="30" y={top} width="180" height="10" fill={accent} />
        {/* franja inferior de la cromática */}
        <rect x="30" y="128" width="180" height="16" fill={stripe} />
        <rect x="30" y="144" width="180" height="24" fill="#0f172a" opacity=".12" />
      </g>
      <rect x="30" y={top} width="180" height={168 - top} rx={radius} fill="none" stroke="#0f172a" strokeOpacity=".25" strokeWidth="2" />
      {/* parabrisas */}
      <rect x="46" y={top + 14} width="148" height={isVan ? 62 : 74} rx="10" fill={`url(#glass-${uid})`} />
      {/* letrero del parabrisas */}
      {text && (
        <g>
          <rect x="54" y={top + 20} width="132" height="18" rx="3" fill="#fef9c3" />
          <text
            x="120"
            y={top + 33}
            textAnchor="middle"
            fontSize="11"
            fontWeight="700"
            fontFamily="ui-sans-serif, system-ui, sans-serif"
            fill="#111827"
            {...(text.length > 20 ? { textLength: 124, lengthAdjust: 'spacingAndGlyphs' } : {})}
          >
            {text}
          </text>
        </g>
      )}
      {/* reflejo */}
      <path d={`M60 ${top + 76} L96 ${top + 44} L108 ${top + 44} L72 ${top + 76}Z`} fill="#fff" opacity=".08" />
      {/* faros */}
      <rect x="40" y="110" width="30" height="13" rx="6" fill="#fde68a" stroke="#0f172a" strokeOpacity=".3" />
      <rect x="170" y="110" width="30" height="13" rx="6" fill="#fde68a" stroke="#0f172a" strokeOpacity=".3" />
      {/* parrilla */}
      <rect x="88" y="110" width="64" height="13" rx="4" fill="#0f172a" opacity=".75" />
      {/* defensa */}
      <rect x="34" y="150" width="172" height="12" rx="5" fill="#94a3b8" />
    </svg>
  )
}
