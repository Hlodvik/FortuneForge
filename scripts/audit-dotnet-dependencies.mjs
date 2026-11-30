import { spawnSync } from 'node:child_process'
import { readFile, realpath } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isGameId } from './game-release-activation.mjs'
import { readGameReleaseDefinitions, selectBackend, sharedBackendProject, sharedBackendProjects } from './game-backend-projects.mjs'

const repository = fileURLToPath(new URL('../', import.meta.url))
const portable = path => path.replaceAll('\\', '/')

export function trackedAuditFiles(root) {
  const result = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', windowsHide: true })
  if (result.error || result.status !== 0) throw new Error('Unable to enumerate tracked .NET audit inputs', { cause: result.error })
  return result.stdout.split('\0').filter(Boolean)
}

/** Dependency coverage only: retained template contexts are not release or build certification. */
export async function createDotnetAuditPlan(root = repository, trackedFiles = trackedAuditFiles(root)) {
  root = await realpath(root)
  const files = new Set(trackedFiles.map(portable))
  const projects = [...files].filter(path => path.endsWith('.csproj')).sort()
  if (!projects.length) throw new Error('The .NET audit inventory is empty')
  const projectSet = new Set(projects)
  const launchers = new Set(Object.keys(sharedBackendProjects).map(kind => portable(relative(root, sharedBackendProject(root, kind)))))
  const contexts = new Map()
  async function add(project, gamePackage, origin) {
    const actual = await realpath(project)
    const child = relative(root, actual)
    if (!child || isAbsolute(child) || child === '..' || child.startsWith('..' + sep)) throw new Error('Audit project must stay inside the repository')
    const path = portable(child)
    if (!projectSet.has(path)) throw new Error('Audit context must reference a tracked project: ' + path)
    if (launchers.has(path) && !/^[A-Z][A-Za-z0-9]*$/.test(gamePackage ?? '')) throw new Error('A shared launcher requires a valid GamePackage audit context')
    const key = path + '\n' + (gamePackage ?? '')
    const prior = contexts.get(key)
    if (prior) prior.origins.push(origin)
    else contexts.set(key, { project: path, gamePackage, origins: [origin] })
  }
  for (const project of projects) if (!launchers.has(project)) await add(resolve(root, project), null, 'ordinary')

  const declarations = await readGameReleaseDefinitions(root)
  const ids = new Set()
  for (const game of declarations) {
    const declaration = portable(relative(root, resolve(game.directory, 'game-release.json')))
    if (!files.has(declaration)) throw new Error('Release audit declarations must be tracked: ' + declaration)
    if (!isGameId(game.config?.id) || ids.has(game.config.id)) throw new Error('Release audit declarations require unique valid game IDs')
    ids.add(game.config.id)
    const selected = await selectBackend(root, game)
    await add(selected.project, selected.gamePackage, 'release:' + game.config.id)
  }
  const declaredPaths = new Set(declarations.map(game => portable(relative(root, resolve(game.directory, 'game-release.json')))))
  for (const file of files) if (/^games\/[^/]+\/game-release\.json$/.test(file) && !declaredPaths.has(file)) {
    throw new Error('A tracked release declaration was not discovered: ' + file)
  }

  const slotRuntime = resolve(root, 'games/shared/FortuneForge.Games.Slots.Runtime/FortuneForge.Games.Slots.Runtime.csproj')
  for (const project of projects) {
    const match = project.match(/^games\/([A-Z][A-Za-z0-9]*)\/src\/FortuneForge\.Games\.\1\/FortuneForge\.Games\.\1\.csproj$/)
    if (!match) continue
    const source = (await readFile(resolve(root, project), 'utf8')).replace(/<!--[\s\S]*?-->/g, '')
    const references = [...source.matchAll(/<ProjectReference\b[^>]*\bInclude=["']([^"']+)["']/g)]
    if (!references.some(([, include]) => resolve(dirname(resolve(root, project)), include.replaceAll('\\', '/')) === slotRuntime)) continue
    const selected = await selectBackend(root, { directory: resolve(root, 'games', match[1]), config: { backend: { kind: 'classic-slot' } } })
    await add(selected.project, selected.gamePackage, 'retained:classic-slot')
  }
  for (const file of files) {
    const match = file.match(/^games\/([A-Z][A-Za-z0-9]*)\/server\/GameComputeModule\.cs$/)
    if (!match) continue
    const selected = await selectBackend(root, { directory: resolve(root, 'games', match[1]), config: { backend: { kind: 'game-compute' } } })
    await add(selected.project, selected.gamePackage, 'retained:game-compute')
  }
  for (const project of projects) if (![...contexts.values()].some(context => context.project === project)) {
    throw new Error('Tracked project has no dependency audit context: ' + project)
  }
  const audits = [...contexts.values()].sort((a, b) => a.project.localeCompare(b.project) || (a.gamePackage ?? '').localeCompare(b.gamePackage ?? ''))
  return { trackedProjects: projects.length, ordinaryProjects: audits.filter(context => context.origins.includes('ordinary')).length,
    declaredReleaseContexts: audits.filter(context => context.origins.some(origin => origin.startsWith('release:'))).length,
    retainedClassicContexts: audits.filter(context => context.origins.includes('retained:classic-slot')).length,
    retainedComputeContexts: audits.filter(context => context.origins.includes('retained:game-compute')).length,
    auditCommands: audits.length, contexts: audits }
}

export function executeDotnetAudit(plan, { root = repository, spawn = spawnSync, log = console.log, environment = process.env } = {}) {
  const failures = []
  for (const context of plan.contexts) {
    const env = Object.fromEntries(Object.entries(environment).filter(([key]) => key.toLowerCase() !== 'gamepackage'))
    if (context.gamePackage) env.GamePackage = context.gamePackage
    log(`AUDIT ${context.project}${context.gamePackage ? ' [GamePackage=' + context.gamePackage + ']' : ''} (${context.origins.join(', ')})`)
    const result = spawn('dotnet', ['list', context.project, 'package', '--vulnerable', '--include-transitive'],
      { cwd: root, env, stdio: 'inherit', windowsHide: true })
    if (result.error || result.status !== 0) {
      const message = `${context.project}${context.gamePackage ? ' [' + context.gamePackage + ']' : ''}: ${result.error?.message ?? 'exit ' + result.status}`
      log('AUDIT FAILED ' + message)
      failures.push(message)
    }
  }
  if (failures.length) throw new AggregateError(failures.map(message => new Error(message)), `${failures.length} .NET dependency audits failed:\n${failures.join('\n')}`)
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2)
  if (args.length && (args.length !== 1 || args[0] !== '--plan')) throw new Error('Usage: node scripts/audit-dotnet-dependencies.mjs [--plan]')
  const plan = await createDotnetAuditPlan()
  if (args[0] === '--plan') console.log(JSON.stringify(plan, null, 2))
  else {
    console.log(`Auditing ${plan.trackedProjects} tracked projects in ${plan.auditCommands} dependency contexts; retained templates are not current release/build certification.`)
    executeDotnetAudit(plan)
  }
}
