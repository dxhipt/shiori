import { useEffect, useState } from 'react'
import { asBlob, db, putBlob } from '../db/db.ts'

/** Reduce una imagen a un JPEG ligero para la cuadrícula. */
export async function shrinkImage(blob: Blob, width = 520, quality = 0.86): Promise<Blob> {
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const w = Math.min(width, img.naturalWidth || width)
    const h = Math.round(w * ((img.naturalHeight || 1.5) / (img.naturalWidth || 1)))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const out = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', quality))
    canvas.width = canvas.height = 0
    return out ?? blob
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function saveCover(entryId: string, blob: Blob) {
  const small = await shrinkImage(blob)
  await putBlob('covers', entryId, small)
  await db.entries.update(entryId, { coverVersion: Date.now() })
}

/** Guarda la portada para verla sin conexión. Si no se puede, se queda la dirección web. */
export async function saveCoverFromUrl(entryId: string, url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) })
    if (!res.ok) return false
    const blob = await res.blob()
    if (!blob.type.startsWith('image/') || blob.size < 500) return false
    await saveCover(entryId, blob)
    return true
  } catch {
    return false
  }
}

const urls = new Map<string, { version: number; url: string }>()

export function useCoverUrl(entry: { id: string; coverVersion?: number; coverUrl?: string }): string | undefined {
  const { id, coverVersion, coverUrl } = entry
  const cached = urls.get(id)
  const [local, setLocal] = useState(cached && cached.version === coverVersion ? cached.url : undefined)
  useEffect(() => {
    if (!coverVersion) return setLocal(undefined)
    const hit = urls.get(id)
    if (hit?.version === coverVersion) return setLocal(hit.url)
    let alive = true
    void db.covers.get(id).then(row => {
      if (!row) return
      const again = urls.get(id)
      if (again?.version === coverVersion) { if (alive) setLocal(again.url); return }
      // La anterior se libera más tarde: puede seguir pintada en otra pantalla.
      if (again) setTimeout(() => URL.revokeObjectURL(again.url), 5000)
      const url = URL.createObjectURL(asBlob(row.blob, 'image/jpeg'))
      urls.set(id, { version: coverVersion, url })
      if (alive) setLocal(url)
    })
    return () => { alive = false }
  }, [id, coverVersion])
  return coverVersion ? local : coverUrl
}
