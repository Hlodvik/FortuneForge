import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { createDotnetAuditPlan, executeDotnetAudit } from '../audit-dotnet-dependencies.mjs'
import { readGameReleaseDefinitions, selectBackend, sharedBackendProject, sharedBackendProjects } from '../game-backend-projects.mjs'

const repository = fileURLToPath(new URL('../../', import.meta.url))
const portable = path => path.replaceAll('\\', '/')

async function fixture(t) {
  const temporary = await realpath(tmpdir())
  const root = await mkdtemp(join(temporary, 'ff-dotnet-audit-'))
  t.after(async () => {
    const child = relative(temporary, await realpath(root))
    assert.ok(child.startsWith('ff-dotnet-audit-') && !child.includes(sep))
    await rm(root, { recursive: true, force: true })
  })
  const files = []
  async function write(path, contents) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), contents)
    if (!files.includes(path)) files.push(path)
  }
  for (const kind of Object.keys(sharedBackendProjects)) {
    await write(portable(relative(root, sharedBackendProject(root, kind))), '<Project />')
  }
  await write('games/shared/FortuneForge.Games.Slots.Runtime/FortuneForge.Games.Slots.Runtime.csproj', '<Project />')
  await write('games/Alpha/src/FortuneForge.Games.Alpha/FortuneForge.Games.Alpha.csproj',
    '<Project><ProjectReference Include="../../../shared/FortuneForge.Games.Slots.Runtime/FortuneForge.Games.Slots.Runtime.csproj" /></Project>')
  await write('games/Beta/src/FortuneForge.Games.Beta/FortuneForge.Games.Beta.csproj', '<Project />')
  await write('games/Beta/server/GameComputeModule.cs', 'class PackageOwnedComputeModule {}')
  await write('games/Gamma/server/Gamma.csproj', '<Project />')
  await write('games/Alpha/game-release.json', JSON.stringify({ id: 'alpha', backend: { kind: 'packaged-game' } }))
  await write('games/Beta/game-release.json', JSON.stringify({ id: 'beta', backend: { kind: 'packaged-game' } }))
  await write('games/Gamma/game-release.json', JSON.stringify({ id: 'gamma', backend: { project: 'server/Gamma.csproj' } }))
  return { root, files, write }
}

test('covers every tracked project, declared release and retained source context without duplicate commands', async t => {
  const f = await fixture(t)
  const plan = await createDotnetAuditPlan(f.root, f.files)
  assert.equal(plan.trackedProjects, 7)
  assert.equal(plan.ordinaryProjects, 4)
  assert.equal(plan.declaredReleaseContexts, 3)
  assert.equal(plan.retainedClassicContexts, 1)
  assert.equal(plan.retainedComputeContexts, 1)
  assert.equal(plan.auditCommands, 8)
  assert.equal(new Set(plan.contexts.map(context => context.project + '\n' + context.gamePackage)).size, 8)
  assert.deepEqual(new Set(plan.contexts.map(context => context.project)), new Set(f.files.filter(file => file.endsWith('.csproj'))))
  const gamma = plan.contexts.find(context => context.project === 'games/Gamma/server/Gamma.csproj')
  assert.equal(gamma.gamePackage, null)
  assert.deepEqual(gamma.origins, ['ordinary', 'release:gamma'])
  for (const game of await readGameReleaseDefinitions(f.root)) {
    const selected = await selectBackend(f.root, game)
    assert.ok(plan.contexts.some(context => context.project === portable(relative(f.root, selected.project)) && context.gamePackage === selected.gamePackage))
  }
})

test('a current classic release shares one command with its retained context without changing either scope label', async t => {
  const f = await fixture(t)
  await f.write('games/Alpha/game-release.json', JSON.stringify({ id: 'alpha', backend: { kind: 'classic-slot' } }))
  const plan = await createDotnetAuditPlan(f.root, f.files)
  assert.equal(plan.auditCommands, 7)
  assert.equal(plan.declaredReleaseContexts, 3)
  const alpha = plan.contexts.find(context => context.origins.includes('release:alpha'))
  assert.deepEqual(alpha.origins, ['release:alpha', 'retained:classic-slot'])
})

