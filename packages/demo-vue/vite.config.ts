import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { artifactProxy, brandAssets } from '@genoacms/demo-support/server'

/** `artifactProxy` serves the published documents out of the private bucket; the browser verifies them. */
export default defineConfig({
  plugins: [vue(), tailwindcss(), artifactProxy(), brandAssets()],
  server: { port: 5183 }
})
