import { useEffect, useState, type CSSProperties } from 'react'
import { useCoverUrl } from '../lib/covers.ts'
import { normalize } from '../lib/text.ts'

interface Props {
  title: string
  author?: string
  url?: string
  /** Identificador para animar la portada entre la lista y la ficha. */
  coverKey?: string
  /** Progreso de 0 a 1; null o undefined no pinta barra. */
  progress?: number | null
  hero?: boolean
  className?: string
}

const HUES = [215, 262, 168, 28, 340, 195, 95, 300]

/** Portada de reserva: título en serifa sobre un color propio de cada obra. */
function Fallback({ title, author }: { title: string; author?: string }) {
  const hue = HUES[[...normalize(title)].reduce((s, c) => s + c.charCodeAt(0), 0) % HUES.length]
  return <div className="absolute inset-0 flex flex-col justify-between p-[9%] text-left" style={{ background: `oklch(0.36 0.06 ${hue})`, color: `oklch(0.95 0.02 ${hue})`, containerType: 'inline-size' }}>
    <span className="line-clamp-5 font-title leading-tight font-semibold break-words" style={{ fontSize: 'clamp(9px, 13cqw, 26px)' }}>{title}</span>
    {author && <span className="line-clamp-2 opacity-75" style={{ fontSize: 'clamp(8px, 8cqw, 15px)' }}>{author}</span>}
  </div>
}

export function CoverImage({ title, author, url, coverKey, progress, hero, className = '' }: Props) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [url])
  return <div data-cover={hero ? undefined : coverKey}
    style={{ viewTransitionName: hero ? 'portada' : undefined, boxShadow: 'var(--shadow)' } as CSSProperties}
    className={`relative aspect-[2/3] overflow-hidden rounded-xl bg-raised ${className}`}>
    <Fallback title={title} author={author} />
    {url && !broken &&
      <img src={url} alt="" loading={hero ? 'eager' : 'lazy'} decoding="async" draggable={false} onError={() => setBroken(true)}
        // Open Library devuelve una imagen de 1×1 cuando no tiene la portada.
        onLoad={e => { if (e.currentTarget.naturalWidth < 10) setBroken(true) }}
        className="absolute inset-0 size-full object-cover" />}
    {progress != null && progress > 0 &&
      <div className="absolute inset-x-0 bottom-0 h-[5px] bg-black/60"><div className="h-full bg-[#f2644b]" style={{ width: `${progress * 100}%` }} /></div>}
  </div>
}

export function Cover({ entry, ...p }: {
  entry: { id: string; title: string; authors: string[]; coverVersion?: number; coverUrl?: string }
} & Omit<Props, 'title' | 'author' | 'url' | 'coverKey'>) {
  return <CoverImage {...p} title={entry.title} author={entry.authors[0]} url={useCoverUrl(entry)} coverKey={entry.id} />
}
