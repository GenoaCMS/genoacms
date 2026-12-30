const UNSAFE_FLAG = 2048

const CHANGETYPE = /^~lib\/builtins\/changetype$/
const MEMORY_FUNCTIONS = /^~lib\/(builtins|memory|table)\/(memory|atomic|table)(\.|$)/
const MEMORY_ACCESS = /^~lib\/builtins\/(.*\.)?(load|store|atomic)/

const touchesMemory = (name: string): boolean =>
  CHANGETYPE.test(name) || MEMORY_FUNCTIONS.test(name) || MEMORY_ACCESS.test(name)

interface Program {
  elementsByName: Map<string, { decoratorFlags?: number }>
}

// WASM.SOURCE-2
const markUnsafe = {
  afterInitialize (program: Program): void {
    for (const [name, element] of program.elementsByName) {
      if (touchesMemory(name)) element.decoratorFlags = (element.decoratorFlags ?? 0) | UNSAFE_FLAG
    }
  }
}

export { markUnsafe }
