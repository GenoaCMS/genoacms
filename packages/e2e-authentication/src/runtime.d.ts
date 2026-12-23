import type { AdapterRuntime, AuthenticationAdapter } from '@genoacms/contracts'
import type { SteppedOptions } from './descriptor.js'

declare const runtime: AdapterRuntime<SteppedOptions, AuthenticationAdapter>
export default runtime
