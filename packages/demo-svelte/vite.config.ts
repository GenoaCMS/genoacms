import adapter from '@genoacms/sveltekit-adapter-cloud-run-functions'
import { sveltekit } from '@sveltejs/kit/vite'
import tailwindcss from '@tailwindcss/vite'
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import { BRAND_ASSETS } from '@genoacms/demo-support/server'

/** Built for a Cloud Run Function; published documents are served by `src/routes/artifacts`, not a proxy. */
export default defineConfig({
  plugins: [tailwindcss(), await sveltekit({ preprocess: vitePreprocess(), adapter: adapter(), files: { assets: BRAND_ASSETS } })],
  server: { port: 5181 }
})
