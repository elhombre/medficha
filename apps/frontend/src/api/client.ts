import type { paths } from './generated/schema'

export type WorkspaceInput = paths['/api/workspaces']['post']['requestBody']['content']['application/json']
export type Workspace = paths['/api/workspaces/{id}']['get']['responses'][200]['content']['application/json']
export type WorkspaceList = paths['/api/workspaces']['get']['responses'][200]['content']['application/json']

export type Clinic = paths['/api/clinics']['get']['responses'][200]['content']['application/json'][number]
export type ClinicEdit = paths['/api/clinics/{id}']['patch']['requestBody']['content']['application/json']

export type ReferenceEntry = paths['/api/references']['get']['responses'][200]['content']['application/json'][number]
export type ReferenceCatalog = ReferenceEntry['catalog']
export type ReferenceCreateInput = paths['/api/references']['post']['requestBody']['content']['application/json']
export type ReferenceUpdateInput = paths['/api/references/{id}']['patch']['requestBody']['content']['application/json']

type PatientListOperation = paths['/api/workspaces/{workspaceId}/patients']['get']
export type PatientList = PatientListOperation['responses'][200]['content']['application/json']
type PatientListParams = NonNullable<PatientListOperation['parameters']['query']>
export type PatientListProfileFilters = Omit<
  PatientListParams,
  'cohort' | 'search' | 'sort' | 'direction' | 'limit' | 'cursor'
>
export type PatientListQuery = {
  cohort: NonNullable<PatientListParams['cohort']>
  search: string
  sort: NonNullable<PatientListParams['sort']>
  direction: NonNullable<PatientListParams['direction']>
  filters?: PatientListProfileFilters
  limit?: number
  cursor?: string
}
export type PatientDetail =
  paths['/api/workspaces/{workspaceId}/patients/{cardId}']['get']['responses'][200]['content']['application/json']

type PatientRoute = paths['/api/workspaces/{workspaceId}/patients']
type CardEditorRoute = paths['/api/workspaces/{workspaceId}/patients/{cardId}/editing']
type ProfilePreviewRoute = paths['/api/workspaces/{workspaceId}/patients/{cardId}/editing/preview']['post']
type ObservationRoute = paths['/api/workspaces/{workspaceId}/patients/{cardId}/observations/{caseId}']
type NoteRoute = paths['/api/workspaces/{workspaceId}/patients/{cardId}/notes']
type ElectionResponse =
  paths['/api/workspaces/{workspaceId}/people/matches']['post']['responses'][200]['content']['application/json']
export type Person = ElectionResponse[number]
export type PersonInput =
  paths['/api/workspaces/{workspaceId}/people/matches']['post']['requestBody']['content']['application/json']
export type PersonLink = PatientRoute['post']['requestBody']['content']['application/json']
export type OwnPerson =
  paths['/api/workspaces/{workspaceId}/people']['get']['responses'][200]['content']['application/json'][number]
export type PersonDetail = paths['/api/people/{personId}']['get']['responses'][200]['content']['application/json']
export type PersonEditInput = paths['/api/people/{personId}']['patch']['requestBody']['content']['application/json']
export type PatientEditorData = CardEditorRoute['get']['responses'][200]['content']['application/json']
export type PatientEditorInput = CardEditorRoute['patch']['requestBody']['content']['application/json']
export type PersonSelection = ProfilePreviewRoute['requestBody']['content']['application/json']
export type CardConflict = ProfilePreviewRoute['responses'][409]['content']['application/json']
export type ObservationWrite = ObservationRoute['patch']['requestBody']['content']['application/json']
export type DeliveryWrite =
  paths['/api/workspaces/{workspaceId}/patients/{cardId}/observations/{caseId}/delivery']['patch']['requestBody']['content']['application/json']
export type EventWrite =
  paths['/api/workspaces/{workspaceId}/patients/{cardId}/observations/{caseId}/events']['post']['requestBody']['content']['application/json']
