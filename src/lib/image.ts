/**
 * Reduce una foto en el navegador antes de subirla.
 * - Lado mayor ≤ 1280 px, JPEG calidad 0.8 (normalmente 150–400 KB).
 * - Al redibujar en un canvas se descartan los metadatos EXIF, incluida la
 *   ubicación GPS que muchos celulares guardan dentro de la foto.
 */
export async function shrinkPhoto(file: File, maxSide = 1280, quality = 0.8): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('El archivo no es una imagen.')
  if (file.size > 25 * 1024 * 1024) throw new Error('La foto es demasiado grande (máx. 25 MB).')

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('No se pudo leer la foto. Prueba con JPG o PNG.')
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * scale)
  const h = Math.round(bitmap.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!blob) throw new Error('No se pudo procesar la foto.')
  return blob
}
