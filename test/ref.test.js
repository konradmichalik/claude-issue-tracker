import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { parseRef, resolveOriginRepo } from '../lib/ref.js'

test('GH- and RM- keys are not mistaken for Jira keys', () => {
  assert.equal(parseRef('GH-22').tracker, 'github')
  assert.equal(parseRef('RM-110434').tracker, 'redmine')
  assert.equal(parseRef('GH-22').needsContext, true)
})

test('owner/repo#n parses to GitHub', () => {
  const ref = parseRef('owner/repo#22')
  assert.deepEqual([ref.tracker, ref.key, ref.owner, ref.repo, ref.number], ['github', 'GH-22', 'owner', 'repo', 22])
})

test('<host>#n parses to Redmine for a known host', () => {
  const ref = parseRef('forge.typo3.org#110434')
  assert.deepEqual([ref.tracker, ref.key, ref.host], ['redmine', 'RM-110434', 'forge.typo3.org'])
})

test('the ref written to the frontmatter parses back to the same document', () => {
  for (const input of ['https://github.com/o/r/issues/7', 'https://forge.typo3.org/issues/9', 'PROJ-1']) {
    const first = parseRef(input)
    assert.equal(parseRef(first.ref).filename, first.filename)
  }
})

test('a Jira key still resolves to Jira', () => {
  assert.equal(parseRef('PROJ-312').tracker, 'jira')
})

test('an origin URL with a trailing slash still names its GitHub repo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'i-ref-'))
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  spawnSync('git', ['remote', 'add', 'origin', 'https://github.com/owner/repo/'], { cwd: dir })
  assert.deepEqual(resolveOriginRepo(dir), { owner: 'owner', repo: 'repo' })
})

// A repo with the given origin and a fake `ssh` on PATH that, like `ssh -G`, prints the resolved
// hostname: the alias `github-work` points to github.com, `gitlab-work` to gitlab.com.
function withOrigin(url, check) {
  const dir = mkdtempSync(join(tmpdir(), 'i-ref-'))
  const bins = join(dir, 'bin')
  mkdirSync(bins)
  writeFileSync(join(bins, 'ssh'), '#!/bin/sh\nhost="$2"\ncase "$host" in github-work) host=github.com;; gitlab-work) host=gitlab.com;; esac\necho "user git"\necho "hostname $host"\n')
  chmodSync(join(bins, 'ssh'), 0o755)
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  spawnSync('git', ['remote', 'add', 'origin', url], { cwd: dir })
  const path = process.env.PATH
  process.env.PATH = `${bins}:${path}`
  try { check(dir) } finally { process.env.PATH = path }
}

test('an origin through an SSH host alias for github.com names its GitHub repo', () => {
  for (const url of ['git@github-work:owner/repo.git', 'github-work:owner/repo', 'ssh://git@github-work/owner/repo.git', 'ssh://git@github-work:22/owner/repo.git']) {
    withOrigin(url, dir => assert.deepEqual(resolveOriginRepo(dir), { owner: 'owner', repo: 'repo' }, url))
  }
})

test('an origin through an SSH host alias for another host is no GitHub repo', () => {
  withOrigin('git@gitlab-work:owner/repo.git', dir => assert.throws(() => resolveOriginRepo(dir), /keine GitHub-URL/))
})
