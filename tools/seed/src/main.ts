import { isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { connectDatabase } from 'backend/db'
import { z } from 'zod'
import { OperatorError } from './operator-error.js'
import { loadSeed, readSeed } from './seed.js'

const codeRoot = fileURLToPath(new URL('../../../', import.meta.url))
const args = process.argv.slice(2)

function options<const Key extends string>(keys: readonly Key[]) {
  const definition = Object.fromEntries(keys.map(key => [key, { type: 'string' as const }]))
  try {
    return parseArgs({ args, options: definition }).values as Partial<Record<Key, string>>
  } catch {
    throw new OperatorError(`Invalid options. Available options: ${keys.map(key => `--${key}`).join(', ') || 'none'}.`)
  }
}

try {
  const { file, workspace } = options(['file', 'workspace'])
  if (!file || !workspace || !z.uuid().safeParse(workspace).success) {
    throw new OperatorError('Provide --file <path> and --workspace <id>.')
  }
  const data = await readSeed(isAbsolute(file) ? file : resolve(codeRoot, file))
  const db = connectDatabase()
  try {
    const { cardCount, caseCount, alreadyLoaded } = await loadSeed(db, workspace, data)
    console.log(`${alreadyLoaded ? 'Already loaded' : 'Loaded'} ${cardCount} patient cards and ${caseCount} cases.`)
  } finally {
    await db.$client.end()
  }
} catch (error) {
  const detail = error instanceof OperatorError ? error.message : undefined
  console.error(detail ?? 'The seed command failed. Check the database connection and migrations.')
  process.exitCode = 1
}
