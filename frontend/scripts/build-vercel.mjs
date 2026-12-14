import { build } from 'vite'

// Keep Vercel's project build command static across CLI and Git deployments.
await build({ mode: process.env.DEVMIND_BACKEND_ORIGIN ? 'production' : 'showcase' })
