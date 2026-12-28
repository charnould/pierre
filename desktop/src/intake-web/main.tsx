import './intake.css'

import type { IntakePublicBoot } from '@pierre/shared/intakes'
import { createRoot } from 'react-dom/client'

import { IntakeWebApp } from './intake-web-app'

const root = document.getElementById('root')
const RAW = document.getElementById('intake-data')?.textContent
if (root && RAW)
  try {
    createRoot(root).render(<IntakeWebApp boot={JSON.parse(RAW) as IntakePublicBoot} />)
  } catch {
    /* ignore malformed boot */
  }
