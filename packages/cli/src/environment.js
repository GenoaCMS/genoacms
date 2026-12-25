/**
 * The facts the CLI hands across the process boundary to Vite and SvelteKit (build.md BUILD.D-7). Only
 * defined values are set, so an unset key means "use the default lookup", never an empty string.
 *
 * @param {{ root: string, file?: string, target?: string, mode: 'development'|'production', noInline?: boolean, silentInline?: boolean }} facts
 * @returns {Record<string, string>}
 */
function genoaEnvironment ({ root, file, target, mode, noInline, silentInline }) {
  return {
    GENOA_PROJECT: root,
    GENOA_MODE: mode,
    ...(file === undefined ? {} : { GENOA_CONFIG: file }),
    ...(target === undefined ? {} : { GENOA_TARGET: target }),
    ...(noInline === true ? { GENOA_NO_INLINE: '1' } : {}),
    ...(silentInline === true ? { GENOA_SILENT_INLINE: '1' } : {})
  }
}

export { genoaEnvironment }
