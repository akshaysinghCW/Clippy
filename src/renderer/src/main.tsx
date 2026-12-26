import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ComputerOverlay } from './components/ComputerOverlay'
import { ConfigErrorScreen } from './components/ConfigErrorScreen'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')
createRoot(root).render(
  <StrictMode>
    {window.location.hash === '#overlay' ? <ComputerOverlay /> : window.location.hash === '#config-error' ? <ConfigErrorScreen /> : <App />}
  </StrictMode>
)