export type DiagnosisWrite =
  paths['/api/workspaces/{workspaceId}/patients/{cardId}/observations/{caseId}/diagnoses']['patch']['requestBody']['content']['application/json']['diagnoses']
export type NoteWrite = NoteRoute['post']['requestBody']['content']['application/json']
export type Note = PatientDetail['notes'][number]
export type Attachment = Note['attachments'][number]
type AttachmentUploadIntentInput =
  paths['/api/workspaces/{workspaceId}/patients/{cardId}/notes/{noteId}/attachments/upload-intent']['post']['requestBody']['content']['application/json']
type AttachmentUploadIntentResponse =
  paths['/api/workspaces/{workspaceId}/patients/{cardId}/notes/{noteId}/attachments/upload-intent']['post']['responses'][200]['content']['application/json']
type AttachmentCommitInput =
  paths['/api/workspaces/{workspaceId}/patients/{cardId}/notes/{noteId}/attachments/commit']['post']['requestBody']['content']['application/json']
export type DeletedPatients =
  paths['/api/workspaces/{workspaceId}/patients/deleted']['get']['responses'][200]['content']['application/json']
export type DeletedCardConflict = PatientRoute['post']['responses'][409]['content']['application/json']
type Id = PatientRoute['post']['responses'][201]['content']['application/json']

const rawApiBase = (import.meta.env.VITE_API_BASE as string | undefined)?.trim() || '/api'
const apiBase = rawApiBase.endsWith('/') && rawApiBase !== '/' ? rawApiBase.slice(0, -1) : rawApiBase

