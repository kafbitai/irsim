export const MAX_SECTION_DEPTH = 3
export const LAYOUT_MODES = ['wrap', 'grid', 'free', 'row', 'column', 'flow']
export const SECTION_COLORS = ['gray', 'blue', 'green', 'amber', 'purple', 'red']
const AREA = ['x', 'y', 'width', 'height']
const MAX_GAP = 400
const MAX_COLUMNS = 20

const isSet = (value) => value !== undefined && value !== null

/** The problem in the color of a section, or `null`. */
export const colorProblem = ({ id, color }) =>
  isSet(color) && !SECTION_COLORS.includes(color)
    ? {
        key: 'color',
        rule: 'section-color',
        message: `section ${id} has an unknown color ${JSON.stringify(color)}`,
        fix: `use one of ${SECTION_COLORS.join(', ')}, or remove color`,
      }
    : null

/** The problem in the stored area of a section, or `null`. The key is empty when it is not in one field. */
export const areaProblem = (section) => {
  const given = AREA.filter((key) => isSet(section[key]))
  const problem = (key, message, fix) => ({
    key,
    rule: 'section-area',
    message,
    fix: `${fix}, or remove x, y, width and height so the section fits its boards`,
  })
  if (given.length === 0) return null
  if (given.length < AREA.length) return problem('', `section ${section.id} needs x, y, width and height together`, 'set all four')
  if (!given.every((key) => Number.isFinite(section[key]))) {
    return problem('', `the area of section ${section.id} must be finite numbers`, 'set all four to numbers')
  }
  const small = ['width', 'height'].find((key) => section[key] < 1)
  return small ? problem(small, `section ${section.id} needs a width and height of at least 1`, `set ${small} to 1 or more`) : null
}

/**
 * A section of `canvas.json` without a color, an area or a layout that breaks the rules or is `null`, so one wrong
 * value does not block the other edits on its page. The same object when there is none.
 */
export const usableSection = (section) => {
  const badColor = colorProblem(section) !== null
  const badArea = areaProblem(section) !== null
  const badLayout = layoutProblems(section).length > 0
  const drops = (key, value) =>
    (key === 'color' && (badColor || value === null)) ||
    (key === 'layout' && (badLayout || value === null)) ||
    (AREA.includes(key) && (badArea || value === null))
  const entries = Object.entries(section)
  const kept = entries.filter(([key, value]) => !drops(key, value))
  return kept.length === entries.length ? section : Object.fromEntries(kept)
}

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
