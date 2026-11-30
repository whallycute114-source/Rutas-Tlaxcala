import type { Map as MLMap } from 'maplibre-gl'

const PR = 2 // pixel ratio de los íconos

function draw(size: number, paint: (ctx: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas')
  c.width = c.height = size * PR
  const ctx = c.getContext('2d')!
  ctx.scale(PR, PR)
  paint(ctx, size)
  return ctx.getImageData(0, 0, size * PR, size * PR)
}

/** Paradero / base: cuadro oscuro con pictograma de unidad. */
function terminalIcon(theme: 'light' | 'dark') {
  const bg = theme === 'dark' ? '#14b8a6' : '#0f172a'
  const fg = theme === 'dark' ? '#0f172a' : '#ffffff'
  return draw(30, (ctx, s) => {
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.roundRect(1, 1, s - 2, s - 2, 8)
    ctx.fill()
    ctx.fillStyle = bg
    ctx.beginPath()
    ctx.roundRect(3, 3, s - 6, s - 6, 6)
    ctx.fill()
    // pictograma de unidad (vista frontal)
    ctx.fillStyle = fg
    ctx.beginPath()
    ctx.roundRect(8.5, 7.5, 13, 13, 2.5)
    ctx.fill()
    ctx.fillStyle = bg
    ctx.fillRect(10.5, 9.5, 9, 5) // parabrisas
    ctx.beginPath()
    ctx.arc(11.5, 17.5, 1.2, 0, Math.PI * 2)
    ctx.arc(18.5, 17.5, 1.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = fg
    ctx.fillRect(10, 20, 2.5, 2.5) // llantas
    ctx.fillRect(17.5, 20, 2.5, 2.5)
  })
}

/** Parada de paso: círculo blanco con borde. */
function stopIcon(theme: 'light' | 'dark') {
  const ring = theme === 'dark' ? '#e2e8f0' : '#0f172a'
  return draw(16, (ctx, s) => {
    ctx.fillStyle = ring
    ctx.beginPath()
    ctx.arc(s / 2, s / 2, s / 2 - 1, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(s / 2, s / 2, s / 2 - 4, 0, Math.PI * 2)
    ctx.fill()
  })
}

export function addStopIcons(map: MLMap, theme: 'light' | 'dark') {
  for (const [id, img] of [
    ['stop-terminal', terminalIcon(theme)],
    ['stop-regular', stopIcon(theme)],
  ] as const) {
    if (map.hasImage(id)) map.removeImage(id)
    map.addImage(id, img, { pixelRatio: PR })
  }
}
