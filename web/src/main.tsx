import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

// Follow the OS light/dark setting.
const mq = window.matchMedia('(prefers-color-scheme: dark)')
const apply = () => document.documentElement.classList.toggle('dark', mq.matches)
apply(); mq.addEventListener('change', apply)

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
