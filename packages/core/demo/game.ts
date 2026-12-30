import { clean, publish, type AttributeSpec, type AttributeType, type ComponentSpec, type Content, type NodeSpec } from './publisher.ts'

const attribute = (name: string, type: AttributeType = 'string'): AttributeSpec => ({ name, type })

const skin = (name: string, attributes: readonly AttributeSpec[]): ComponentSpec =>
  ({ name, type: 'dynamic', targets: ['wasm'], body: name, attributes })

const prebuilt = (name: string, attributes: readonly AttributeSpec[]): ComponentSpec =>
  ({ name, type: 'prebuilt', attributes })

// DEMOS.CONTENT-3
const COMPONENTS: readonly ComponentSpec[] = [
  prebuilt('pacmanGame', [attribute('player', 'components'), attribute('ghosts', 'components')]),
  skin('pacmanPlayer', [attribute('color'), attribute('mouth', 'number')]),
  skin('pacmanGhost', [attribute('color'), attribute('wears', 'components')]),
  skin('pacmanHat', [attribute('color')]),
  prebuilt('pacmanCrown', [attribute('color')])
]

const ghost = (color: string, wears: readonly NodeSpec[] = []): NodeSpec =>
  ({ component: 'pacmanGhost', values: { color }, slots: { wears } })

// DEMOS.CONTENT-3
const ROOT: NodeSpec = {
  component: 'pacmanGame',
  slots: {
    player: [{ component: 'pacmanPlayer', values: { color: '#ffd21f', mouth: 0.8 } }],
    ghosts: [
      ghost('#e0457b', [{ component: 'pacmanHat', values: { color: '#3a6ee8' } }]),
      ghost('#21c7b8', [{ component: 'pacmanCrown', values: { color: '#f5c518' } }]),
      ghost('#f08c2e')
    ]
  }
}

const GAME: Content = {
  components: COMPONENTS,
  composition: 'pacman',
  root: ROOT,
  bodies: new URL('./game/', import.meta.url),
  note: 'The game in C'
}

async function remove (): Promise<void> {
  await clean(GAME)
  console.log('Game content removed')
}

const COMMANDS: Record<string, () => Promise<void>> = { publish: async () => { await publish(GAME) }, clean: remove }

const command = COMMANDS[process.argv[2] ?? '']
if (command === undefined) throw new Error(`demo/usage: node demo/game.ts ${Object.keys(COMMANDS).join('|')}`)
await command()
