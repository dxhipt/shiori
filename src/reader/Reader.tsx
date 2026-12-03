import { lazy, Suspense, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getFileBlob } from '../db/db.ts'
import { usePrefs } from '../db/prefs.ts'
import type { BookFile, Entry } from '../db/types.ts'
import { fileAfter } from '../lib/progress.ts'
import { back, go } from '../lib/router.ts'
import { Button } from '../ui/controls.tsx'
import { Sheet } from '../ui/overlays.tsx'
import { FinishSheet } from '../ui/sheets.tsx'

const EpubReader = lazy(() => import('./EpubReader.tsx'))
const ComicReader = lazy(() => import('./ComicReader.tsx'))

export interface ReaderProps { file: BookFile; entry: Entry; blob: Blob; onEnd: () => void; onClose: () => void }

function Problem({ text }: { text: string }) {
  return <div className="fixed inset-0 z-30 grid place-items-center bg-bg p-8 text-center">
    <div><p className="font-title text-xl font-semibold">{text}</p><Button className="mt-6" onClick={back}>Volver</Button></div>
  </div>
}

export default function Reader({ fileId }: { fileId: string }) {
  const [loaded, setLoaded] = useState<{ file: BookFile; blob: Blob } | 'missing' | null>(null)
  const [end, setEnd] = useState(false)
  const prefs = usePrefs()
  // La posición guardada se lee una sola vez; la ficha sí se sigue en vivo (ajustes de este libro).
  useEffect(() => {
    let alive = true
    void Promise.all([db.files.get(fileId), getFileBlob(fileId)]).then(([file, blob]) => {
      if (alive) setLoaded(file && blob ? { file, blob } : 'missing')
    })
    return () => { alive = false }
  }, [fileId])
  const entryId = loaded && loaded !== 'missing' ? loaded.file.entryId : ''
  const entry = useLiveQuery(() => db.entries.get(entryId), [entryId])
  const siblings = useLiveQuery(() => db.files.where('entryId').equals(entryId).toArray(), [entryId])

  if (loaded === 'missing') return <Problem text="Este archivo no está en el móvil" />
  if (!loaded || !entry || !siblings || !prefs) return <div className="fixed inset-0 z-30 bg-bg" />
  const { file, blob } = loaded
  const next = fileAfter(siblings, file.id)

  const props: ReaderProps = {
    file, entry, blob, onClose: back,
    onEnd: () => {
      void db.files.update(file.id, { done: true, fraction: 1 })
      // Si ya estaba terminado no hay nada que preguntar.
      if (!next && entry.shelf === 'finished') back()
      else setEnd(true)
    },
  }
  return <div className="fixed inset-0 z-30">
    <Suspense fallback={<div className="absolute inset-0 bg-bg" />}>
      {file.format === 'epub' ? <EpubReader {...props} /> : <ComicReader {...props} />}
    </Suspense>
    {end && next && <Sheet title={`Has acabado ${file.label}`} onClose={() => setEnd(false)}>
      <p className="text-muted">El siguiente es {next.label}.</p>
      <div className="mt-4 flex flex-col gap-2">
        <Button variant="primary" onClick={() => go(`leer/${next.id}`, { replace: true })}><span className="truncate">Abrir {next.label}</span></Button>
        <Button variant="ghost" onClick={back}>Volver a la ficha</Button>
      </div>
    </Sheet>}
    {end && !next && <FinishSheet entry={entry} onClose={() => setEnd(false)} onDone={back} />}
  </div>
}
