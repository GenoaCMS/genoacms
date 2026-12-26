import { NodeTypes, type LiquidBranch, type LiquidHtmlNode, type LiquidTag } from '@shopify/liquid-html-parser'
import type { Span } from './segments.js'

export interface ReadBranch {
  branch: LiquidBranch
  nodes: LiquidHtmlNode[]
  span: Span
  offset: number
}

const isBranch = (node: LiquidHtmlNode): node is LiquidBranch => node.type === NodeTypes.LiquidBranch

type Delimited = Pick<
  LiquidTag, 'position' | 'blockStartPosition' | 'blockEndPosition' | 'whitespaceEnd' | 'delimiterWhitespaceStart'
>

export const bodySpanOf = (tag: Delimited): Span => ({
  start: tag.blockStartPosition.end,
  end: tag.blockEndPosition?.start ?? tag.position.end,
  trimStart: tag.whitespaceEnd === '-',
  trimEnd: tag.delimiterWhitespaceStart === '-'
})

// LIQUID.OUTPUT-5
export const branchesOf = (tag: LiquidTag): ReadBranch[] => {
  const branches = (tag.children ?? []).filter(isBranch)
  const body = bodySpanOf(tag)

  return branches.map((branch, index) => {
    const next = branches[index + 1]
    const isFirst = index === 0
    return {
      branch,
      nodes: branch.children,
      offset: isFirst ? tag.position.start : branch.blockStartPosition.start,
      span: {
        start: branch.blockStartPosition.end,
        trimStart: isFirst ? body.trimStart : branch.whitespaceEnd === '-',
        end: next === undefined ? body.end : next.blockStartPosition.start,
        trimEnd: next === undefined ? body.trimEnd : next.whitespaceStart === '-'
      }
    }
  })
}
