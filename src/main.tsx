import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import './index.css'
import { CameraProvider } from './live/CameraProvider.tsx'
import { FaceTrackingProvider } from './live/FaceTrackingProvider.tsx'

// Route code-splitting: the marketing page is now the home page, and the
// studio (at /try-on) pulls in the MediaPipe engine + big UI tree, so both
// are lazy — neither needs to block first paint of the other.
const App = lazy(() => import('./App.tsx'))
const TryOnStudioRoute = lazy(() =>
  import('./pages/LiveWorkspacePage.tsx').then((module) => ({
    default: module.TryOnStudioRoute,
  })),
)
const ClothingTryOnRoute = lazy(() => import('./clothing/pages/ClothingTryOnPage.tsx'))

// Dark fallback while a lazy chunk loads — never a white flash.
function RouteFallback() {
  return <div className="min-h-screen bg-midnight" />
}

// Opacity-only crossfade. No blur, no scale, no layout-affecting
// properties: the browser composites the fade on the GPU and the dark
// page background makes the swap invisible. The exiting page finishes
// before the next one mounts (mode="wait"), so scroll never jumps.
function AnimatedRoutes() {
  const location = useLocation()

  return (
    <AnimatePresence
      mode="wait"
      onExitComplete={() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' })}
    >
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
        className="min-h-screen bg-midnight"
      >
        <Suspense fallback={<RouteFallback />}>
          <Routes location={location}>
            <Route path="/" element={<App />} />
             <Route path="/try-on" element={<TryOnStudioRoute />} />
             <Route path="/clothing" element={<ClothingTryOnRoute />} />
             <Route path="/onboarding" element={<Navigate to="/try-on" replace />} />
          </Routes>
        </Suspense>
      </motion.div>
    </AnimatePresence>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CameraProvider>
      <FaceTrackingProvider>
        <BrowserRouter>
          <AnimatedRoutes />
        </BrowserRouter>
      </FaceTrackingProvider>
    </CameraProvider>
  </StrictMode>,
)

// Warm the lazy route chunks after the first paint so the first navigation
// is instant (no chunk-fetch delay behind the crossfade).
if (typeof window.requestIdleCallback === 'function') {
  window.requestIdleCallback(
    () => {
       void import('./App.tsx')
       void import('./pages/LiveWorkspacePage.tsx')
       void import('./clothing/pages/ClothingTryOnPage.tsx')
    },
    { timeout: 3000 },
  )
}
