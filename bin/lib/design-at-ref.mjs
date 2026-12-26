import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const git = (cwd, args, env = {}) => {
  const run = spawnSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
  })
  if (run.error) throw new Error(`git does not run: ${run.error.message}`)
  return { ok: run.status === 0, out: run.stdout.replace(/\n$/, ''), error: run.stderr.trim() }
}

const need = (result, message) => {
  if (!result.ok) throw new Error(result.error ? `${message}: ${result.error}` : message)
  return result.out
}

const FETCH = 'fetch the full history first (actions/checkout: fetch-depth: 0)'

/**
 * Checks the design folder out as it was where the work since `ref` started, into a temporary
 * folder, and calls `use` with it. That commit is the merge base of `ref` and HEAD, so a change made
 * on `ref` after a branch left it does not count as a change of the branch. `dir` is null when the
 * commit has no design folder. The working tree and the index of the repository are not touched.
 */
export const withDesignAt = (designDir, ref, use) => {
  const design = realpathSync(designDir)
  const root = need(git(design, ['rev-parse', '--show-toplevel']), `--base needs a git repository around ${designDir}`)
  const folder = need(git(design, ['rev-parse', '--show-prefix']), 'git gave no path for the design folder').replace(/\/$/, '')
  const target = git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`])
  if (!target.ok) throw new Error(`git knows no commit "${ref}": check the name, or ${FETCH}`)
  const merge = git(root, ['merge-base', 'HEAD', target.out])
  if (!merge.ok) throw new Error(`HEAD and "${ref}" have no common commit here: ${FETCH}`)
  const commit = merge.out

  const tree = `${commit}:${folder}`
  if (!git(root, ['cat-file', '-e', tree]).ok) return use({ commit, dir: null })
  const work = mkdtempSync(join(tmpdir(), 'irsim-base-'))
  try {
    // An index of its own, so git applies its filters (Git LFS, line ends) as in the working tree.
    const env = { GIT_INDEX_FILE: join(work, 'index') }
    const prefix = folder === '' ? [] : [`--prefix=${folder}/`]
    need(git(root, ['read-tree', ...prefix, tree], env), `git cannot read the design folder of ${commit}`)
    need(git(root, ['checkout-index', '--all', `--prefix=${join(work, 'tree')}/`], env), `git cannot check out the design folder of ${commit}`)
    const dir = join(work, 'tree', folder)
    return use({ commit, dir: existsSync(dir) ? dir : null })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
