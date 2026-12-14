import { useState, type ReactNode } from 'react'
import { GenoaPage, GenoaProvider } from '@genoacms/react'
import { pageRefusal } from '@genoacms/demo-support/refusal'
import { pageName } from './env'
import { genoa } from './genoa'
import { RefusalUnlessDrafted } from './RefusalUnlessDrafted'

const page = await genoa.page(pageName)

const App = (): ReactNode => {
  const [refused, setRefused] = useState<string>()
  return (
    <GenoaProvider genoa={genoa}>
      <GenoaPage page={page} onrefused={setRefused} />
      {refused !== undefined &&
        <RefusalUnlessDrafted name={page.name} refusal={pageRefusal(page, refused)} />}
    </GenoaProvider>
  )
}

export { App }
