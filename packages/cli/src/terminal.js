/** CLI.COMMAND-18: whether there is someone to ask. */
const inTerminal = () => Boolean(process.stdin.isTTY && process.stdout.isTTY)

export { inTerminal }
