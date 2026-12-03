import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import { App } from './App.tsx'
import { toast } from './ui/overlays.tsx'

// Se aplica antes de pintar para que no parpadee en claro u oscuro.
const saved = localStorage.getItem('tema')
if (saved) document.documentElement.dataset.theme = saved

// Safari ignora user-scalable=no en la pestaña: se bloquea el pellizco fuera del lector.
for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, e => e.preventDefault(), { passive: false })

createRoot(document.getElementById('root')!).render(<App />)

// Nunca se recarga sola: podría cortar la lectura.
const update = registerSW({
  onNeedRefresh: () => toast('Hay una versión nueva', { label: 'Actualizar', run: () => void update(true) }, true),
})
