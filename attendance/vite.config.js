import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from "@tailwindcss/vite"

const backendUrl = process.env.DEV_BACKEND_PROXY || "http://localhost:3001"

// Extra hostnames the dev server should accept (comma separated), e.g. when the
// app is opened through a tunnel/preview domain: DEV_ALLOWED_HOSTS=.example.app
const extraAllowedHosts = String(process.env.DEV_ALLOWED_HOSTS || "")
  .split(",")
  .map((host) => host.trim())
  .filter(Boolean)

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  preview: {
    allowedHosts: ["http://localhost:5173"]
  },
  server: {
    ...(extraAllowedHosts.length > 0 ? { allowedHosts: extraAllowedHosts } : {}),
    proxy: {
      "/api": backendUrl,
      "/uploads": backendUrl
    }
  }
})
