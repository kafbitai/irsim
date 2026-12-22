export const MAX_SECTION_DEPTH = 3
export const LAYOUT_MODES = ['wrap', 'grid', 'free', 'row', 'column', 'flow']
const MAX_GAP = 400
const MAX_COLUMNS = 20

/** Every problem in the `layout` of a section. A canvas edit and `irsim lint` both use these rules. */
export const layoutProblems = ({ id, layout }) => {
  if (layout === undefined || layout === null) return []
  const { mode, gap, columns } = layout
  const problems = []
  const add = (key, message, fix) => problems.push({ key: `layout.${key}`, rule: 'section-layout', message, fix })
  if (!LAYOUT_MODES.includes(mode)) {
    add('mode', `section ${id} has an unknown layout mode ${JSON.stringify(mode)}`, `use one of ${LAYOUT_MODES.join(', ')}, or remove layout`)
  }
  const gapFix = `set gap to a number from 0 to ${MAX_GAP}`
  if (gap === undefined) {
    if (mode === 'wrap') add('gap', `section ${id} has a wrap layout without a gap`, gapFix)
  } else if (typeof gap !== 'number' || !(gap >= 0 && gap <= MAX_GAP)) {
    add('gap', `the layout gap of section ${id} must be a number from 0 to ${MAX_GAP}`, gapFix)
  }
  if (columns !== undefined && !(Number.isInteger(columns) && columns >= 1 && columns <= MAX_COLUMNS)) {
    add('columns', `the layout columns of section ${id} must be an integer from 1 to ${MAX_COLUMNS}`, `set columns to an integer from 1 to ${MAX_COLUMNS}, or remove it`)
  }
  return problems
}

/**
 * The problem in the parent chain of a section, or `null`. A section under a cycle or under a section
 * with a missing parent has none of its own: the sections that hold the wrong link report it.
 */
export const parentProblem = ({ id, parent }, byId) => {
  if (parent === undefined || parent === null) return null
  const problem = (rule, message, fix) => ({ key: 'parent', rule, message, fix })
  if (!byId.has(parent)) {
    return problem('section-parent-missing', `section ${id} has no parent named ${parent}`, 'use an existing section id or remove parent')
  }
  const seen = new Set([id])
  let current = parent
  while (byId.has(current)) {
    if (current === id) return problem('section-cycle', `section ${id} is its own ancestor`, 'remove one parent link in the cycle')
    if (seen.has(current)) return null
    seen.add(current)
    current = byId.get(current).parent
  }
  return seen.size > MAX_SECTION_DEPTH
    ? problem('section-depth', `section ${id} is nested ${seen.size} levels, the limit is ${MAX_SECTION_DEPTH}`, `nest at most ${MAX_SECTION_DEPTH} levels`)
    : null
}
