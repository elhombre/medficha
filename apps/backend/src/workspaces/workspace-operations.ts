import { and, asc, eq, exists } from 'drizzle-orm'
import type { z } from 'zod'
import type { Database, Transaction } from '../db/database.js'
import { assistantWorkspace, clinic, type roles, user, workspace, workspaceSelection } from '../db/schema.js'
import { badRequest, forbidden } from '../http-error.js'
import type { workspaceInput } from './workspace-input.js'

export type Actor = { id: string; role: (typeof roles)[number] }

const workspaceFields = {
  id: workspace.id,
  name: workspace.name,
  clinic: { id: clinic.id, name: clinic.name, archived: clinic.archived },
  specialty: workspace.specialty,
  defaultCaseType: workspace.defaultCaseType,
  minimumPatientAge: workspace.minimumPatientAge,
}

type WorkspaceValues = z.infer<typeof workspaceInput>

export function accessibleWorkspaces(db: Pick<Database, 'select'>, actor: Actor, workspaceId?: string) {
  const access =
    actor.role === 'doctor'
      ? eq(workspace.ownerId, actor.id)
      : exists(
          db
            .select({ userId: assistantWorkspace.userId })
            .from(assistantWorkspace)
            .where(and(eq(assistantWorkspace.userId, actor.id), eq(assistantWorkspace.workspaceId, workspace.id))),
        )

  return db
    .select(workspaceFields)
    .from(workspace)
    .leftJoin(clinic, eq(workspace.clinicId, clinic.id))
    .where(and(access, workspaceId ? eq(workspace.id, workspaceId) : undefined))
    .orderBy(asc(workspace.createdAt), asc(workspace.id))
}

async function checkClinic(tx: Transaction, clinicId: string | null) {
  if (!clinicId) return
  const [available] = await tx
    .select({ id: clinic.id })
    .from(clinic)
    .where(and(eq(clinic.id, clinicId), eq(clinic.archived, false)))
    .for('share')
  if (!available)
    throw badRequest({
      statusCode: 400,
      code: 'clinic_unavailable',
      message: 'Choose an active clinic.',
    })
}

export function createWorkspace(db: Database, ownerId: string, input: WorkspaceValues, select = false) {
  return db.transaction(async tx => {
    const [owner] = await tx
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.id, ownerId), eq(user.role, 'doctor')))
      .for('share')
    if (!owner) throw forbidden('A doctor account is required to create a workspace.')
    await checkClinic(tx, input.clinicId)

    const [created] = await tx
      .insert(workspace)
      .values({ ...input, ownerId: owner.id })
      .returning({ id: workspace.id })
    if (select) {
      await tx
        .insert(workspaceSelection)
        .values({ userId: owner.id, workspaceId: created.id })
        .onConflictDoUpdate({ target: workspaceSelection.userId, set: { workspaceId: created.id } })
    }
    const [item] = await accessibleWorkspaces(tx, { id: ownerId, role: 'doctor' }, created.id)
    return item
  })
}

export function editWorkspace(db: Database, actor: Actor, id: string, input: WorkspaceValues) {
  return db.transaction(async tx => {
    if (actor.role !== 'doctor') throw forbidden('Only the owner can change this workspace.')
    const [current] = await accessibleWorkspaces(tx, actor, id).for('update', { of: workspace })
    if (!current) throw forbidden('Only the owner can change this workspace.')
    if (input.clinicId !== (current.clinic?.id ?? null)) await checkClinic(tx, input.clinicId)
    await tx.update(workspace).set(input).where(eq(workspace.id, id))
    const [updated] = await accessibleWorkspaces(tx, actor, id)
    return updated
  })
}
