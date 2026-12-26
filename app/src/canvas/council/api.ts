/** Posts to a council route, and throws with the reason a person can read. */
export const postCouncil = async (url: string, body: unknown): Promise<void> => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (response.ok) return
  const answer = (await response.json().catch(() => null)) as { error?: unknown } | null
  throw new Error(typeof answer?.error === 'string' ? answer.error : 'irsim did not answer. Try again.')
}