test('discovery fails closed for an uncovered template, malformed selector, missing project or untracked declaration', async t => {
  for (const kind of ['classic-slot', 'game-compute']) {
    const f = await fixture(t)
    if (kind === 'classic-slot') await f.write('games/Alpha/src/FortuneForge.Games.Alpha/FortuneForge.Games.Alpha.csproj', '<Project />')
    else f.files.splice(f.files.indexOf('games/Beta/server/GameComputeModule.cs'), 1)
    await assert.rejects(createDotnetAuditPlan(f.root, f.files), /no dependency audit context/)
  }
  for (const kind of ['unknown', '__proto__']) {
    const f = await fixture(t)
    await f.write('games/Alpha/game-release.json', JSON.stringify({ id: 'alpha', backend: { kind } }))
    await assert.rejects(createDotnetAuditPlan(f.root, f.files), /Unknown backend release kind/)
    await assert.rejects(selectBackend(f.root, { directory: join(f.root, 'games/Alpha'), config: { backend: { kind } } }, true), /Unknown backend release kind/)
  }
  const f = await fixture(t)
  await assert.rejects(selectBackend(f.root, { directory: join(f.root, 'games', 'invalid-name'), config: { backend: { kind: 'packaged-game' } } }), /Invalid game package directory/)
  await assert.rejects(createDotnetAuditPlan(f.root, f.files.filter(file => !file.endsWith('/Alpha/game-release.json'))), /declarations must be tracked/)
  await f.write('games/Gamma/game-release.json', JSON.stringify({ id: 'gamma', backend: { project: 'server/Missing.csproj' } }))
  await assert.rejects(createDotnetAuditPlan(f.root, f.files), /ENOENT/)
})

test('rejects malformed or duplicate declarations and an existing custom project omitted from tracked inputs', async t => {
  for (const config of [null, { id: 'invalid/id', backend: { kind: 'packaged-game' } }, { id: 'beta', backend: { kind: 'packaged-game' } }]) {
    const f = await fixture(t)
    await f.write('games/Alpha/game-release.json', JSON.stringify(config))
    await assert.rejects(createDotnetAuditPlan(f.root, f.files), /unique valid game IDs/)
  }
  const f = await fixture(t)
  await f.write('games/Gamma/server/Untracked.csproj', '<Project />')
  f.files.splice(f.files.indexOf('games/Gamma/server/Untracked.csproj'), 1)
  await f.write('games/Gamma/game-release.json', JSON.stringify({ id: 'gamma', backend: { project: 'server/Untracked.csproj' } }))
  await assert.rejects(createDotnetAuditPlan(f.root, f.files), /must reference a tracked project/)
})

test('classic discovery ignores commented runtime references rather than inventing retained contexts', async t => {
  const f = await fixture(t)
  await f.write('games/Beta/src/FortuneForge.Games.Beta/FortuneForge.Games.Beta.csproj',
    '<Project><!-- <ProjectReference Include="../../../shared/FortuneForge.Games.Slots.Runtime/FortuneForge.Games.Slots.Runtime.csproj" /> --></Project>')
  assert.equal((await createDotnetAuditPlan(f.root, f.files)).retainedClassicContexts, 1)
})

test('backend selection preserves direct-path containment and assets-only behavior', async t => {
  const f = await fixture(t)
  const game = { directory: join(f.root, 'games', 'Gamma'), config: { backend: { project: '../Alpha/src/FortuneForge.Games.Alpha/FortuneForge.Games.Alpha.csproj' } } }
  await assert.rejects(selectBackend(f.root, game), /must be inside its declared/)
  game.config.backend.project = join(f.root, 'games/Gamma/server/Gamma.csproj')
  await assert.rejects(selectBackend(f.root, game), /Expected a relative release path/)
  assert.deepEqual(await selectBackend(f.root, game, true), { project: null, gamePackage: null })
  await symlink(join(f.root, 'games/Alpha'), join(f.root, 'games/Gamma/linked'), 'junction')
  game.config.backend.project = 'linked/src/FortuneForge.Games.Alpha/FortuneForge.Games.Alpha.csproj'
  await assert.rejects(selectBackend(f.root, game), /must be inside its declared/)
  for (const kind of Object.keys(sharedBackendProjects)) {
    assert.deepEqual(await selectBackend(f.root, { directory: join(f.root, 'games/Alpha'), config: { backend: { kind } } }),
      { project: sharedBackendProject(f.root, kind), gamePackage: 'Alpha' })
  }
})

