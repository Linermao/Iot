import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'LOT_')
  const proxy = { '/api': env.LOT_API_URL || 'http://127.0.0.1:8000' }
  return {
    plugins: [vue()],
    server: { proxy },
    preview: { proxy },
  }
})
