import { CouncilRoute } from '../../../../../canvas/council/council-route'

export default async function Page({ params }: { params: Promise<{ pageId: string; board: string }> }) {
  const { pageId, board } = await params
  return <CouncilRoute pageId={pageId} board={board} />
}
