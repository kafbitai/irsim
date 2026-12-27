export const OTHER_CLUSTER = 'Other'
export const MAX_CLUSTER_NAME = 60
/** Up to this many boards are readable as one group, so names split none of them. */
const MIN_LIMIT = 8

/** Words that name a state, theme, size or language of a screen. They count for no cluster. */
const STATE_WORDS = new Set(
  [
    'dark light',
    'phone mobile tablet desktop laptop landscape portrait responsive narrow wide compact tiny',
    'empty none loading error failed success disabled selected hover collapsed expanded default',
    'long many several unknown rtl ltr variant',
  ].flatMap((line) => line.split(' ')),
)

/** The words of a board name: `OAuth2SignIn` gives O, Auth, 2, Sign and In. Any other character separates words. */
export const wordsOf = (name) => name.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? []

/** The words that name the subject of a board: all but the state words. */
const subjectOf = (name) => wordsOf(name).filter((word) => !STATE_WORDS.has(word.toLowerCase()))

const keyOf = (name) => name.trim().toLowerCase().replace(/[\s_-]+/g, ' ')

/** The problem in the `cluster` of a board, or `null`. */
export const clusterProblem = ({ name, cluster }) => {
  if (cluster === undefined) return null
  const fix = `set cluster to a name of 1 to ${MAX_CLUSTER_NAME} characters, or remove it`
  if (typeof cluster !== 'string' || cluster.trim() === '') {
    return { key: 'cluster', rule: 'board-cluster', message: `the cluster of board ${name} must be a non-empty string`, fix }
  }
  return cluster.trim().length > MAX_CLUSTER_NAME
    ? { key: 'cluster', rule: 'board-cluster', message: `the cluster of board ${name} is longer than ${MAX_CLUSTER_NAME} characters`, fix }
    : null
}

const wordAt = (item, depth) => item.words[depth]?.toLowerCase()

/**
 * Splits `items` by the first word that they do not all share, and a group over `limit` boards again by its
 * next words. A split has to put half of the boards, or `limit` of them, in groups. A group has two boards or
 * more, and an eighth of `limit` when it comes from another group. The boards that are left stay together
 * under the words they share, and at the top level they go to `rest`.
 */
const groupsOf = (items, limit, named, rest) => {
  let base = 0
  const visit = (members, from, isTop) => {
    let depth = from
    const first = members[0]
    while (wordAt(first, depth) !== undefined && members.every((item) => wordAt(item, depth) === wordAt(first, depth))) depth += 1
    if (isTop) base = depth
    const keep = (list) => {
      if (isTop) rest.push(...list)
      else if (list.length > 0) named.push({ name: first.words.slice(base, depth).join(' '), items: list })
    }
    const byWord = new Map()
    for (const item of members) {
      const word = wordAt(item, depth)
      if (word === undefined) continue
      const group = byWord.get(word)
      if (group) group.push(item)
      else byWord.set(word, [item])
    }
    const smallest = isTop ? 2 : Math.max(2, Math.floor(limit / 8))
    const groups = [...byWord.values()].filter((group) => group.length >= smallest)
    const grouped = new Set(groups.flat())
    const isSplit = (isTop || members.length > limit) && grouped.size >= Math.min(members.length / 2, limit)
    if (!isSplit) return keep(members)
    for (const group of groups) visit(group, depth + 1, false)
    return keep(members.filter((item) => !grouped.has(item)))
  }
  visit(items, 0, true)
}

/**
 * The clusters of the boards of one section, or of the boards of a page that are in no section. The
 * `cluster` of a board names its cluster. The other boards are grouped by the first words of their names, without
 * state words and the words that all of them start with, when there are more than 8 boards. A frame that renders another board counts with the name of that board.
 * Clusters go in the order of their first board. The boards that match nothing are in the last one, `Other`.
 */
export const clustersOf = (boards) => {
  const clusters = new Map()
  const put = (name, items) => {
    const key = keyOf(name)
    const cluster = clusters.get(key)
    if (cluster) cluster.items.push(...items)
    else clusters.set(key, { name: name.trim().replace(/\s+/g, ' '), items: [...items] })
  }
  const loose = []
  boards.forEach((board, at) => {
    const item = { at, board }
    if (board.cluster !== undefined && clusterProblem(board) === null) put(board.cluster, [item])
    else loose.push({ ...item, words: subjectOf(typeof board.board === 'string' && board.board !== '' ? board.board : board.name) })
  })
  const named = []
  const subjects = loose.filter((item) => item.words.length > 0)
  const rest = loose.filter((item) => item.words.length === 0)
  if (subjects.length === 0 || boards.length <= MIN_LIMIT) rest.push(...subjects)
  else groupsOf(subjects, Math.max(MIN_LIMIT, 2 * Math.ceil(Math.sqrt(boards.length))), named, rest)
  for (const { name, items } of named) put(name, items)
  if (rest.length > 0) put(OTHER_CLUSTER, rest)
  const last = keyOf(OTHER_CLUSTER)
  return [...clusters]
    .map(([key, { name, items }]) => ({ key, name, items: items.sort((a, b) => a.at - b.at) }))
    .sort((a, b) => Number(a.key === last) - Number(b.key === last) || a.items[0].at - b.items[0].at)
    .map(({ name, items }) => ({ name, boards: items.map((item) => item.board) }))
}