test('each child uses its own GamePackage for implicit restore and auditing, leaving parent state untouched', async t => {
  const f = await fixture(t)
  const plan = await createDotnetAuditPlan(f.root, f.files)
  const environment = { PATH: 'test-path', GamePackage: 'WrongParent', GAMEPACKAGE: 'WrongCasing' }
  const before = { ...environment }
  const calls = []
  executeDotnetAudit(plan, { root: f.root, environment, log() {}, spawn(command, args, options) {
    calls.push({ command, args, options })
    return { status: 0 }
  } })
  assert.equal(calls.length, plan.auditCommands)
  assert.deepEqual(environment, before)
  for (const [index, call] of calls.entries()) {
    const context = plan.contexts[index]
    assert.equal(call.command, 'dotnet')
    assert.deepEqual(call.args, ['list', context.project, 'package', '--vulnerable', '--include-transitive'])
    assert.equal(call.options.stdio, 'inherit')
    assert.equal(call.options.cwd, f.root)
    assert.equal(call.options.env.PATH, environment.PATH)
    assert.equal(call.options.env.GamePackage, context.gamePackage ?? undefined)
    assert.equal(call.options.env.GAMEPACKAGE, undefined)
  }
})

test('audits every context and preserves a fatal verdict after command failures or launch errors', async t => {
  const f = await fixture(t)
  const plan = await createDotnetAuditPlan(f.root, f.files)
  const logs = []
  let calls = 0
  let ordinaryFailed = false, launcherFailed = false
  assert.throws(() => executeDotnetAudit(plan, { log: line => logs.push(line), spawn(_command, _args, options) {
    calls++
    if (!options.env.GamePackage && !ordinaryFailed) { ordinaryFailed = true; return { status: 1 } }
    if (options.env.GamePackage && !launcherFailed) { launcherFailed = true; return { error: new Error('tool unavailable') } }
    return { status: 0 }
  } }), /2 .NET dependency audits failed/)
  assert.equal(calls, plan.auditCommands)
  assert.equal(logs.filter(line => line.startsWith('AUDIT FAILED')).length, 2)
  assert.ok(ordinaryFailed && launcherFailed)
})

test('actual repository accounts for all projects and current versus retained contexts', async () => {
  const plan = await createDotnetAuditPlan(repository)
  assert.equal(plan.trackedProjects, 196)
  assert.equal(plan.ordinaryProjects, 193)
  assert.equal(plan.declaredReleaseContexts, 46)
  assert.equal(plan.retainedClassicContexts, 15)
  assert.equal(plan.retainedComputeContexts, 12)
  assert.equal(plan.auditCommands, 266)
  assert.equal(plan.contexts.filter(context => context.gamePackage !== null).length, 73)
  assert.deepEqual(plan.contexts.flatMap(context => context.origins.filter(origin => origin.startsWith('release:'))).sort(),
    (await readGameReleaseDefinitions(repository)).map(game => 'release:' + game.config.id).sort(), 'every declaration, including retired recovery packages, remains in audit scope')
  for (const kind of Object.keys(sharedBackendProjects)) {
    const project = portable(relative(repository, sharedBackendProject(repository, kind)))
    assert.ok(plan.contexts.some(context => context.project === project && context.gamePackage !== null), kind + ' has real dependency audit contexts')
  }
  const deploy = await readFile(join(repository, 'scripts/deploy-game.mjs'), 'utf8')
  assert.match(deploy, /selectBackend as selectBackendProject.*from '\.\/game-backend-projects\.mjs'/)
  assert.doesNotMatch(deploy, /const sharedBackendProjects|async function selectBackend/)
})

test('CI runs the tested full audit unconditionally and propagates its failure', async () => {
  const workflow = await readFile(join(repository, '.github/workflows/ci.yml'), 'utf8')
  const step = workflow.match(/      - name: Audit \.NET dependencies\r?\n([\s\S]*?)(?=\r?\n      - name:)/)?.[1]
  assert.ok(step)
  assert.equal(step.replaceAll('\r', '').trim(), "run: |\n          node --test scripts/tests/dotnet-dependency-audit.test.mjs\n          node scripts/audit-dotnet-dependencies.mjs")
})
