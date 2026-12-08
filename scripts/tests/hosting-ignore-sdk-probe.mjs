import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'

const [input, sdk] = process.argv.slice(2)
const requireSdk = createRequire(join(resolve(sdk), 'package.json'))
assert.equal(requireSdk('./package.json').version, '14.4.0', 'Use the release-pinned Firebase SDK')
const { listFiles } = requireSdk('./lib/listFiles.js')
for (const fixture of JSON.parse(readFileSync(input, 'utf8'))) {
  assert.ok(fixture.patterns.every(pattern => pattern.length <= 60000))
  const temporaryRoot = resolve(tmpdir())
  const root = mkdtempSync(join(temporaryRoot, 'fortuneforge-hosting-glob-'))
  assert.ok(root.startsWith(temporaryRoot + sep + 'fortuneforge-hosting-glob-'))
  try {
    const approvedAsset = fixture.paths.find(path => path.startsWith('assets/symbol-')) ?? fixture.paths.find(path => path.startsWith('assets/'))
    assert.ok(approvedAsset)
    const strays = ['rogue-top.js', 'assets/rogue.js', 'assets/s-rogue.js', 'assets/.private',
      'assets/never-approved/secret.json', 'assets/deep/rogue.js', 'assets/symbol-unapproved.cache/secret.txt',
      approvedAsset + '.unapproved']
    for (const path of [...fixture.paths, ...strays]) {
      const target = resolve(root, path)
      assert.ok(target.startsWith(root + sep), 'Fixture path stays inside its own temporary directory')
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, '')
    }
    const actual = new Set(listFiles(root, fixture.patterns))
    const expected = new Set(fixture.paths)
    const missing = [...expected].filter(path => !actual.has(path))
    const leaked = [...actual].filter(path => !expected.has(path))
    assert.equal(missing.length, 0, `${fixture.name}: missing ${missing.slice(0, 3)}`)
    assert.equal(leaked.length, 0, `${fixture.name}: leaked ${leaked.slice(0, 3)}`)
    console.log(`PASS: Firebase SDK exact selection (${fixture.name}, ${fixture.paths.length} approved files; injected files excluded)`)
  } finally {
    assert.ok(root.startsWith(temporaryRoot + sep + 'fortuneforge-hosting-glob-'))
    rmSync(root, { recursive: true, force: true })
  }
}
