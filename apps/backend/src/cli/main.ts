import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { hashPassword } from 'better-auth/crypto'
import { and, eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { z } from 'zod'
import { maxPasswordLength, minPasswordLength } from '../auth.js'
import { connectDatabase, type Database } from '../db/database.js'
import { portClinicalData } from '../db/port-clinical-data.js'
import { seedDefaultReferences } from '../db/references-seed.js'
import {
  account,
  assistantWorkspace,
  attachment,
  attachmentCleanup,
  caseEvent,
  caseFinding,
  caseFindingDetail,
  clinic,
  clinicalDataTransfer,
  note,
  patientCard,
  patientCase,
  person,
  personChange,
  personClinical,
  personClinicalChange,
  referenceEntry,
  referenceEntrySpecialty,
  roles,
  session,
  user,
  verification,
  workspace,
  workspaceSeedImport,
  workspaceSelection,
} from '../db/schema.js'
import { HttpError } from '../http-error.js'
import { collectDeletedFiles, createAttachmentStorage } from '../patients/attachment-storage.js'
import { delivery, obgynCard, obgynDiagnoses, pregnancyCase } from '../specialties/obgyn/schema.js'
import { workspaceInput } from '../workspaces/workspace-input.js'
import { createWorkspace } from '../workspaces/workspace-operations.js'
import { OperatorError } from './operator-error.js'

const [command, ...args] = process.argv.slice(2)

function options<const Key extends string>(keys: readonly Key[]) {
  const definition = Object.fromEntries(keys.map(key => [key, { type: 'string' as const }]))
  try {
    return parseArgs({ args, options: definition }).values as Partial<Record<Key, string>>
  } catch {
    throw new OperatorError(`Invalid options. Available options: ${keys.map(key => `--${key}`).join(', ') || 'none'}.`)
  }
}

const accountInput = z.strictObject({
  role: z.enum(roles),
  email: z.email().toLowerCase(),
  name: z.string().trim().min(1).max(200),
  workspace: z.uuid().optional(),
})

async function createAccount(db: Database) {
  const parsed = accountInput.safeParse(options(['role', 'email', 'name', 'workspace']))
  if (!parsed.success) throw new OperatorError('Provide --role doctor|assistant, --email and --name.')
  const { role, email, name, workspace: workspaceId } = parsed.data
  if (role === 'assistant' && !workspaceId) throw new OperatorError('An assistant requires --workspace <id>.')
  if (role === 'doctor' && workspaceId) throw new OperatorError('Only assistant accounts take --workspace.')

  const password = process.env.MEDFICHA_ACCOUNT_PASSWORD ?? ''
  if (password.length < minPasswordLength || password.length > maxPasswordLength) {
    throw new OperatorError(
      `Set MEDFICHA_ACCOUNT_PASSWORD to a password of ${minPasswordLength}–${maxPasswordLength} characters.`,
    )
  }
  const id = randomUUID()
  const passwordHash = await hashPassword(password)

  await db.transaction(async tx => {
    if (workspaceId) {
      const [target] = await tx
        .select({ id: workspace.id })
        .from(workspace)
        .where(eq(workspace.id, workspaceId))
        .for('key share')
      if (!target) throw new OperatorError('The assigned workspace does not exist.')
    }
    const [created] = await tx
      .insert(user)
      .values({ id, email, name, role })
      .onConflictDoNothing()
      .returning({ id: user.id })
    if (!created) throw new OperatorError('An account with this email already exists.')
    await tx
      .insert(account)
      .values({ id: randomUUID(), accountId: id, providerId: 'credential', userId: id, password: passwordHash })
    if (workspaceId) await tx.insert(assistantWorkspace).values({ userId: id, workspaceId })
  })
  console.log(`Created ${role} account ${id}.`)
}

async function grantRegistryAdmin(db: Database) {
  const { owner } = options(['owner'])
  if (!owner) throw new OperatorError('Provide --owner <doctor account ID>.')
  await db.transaction(async tx => {
    await tx.execute(sql`lock table ${user} in share row exclusive mode`)
    const [assigned] = await tx.select({ id: user.id }).from(user).where(eq(user.isRegistryAdmin, true))
    if (assigned && assigned.id !== owner) throw new OperatorError('A registry administrator is already assigned.')
    const [doctor] = await tx
      .update(user)
      .set({ isRegistryAdmin: true })
      .where(and(eq(user.role, 'doctor'), eq(user.id, owner)))
      .returning({ id: user.id })
    if (!doctor) throw new OperatorError('The doctor account was not found.')
  })
  console.log('Registry administrator assigned.')
}

async function createWorkspaceForDoctor(db: Database) {
  const {
    owner,
    name,
    institution,
    clinic: clinicId,
    specialty,
    'default-case-type': defaultCaseType,
    'minimum-patient-age': minimumPatientAge,
  } = options(['owner', 'name', 'clinic', 'institution', 'specialty', 'default-case-type', 'minimum-patient-age'])
  if (!owner?.trim()) throw new OperatorError('Provide --owner <doctor account ID>.')
  if (clinicId && institution) throw new OperatorError('Provide either --clinic or --institution.')
  let linkedClinic = clinicId
  if (institution) {
    const [item] = await db
      .select({ id: clinic.id })
      .from(clinic)
      .where(and(eq(clinic.name, institution.trim()), eq(clinic.archived, false)))
    if (!item) throw new OperatorError('Choose an active clinic from the directory.')
    linkedClinic = item.id
  }
  const parsed = workspaceInput.safeParse({
    name,
    clinicId: linkedClinic,
    specialty,
    defaultCaseType,
    minimumPatientAge: minimumPatientAge === undefined ? undefined : Number(minimumPatientAge),
  })
  if (!parsed.success) {
    throw new OperatorError(
      'Provide --name, --specialty obgyn and --default-case-type general|pregnancy. Clinic and minimum age are optional.',
    )
  }
  const created = await createWorkspace(db, owner, parsed.data)
  console.log(`Created workspace ${created.id}.`)
}

async function clear(db: Database, all: boolean) {
  options([])
  const tables = [
    workspace,
    assistantWorkspace,
    workspaceSelection,
    workspaceSeedImport,
    person,
    patientCard,
    patientCase,
    caseEvent,
    note,
    attachment,
    personChange,
    personClinical,
    personClinicalChange,
    caseFinding,
    caseFindingDetail,
    clinicalDataTransfer,
    obgynCard,
    obgynDiagnoses,
    pregnancyCase,
    delivery,
  ]
  const preserved = [user, account, session, verification, referenceEntry, referenceEntrySpecialty, clinic]
  await db.transaction(async tx => {
    await tx.execute(sql`lock table ${workspace} in access exclusive mode`)
    await tx.execute(sql`insert into ${attachmentCleanup} ("storage_key")
      select ${attachment.storageKey} from ${attachment} on conflict do nothing`)
    await tx.update(attachmentCleanup).set({ after: new Date() })
    await tx.execute(sql`truncate table ${sql.join(all ? [...tables, ...preserved] : tables, sql`, `)}`)
  })
  const storage = createAttachmentStorage()
  if (await collectDeletedFiles(db, storage)) {
    throw new OperatorError('The database was cleared. Some attachment files are pending deletion.')
  }
  console.log(all ? 'Cleared all application data.' : 'Cleared workspace and patient data.')
}

async function run(db: Database) {
  switch (command) {
    case 'db:migrate':
      options([])
      await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) })
      await seedDefaultReferences(db)
      console.log('Applied database migrations.')
      break
    case 'db:port:clinical': {
      const dryRun = args.length === 1 && args[0] === '--dry-run'
      if (!dryRun) options([])
      const report = await portClinicalData(db, dryRun)
      for (const { patient, personId, cardId, chosen, different } of report.warnings) {
        console.warn(
          `Rh factor conflict for ${JSON.stringify(patient)} (patient ${personId}, card ${cardId}) — first ${chosen}, found ${different}.`,
        )
      }
      console.log(
        report.alreadyTransferred
          ? 'Clinical data already transferred.'
          : `${dryRun ? 'Preview' : 'Transfer complete'} — ${report.clinicalProfiles} patient profiles, ${report.findings} clinical entries, ${report.events} event keys, ${report.warnings.length} Rh factor conflicts.`,
      )
      break
    }
    case 'account:create':
      await createAccount(db)
      break
    case 'account:grant-registry-admin':
      await grantRegistryAdmin(db)
      break
    case 'workspace:create':
      await createWorkspaceForDoctor(db)
      break
    case 'db:clear:data':
      await clear(db, false)
      break
    case 'db:clear:all':
      await clear(db, true)
      break
    default:
      throw new OperatorError('Run an operator command from code/.')
  }
}

try {
  const db = connectDatabase({ direct: command === 'db:migrate' || command === 'db:port:clinical', max: 2 })
  try {
    await run(db)
  } finally {
    await db.$client.end()
  }
} catch (error) {
  const detail =
    error instanceof OperatorError ||
    (error instanceof HttpError && (error.status === 400 || error.status === 403 || error.status === 503))
      ? error.message
      : undefined
  console.error(detail ?? 'The database command failed. Check the database connection and migrations.')
  process.exitCode = 1
}
