import { useState, type ReactNode } from 'react'
import { GenoaComposition, GenoaProvider } from '@genoacms/react'
import { compositionRefusal } from '@genoacms/demo-support/refusal'
import { compositionName } from './env'
import { genoa } from './genoa'
import { RefusalUnlessDrafted } from './RefusalUnlessDrafted'

const composition = await genoa.composition(compositionName)

const App = (): ReactNode => {
  const [refused, setRefused] = useState<string>()
  return (
    <GenoaProvider genoa={genoa}>
      <GenoaComposition composition={composition} onrefused={setRefused} />
      {refused !== undefined &&
        <RefusalUnlessDrafted name={composition.name} refusal={compositionRefusal(composition, refused)} />}
    </GenoaProvider>
  )
}

export { App }
