import '@fontsource/onest/latin-400.css'
import '@fontsource/onest/latin-500.css'
import '@fontsource/onest/latin-600.css'
import '@fontsource/sofia-sans-extra-condensed/latin-600.css'
import '@fontsource/sofia-sans-extra-condensed/latin-700.css'
import 'leaflet/dist/leaflet.css'
import './index.css'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'

createRoot(document.getElementById('root')!).render(<BrowserRouter><App /></BrowserRouter>)
