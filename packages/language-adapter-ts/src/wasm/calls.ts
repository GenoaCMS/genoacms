import binaryen from 'binaryen'

const ENTER = '~lib/genoa/__enter'
const EXIT = '~lib/genoa/__exit'
const MODULE_EXPORTS = ['__enter', '__exit']

const BODY_FUNCTION = /^(start:)?component[/~]/
const WITHOUT_BODY_CODE = /(@override|~visit)$/
const ACCESSOR = /^(.*)#[gs]et:([^#]+)$/

interface Element {
  instanceMembers?: Map<string, { isField?: boolean }> | null
}

interface Program {
  elementsByName: Map<string, Element>
}

const isFieldAccessor = (program: Program, name: string): boolean => {
  const accessor = ACCESSOR.exec(name)
  if (accessor === null) return false
  const [, owner, member] = accessor
  return program.elementsByName.get(owner.replace(/<.*>$/, ''))?.instanceMembers?.get(member)?.isField === true
}

const isWrittenByBody = (program: Program, name: string): boolean =>
  BODY_FUNCTION.test(name) && !WITHOUT_BODY_CODE.test(name) && !isFieldAccessor(program, name)

const functionNames = (module: binaryen.Module): string[] =>
  Array.from({ length: module.getNumFunctions() }, (_, index) =>
    binaryen.getFunctionInfo(module.getFunctionByIndex(index)).name)

const countedCall = (module: binaryen.Module, name: string, parameters: number[], results: number): number => {
  const enter = module.call(ENTER, [], binaryen.none)
  const exit = module.call(EXIT, [], binaryen.none)
  const call = module.call(`${name}|body`, parameters.map((type, index) => module.local.get(index, type)), results)
  if (results === binaryen.none) return module.block(null, [enter, call, exit])

  const kept = parameters.length
  return module.block(null, [enter, module.local.set(kept, call), exit, module.local.get(kept, results)], results)
}

const countCalls = (module: binaryen.Module, name: string): void => {
  const { params, results, vars, body } = binaryen.getFunctionInfo(module.getFunction(name))
  if (body === 0) return
  module.addFunction(`${name}|body`, params, results, vars, body)
  module.removeFunction(name)
  const counted = countedCall(module, name, binaryen.expandType(params), results)
  module.addFunction(name, params, results, results === binaryen.none ? [] : [results], counted)
}

// WASM.MODULE-5
const createCallCounting = () => {
  let program: Program
  return {
    afterInitialize (initialized: Program): void {
      program = initialized
    },
    afterCompile (module: binaryen.Module): void {
      for (const name of MODULE_EXPORTS) module.removeExport(name)
      for (const name of functionNames(module).filter(name => isWrittenByBody(program, name))) countCalls(module, name)
    }
  }
}

export { createCallCounting }
