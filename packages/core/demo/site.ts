import { clean, publish, type Content } from './publisher.ts'
import { COMPONENTS } from './site/components.ts'
import { COMPOSITION, COMPOSITION_NAME } from './site/page.ts'

const SITE: Content = {
  components: COMPONENTS,
  composition: COMPOSITION_NAME,
  root: COMPOSITION,
  bodies: new URL('./site/dynamic/', import.meta.url),
  note: 'Sagittarius Line demo site'
}

async function remove (): Promise<void> {
  await clean(SITE)
  console.log('Site content removed')
}

const COMMANDS: Record<string, () => Promise<void>> = { publish: async () => { await publish(SITE) }, clean: remove }

const command = COMMANDS[process.argv[2] ?? '']
if (command === undefined) throw new Error(`demo/usage: node demo/site.ts ${Object.keys(COMMANDS).join('|')}`)
await command()
