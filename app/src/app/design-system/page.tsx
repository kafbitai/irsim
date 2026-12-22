import { Suspense } from 'react'
import { DesignSystemPage } from '../../canvas/design-system/design-system-page'

export const dynamic = 'force-dynamic'

export default function Page() {
  return (
    <Suspense>
      <DesignSystemPage />
    </Suspense>
  )
}
