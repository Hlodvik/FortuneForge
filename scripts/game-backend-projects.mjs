import { readFile, readdir, realpath } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'

export const sharedBackendProjects = Object.freeze({
  'classic-slot': 'FortuneForge.Games.ClassicSlot.Server',
  'packaged-game': 'FortuneForge.Games.PackagedGame.Server',
  'game-compute': 'FortuneForge.Games.GameCompute.Server',
})

export function sharedBackendProject(repository, kind) {
  const name = sharedBackendProjects[kind]
  if (!Object.hasOwn(sharedBackendProjects, kind)) throw new Error('Unknown backend release kind: ' + kind)
  return join(repository, 'games', 'shared', name, name + '.csproj')
}

export async function resolveWithin(directory, path) {
  if (typeof path !== 'string' || !path || isAbsolute(path)) throw new Error('Expected a relative release path')
  const resolved = await realpath(resolve(directory, path))
  const child = relative(directory, resolved)
  if (!child || isAbsolute(child) || child === '..' || child.startsWith('..' + sep)) {
    throw new Error('Release path must be inside its declared game or frontend directory: ' + path)
  }
  return resolved
}

export async function readGameReleaseDefinitions(repository) {
  const root = join(repository, 'games')
  const directories = (await readdir(root, { withFileTypes: true })).filter(item => item.isDirectory())
  const definitions = await Promise.all(directories.map(async item => {
    const directory = join(root, item.name)
    let config
    try { config = JSON.parse(await readFile(join(directory, 'game-release.json'), 'utf8')) }
    catch (error) { if (error.code === 'ENOENT') return null; throw error }
    return { directory: await realpath(directory), config }
  }))
  return definitions.filter(Boolean)
}

export async function selectBackend(repository, game, assetsOnly = false) {
  const backendKind = game.config.backend?.kind
  const shared = backendKind !== undefined
  if (shared && !Object.hasOwn(sharedBackendProjects, backendKind)) throw new Error('Unknown backend release kind: ' + backendKind)
  const gamePackage = shared ? basename(game.directory) : null
  if (gamePackage && !/^[A-Z][A-Za-z0-9]*$/.test(gamePackage)) throw new Error('Invalid game package directory')
  const project = assetsOnly ? null : shared
    ? sharedBackendProject(repository, backendKind)
    : await resolveWithin(game.directory, game.config.backend?.project)
  return { project, gamePackage }
}