function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${apiBase}${normalized}`
}

function resolveUploadUrl(uploadUrl: string): string {
  if (/^https?:\/\//i.test(uploadUrl)) return uploadUrl
  if (/^https?:\/\//i.test(apiBase)) return new URL(uploadUrl, apiBase).href
  return uploadUrl
}

const workspacePath = (id: string) => `/workspaces/${encodeURIComponent(id)}`
const patientsPath = (id: string) => `${workspacePath(id)}/patients`
const cardPath = (id: string, card: string) => `${patientsPath(id)}/${encodeURIComponent(card)}`
const personPath = (id: string) => `/people/${encodeURIComponent(id)}`
const casePath = (id: string, card: string, observation: string) =>
  `${cardPath(id, card)}/observations/${encodeURIComponent(observation)}`
const notePath = (id: string, card: string, note: string) => `${cardPath(id, card)}/notes/${encodeURIComponent(note)}`
const filePath = (id: string, card: string, note: string, file: string) =>
  `${notePath(id, card, note)}/attachments/${encodeURIComponent(file)}`

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly data?: { code?: string; minimumAge?: number; fields?: string[] },
  ) {
    super(`Request failed with status ${status}.`)
  }
}

export function cardLinkConflict(error: unknown) {
  return error instanceof ApiError && error.data?.code === 'card_link_conflict' ? (error.data as CardConflict) : null
}

export function deletedCardConflict(error: unknown) {
  return error instanceof ApiError && error.data?.code === 'patient_card_deleted'
    ? (error.data as DeletedCardConflict)
    : null
}

async function request(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(apiUrl(path), {
    method,
    signal,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => undefined)
    throw new ApiError(response.status, data)
  }
  return response
}

async function json<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  return (await request(path, method, body, signal)).json()
}

async function send(path: string, method: string, body?: unknown) {
  await request(path, method, body)
}

export const api = {
  ownPeople: (ws: string, search: string, signal: AbortSignal) =>
    json<OwnPerson[]>(`${workspacePath(ws)}/people?${new URLSearchParams({ search })}`, 'GET', undefined, signal),
  matchPeople: (ws: string, input: PersonInput) => json<Person[]>(`${workspacePath(ws)}/people/matches`, 'POST', input),
  searchPeople: (search: string, signal: AbortSignal) =>
    json<Person[]>(`/people?${new URLSearchParams({ search })}`, 'GET', undefined, signal),
  person: (id: string, signal: AbortSignal) => json<PersonDetail>(personPath(id), 'GET', undefined, signal),
  editPerson: (id: string, values: PersonEditInput) => json<Id>(personPath(id), 'PATCH', values),
  createPatient: (ws: string, link: PersonLink) => json<Id>(patientsPath(ws), 'POST', link),
  patientEditor: (ws: string, card: string, signal: AbortSignal) =>
    json<PatientEditorData>(`${cardPath(ws, card)}/editing`, 'GET', undefined, signal),
  previewPatientProfile: (ws: string, card: string, selection: PersonSelection) =>
    json<PatientEditorData>(`${cardPath(ws, card)}/editing/preview`, 'POST', selection),
  savePatientEditor: (ws: string, card: string, values: PatientEditorInput) =>
    send(`${cardPath(ws, card)}/editing`, 'PATCH', values),
  deletedPatients: (ws: string, signal: AbortSignal) =>
    json<DeletedPatients>(`${patientsPath(ws)}/deleted`, 'GET', undefined, signal),
  restorePatient: (ws: string, card: string) => send(`${cardPath(ws, card)}/restore`, 'POST'),
  deletePatient: (ws: string, card: string) => send(cardPath(ws, card), 'DELETE'),

  createObservation: (ws: string, card: string, values: ObservationWrite) =>
    json<Id>(`${cardPath(ws, card)}/observations`, 'POST', values),
  editObservation: (ws: string, card: string, item: string, values: ObservationWrite) =>
    send(casePath(ws, card, item), 'PATCH', values),
  deleteObservation: (ws: string, card: string, item: string) => send(casePath(ws, card, item), 'DELETE'),
  editDelivery: (ws: string, card: string, item: string, values: DeliveryWrite) =>
    send(`${casePath(ws, card, item)}/delivery`, 'PATCH', values),
  editDiagnoses: (ws: string, card: string, item: string, diagnoses: DiagnosisWrite) =>
    send(`${casePath(ws, card, item)}/diagnoses`, 'PATCH', { diagnoses }),
  createEvent: (ws: string, card: string, item: string, values: EventWrite) =>
    json<Id>(`${casePath(ws, card, item)}/events`, 'POST', values),
  editEvent: (ws: string, card: string, item: string, event: string, values: EventWrite) =>
    send(`${casePath(ws, card, item)}/events/${encodeURIComponent(event)}`, 'PATCH', values),
  deleteEvent: (ws: string, card: string, item: string, event: string) =>
    send(`${casePath(ws, card, item)}/events/${encodeURIComponent(event)}`, 'DELETE'),

  createNote: (ws: string, card: string, values: NoteWrite) => json<Id>(`${cardPath(ws, card)}/notes`, 'POST', values),
  editNote: (ws: string, card: string, note: string, values: Omit<NoteWrite, 'caseId'>) =>
    send(notePath(ws, card, note), 'PATCH', values),
  deleteNote: (ws: string, card: string, note: string) => send(notePath(ws, card, note), 'DELETE'),
  async uploadFile(ws: string, card: string, note: string, file: File, replace?: string): Promise<Attachment> {
    const base = `${notePath(ws, card, note)}/attachments`
    const intentInput: AttachmentUploadIntentInput = {
      fileName: file.name,
      byteSize: file.size,
      ...(replace ? { replaceFileId: replace } : {}),
    }
    const intent = await json<AttachmentUploadIntentResponse>(`${base}/upload-intent`, 'POST', intentInput)
    const uploadTarget = resolveUploadUrl(intent.uploadUrl)
    let uploadResponse: Response
    try {
      uploadResponse = await fetch(uploadTarget, {
        method: intent.method,
        headers: intent.headers,
        body: file,
      })
    } catch {
      throw new ApiError(503, { code: 'attachment_storage_unavailable' })
    }
    if (!uploadResponse.ok) {
      const data = await uploadResponse.json().catch(() => undefined)
      throw new ApiError(uploadResponse.status, data)
    }
    const commitInput: AttachmentCommitInput = { uploadToken: intent.uploadToken }
    return json<Attachment>(`${base}/commit`, 'POST', commitInput)
  },
  deleteFile: (ws: string, card: string, note: string, file: string) => send(filePath(ws, card, note, file), 'DELETE'),
  attachmentUrl: (ws: string, card: string, note: string, file: string) =>
    apiUrl(`${filePath(ws, card, note, file)}/content`),

  clinics: (signal: AbortSignal) => json<Clinic[]>('/clinics', 'GET', undefined, signal),
  createClinic: (name: string) => json<Clinic>('/clinics', 'POST', { name }),
  editClinic: (id: string, input: ClinicEdit) => json<Clinic>(`/clinics/${encodeURIComponent(id)}`, 'PATCH', input),
  editWorkspace: (id: string, input: WorkspaceInput) => json<Workspace>(workspacePath(id), 'PATCH', input),

  workspaceReferences: (workspaceId: string, signal: AbortSignal) =>
    json<ReferenceEntry[]>(`${workspacePath(workspaceId)}/references`, 'GET', undefined, signal),
  references: (query?: { catalog?: ReferenceCatalog; specialty?: Workspace['specialty'] }, signal?: AbortSignal) => {
    const params = new URLSearchParams()
    if (query?.catalog) params.set('catalog', query.catalog)
    if (query?.specialty) params.set('specialty', query.specialty)
    const suffix = params.size ? `?${params}` : ''
    return json<ReferenceEntry[]>(`/references${suffix}`, 'GET', undefined, signal)
  },
  createReference: (input: ReferenceCreateInput) => json<ReferenceEntry>('/references', 'POST', input),
  editReference: (id: string, input: ReferenceUpdateInput) =>
    json<ReferenceEntry>(`/references/${encodeURIComponent(id)}`, 'PATCH', input),

  async workspaces(): Promise<WorkspaceList | null> {
    try {
      return await (await request('/workspaces')).json()
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null
      throw error
    }
  },
  async workspace(id: string): Promise<Workspace> {
    return (await request(`/workspaces/${encodeURIComponent(id)}`)).json()
  },
  async patients(workspaceId: string, query: PatientListQuery, signal: AbortSignal): Promise<PatientList> {
    const params = new URLSearchParams()
    for (const [name, value] of Object.entries(query.filters ?? {})) {
      if (value !== undefined) params.set(name, value)
    }
    params.set('cohort', query.cohort)
    params.set('search', query.search)
    params.set('sort', query.sort)
    params.set('direction', query.direction)
    if (query.limit !== undefined) params.set('limit', String(query.limit))
    if (query.cursor) params.set('cursor', query.cursor)
    return (await request(`${patientsPath(workspaceId)}?${params}`, 'GET', undefined, signal)).json()
  },
  async patient(workspaceId: string, cardId: string, signal: AbortSignal): Promise<PatientDetail> {
    return (
      await request(`${patientsPath(workspaceId)}/${encodeURIComponent(cardId)}`, 'GET', undefined, signal)
    ).json()
  },
  async createWorkspace(input: WorkspaceInput): Promise<Workspace> {
    return (await request('/workspaces', 'POST', input)).json()
  },
  async selectWorkspace(id: string): Promise<void> {
    await request(`/workspaces/${encodeURIComponent(id)}/selection`, 'PUT')
  },
  async signIn(email: string, password: string): Promise<void> {
    await request('/auth/sign-in/email', 'POST', { email, password })
  },
  async signOut(): Promise<void> {
    await request('/auth/sign-out', 'POST', {})
  },
}
