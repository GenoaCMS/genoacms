import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { artifactProxy, brandAssets } from '@genoacms/demo-support/server'

/** `artifactProxy` serves the published documents out of the private bucket; the browser verifies them. */
export default defineConfig({
  plugins: [tailwindcss(), artifactProxy(), brandAssets()],
  server: { port: 5184 }
})
