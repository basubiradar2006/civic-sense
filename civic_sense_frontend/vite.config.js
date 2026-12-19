import { defineConfig } from 'vite'
import phoneDemo from './phoneDemo.mjs'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), phoneDemo],
})
