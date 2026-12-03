import { useCallback, useEffect, useRef } from 'react'
import { db, uid } from '../db/db.ts'
import type { Session } from '../db/types.ts'
import { dayKey } from '../lib/stats.ts'

/** Pasado este rato sin tocar la pantalla, el tiempo deja de contar. */
const IDLE = 240_000

/** Cuenta el tiempo y las páginas leídas mientras el lector está a la vista. */
export function useReadingSession(entryId: string) {
  const row = useRef<Session | null>(null)
  const last = useRef(Date.now())
  const dirty = useRef(false)

  const current = useCallback(() => {
    const day = dayKey()
    // Al pasar la medianoche empieza otra sesión.
    if (row.current?.day !== day) {
      if (row.current && dirty.current) void db.sessions.put({ ...row.current })
      row.current = { id: uid(), entryId, day, startedAt: Date.now(), seconds: 0, pages: 0, chapters: 0 }
    }
    return row.current!
  }, [entryId])

  useEffect(() => {
    const flush = () => {
      const s = row.current
      if (!s || !dirty.current || (s.seconds < 5 && !s.pages)) return
      dirty.current = false
      void db.sessions.put({ ...s })
    }
    let before = Date.now()
    const tick = setInterval(() => {
      const now = Date.now()
      const passed = Math.round((now - before) / 1000)
      before = now
      // Si el móvil ha estado suspendido, ese salto no es lectura.
      if (document.hidden || now - last.current > IDLE || passed > 5) return
      const s = current()
      s.seconds += passed
      dirty.current = true
      if (s.seconds % 15 === 0) flush()
    }, 1000)
    const hide = () => { if (document.hidden) flush(); else last.current = Date.now() }
    document.addEventListener('visibilitychange', hide)
    addEventListener('pagehide', flush)
    return () => {
      clearInterval(tick)
      document.removeEventListener('visibilitychange', hide)
      removeEventListener('pagehide', flush)
      flush()
    }
  }, [current])

  return {
    touch: useCallback(() => { last.current = Date.now() }, []),
    addPages: useCallback((n: number) => { current().pages += n; dirty.current = true }, [current]),
  }
}

/** Mantiene la pantalla encendida mientras leo, si el navegador sabe. */
export function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let alive = true
    const request = async () => {
      if (document.hidden) return
      try {
        const l = await navigator.wakeLock.request('screen')
        if (alive) lock = l
        else void l.release()
      } catch { /* modo de bajo consumo: no pasa nada */ }
    }
    void request()
    // El sistema lo suelta al salir de la app: se vuelve a pedir al entrar.
    document.addEventListener('visibilitychange', request)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', request)
      void lock?.release().catch(() => {})
    }
  }, [enabled])
}
