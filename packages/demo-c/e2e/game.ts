import { COLORS, nodeOf, publicationOf, type Component, type Json, type Scene } from './scene'

interface Skins { player: Uint8Array, ghost: Uint8Array, hat: Uint8Array }

const castOf = ({ player, ghost, hat }: Skins) => ({
  game: { name: 'pacmanGame', type: 'prebuilt', attributes: [['player', 'components'], ['ghosts', 'components']] },
  player: { name: 'pacmanPlayer', type: 'dynamic', attributes: [['color', 'string'], ['mouth', 'number']], module: player },
  ghost: { name: 'pacmanGhost', type: 'dynamic', attributes: [['color', 'string'], ['wears', 'components']], module: ghost },
  hat: { name: 'pacmanHat', type: 'dynamic', attributes: [['color', 'string']], module: hat },
  crown: { name: 'pacmanCrown', type: 'prebuilt', attributes: [['color', 'string']] }
}) satisfies Record<string, Component>

type Cast = ReturnType<typeof castOf>

interface Parts {
  root?: Component
  player?: Json
  ghosts?: Json[]
  extra?: Component[]
  colors?: Partial<typeof COLORS>
}

const hattedGhost = (cast: Cast, colors: typeof COLORS): Json =>
  nodeOf(cast.ghost, { color: colors.hatted, wears: [nodeOf(cast.hat, { color: colors.hat })] })

const crownedGhost = (cast: Cast, colors: typeof COLORS): Json =>
  nodeOf(cast.ghost, { color: colors.crowned, wears: [nodeOf(cast.crown, { color: colors.crown })] })

const bareGhost = (cast: Cast, colors: typeof COLORS): Json => nodeOf(cast.ghost, { color: colors.bare, wears: [] })

function gameScene (skins: Skins, parts: Parts = {}): Scene {
  const cast = castOf(skins)
  const colors = { ...COLORS, ...parts.colors }
  const root = parts.root ?? cast.game
  const player = parts.player ?? nodeOf(cast.player, { color: colors.player, mouth: 0.5 })
  const ghosts = parts.ghosts ?? [hattedGhost(cast, colors), crownedGhost(cast, colors), bareGhost(cast, colors)]
  const used: Component[] = [root, cast.player, cast.ghost, cast.hat, cast.crown, ...parts.extra ?? []]
  return { tree: nodeOf(root, { player: [player], ghosts }), publications: used.map(publicationOf) }
}

export { castOf, gameScene, hattedGhost, crownedGhost, bareGhost }
export type { Skins, Cast, Parts }
