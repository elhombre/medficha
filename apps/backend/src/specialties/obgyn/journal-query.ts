import { z } from 'zod'

export const obgynJournalFilterFields = {
  leaveStartFrom: z.iso.date().optional().describe('Inclusive lower bound for calculated maternity leave start.'),
  leaveStartTo: z.iso.date().optional().describe('Inclusive upper bound for calculated maternity leave start.'),
  multiplePregnancy: z.enum(['true', 'false']).optional().describe('Show only observations with two or more fetuses.'),
}
