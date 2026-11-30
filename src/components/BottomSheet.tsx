import { useEffect, useRef, useState, type ReactNode } from 'react'

type Snap = 'peek' | 'half' | 'full'

const heightFor = (s: Snap, vh: number) => (s === 'peek' ? 148 : s === 'half' ? vh * 0.55 : vh * 0.9)

interface Props {
  children: ReactNode
  title: string
  /** Fuerza a minimizar (p. ej. mientras se toca el mapa para elegir un punto). */
  collapse?: boolean
  /** Al cambiar, despliega el menú a media pantalla (p. ej. al abrir una tarjeta). */
  expandSignal?: number
  /** Oculta el título cuando el contenido ya trae su propio encabezado. */
  hideTitle?: boolean
}

/** Menú deslizable inferior para celular, con 3 posiciones y arrastre táctil. */
export function BottomSheet({ children, title, collapse, expandSignal, hideTitle }: Props) {
  const [snap, setSnap] = useState<Snap>('peek')
  const [vh, setVh] = useState(() => window.innerHeight)
  const [drag, setDrag] = useState<number | null>(null)
  const start = useRef<{ y: number; h: number } | null>(null)

  useEffect(() => {
    const onResize = () => setVh(window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    if (collapse) setSnap('peek')
  }, [collapse])

  useEffect(() => {
    if (expandSignal) setSnap((s) => (s === 'peek' ? 'half' : s))
  }, [expandSignal])

  const height = drag ?? heightFor(snap, vh)

  const onDown = (e: React.PointerEvent) => {
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    start.current = { y: e.clientY, h: height }
  }
  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return
    const h = start.current.h + (start.current.y - e.clientY)
    setDrag(Math.min(Math.max(h, 100), vh * 0.92))
  }
  const onUp = (e: React.PointerEvent) => {
    if (!start.current) return
    const moved = Math.abs(start.current.y - e.clientY)
    start.current = null
    if (moved < 6) {
      // Toque simple: alterna
      setSnap((s) => (s === 'peek' ? 'half' : 'peek'))
    } else if (drag !== null) {
      const options: Snap[] = ['peek', 'half', 'full']
      const nearest = options.reduce((a, b) => (Math.abs(heightFor(b, vh) - drag) < Math.abs(heightFor(a, vh) - drag) ? b : a))
      setSnap(nearest)
    }
    setDrag(null)
  }

  return (
    <section
      aria-label={title}
      className={`pointer-events-auto fixed inset-x-0 bottom-0 z-30 flex flex-col rounded-t-3xl bg-white shadow-[0_-8px_30px_rgba(0,0,0,0.12)] dark:bg-slate-900 ${
        drag === null ? 'transition-[height] duration-300 ease-out' : ''
      }`}
      style={{ height, paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div
        className="flex shrink-0 cursor-grab touch-none flex-col items-center gap-2 px-5 pt-2.5 pb-3 active:cursor-grabbing"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        role="button"
        tabIndex={0}
        aria-label={snap === 'peek' ? 'Expandir menú' : 'Contraer menú'}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') setSnap((s) => (s === 'peek' ? 'half' : 'peek'))
        }}
      >
        <span className="h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-600" />
        {hideTitle ? (
          <span className="sr-only">{title}</span>
        ) : (
          <h2 className="self-start text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
        )}
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6"
        onFocus={() => snap === 'peek' && setSnap('half')}
      >
        {children}
      </div>
    </section>
  )
}
