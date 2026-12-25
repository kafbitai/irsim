import { ChangesRoute } from '../../../../../canvas/changes/changes-route'

export default async function Page({ params }: { params: Promise<{ pageId: string; board: string }> }) {
  const { pageId, board } = await params
  return <ChangesRoute pageId={pageId} board={board} />
}
