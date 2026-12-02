import { Group, Text, Tooltip } from '@mantine/core'
import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, number } from '../i18n'
import { type Event, eventStatuses, formatGestation, type Pregnancy } from './patient-format'

function parseIsoDay(iso: string): number {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number)
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000)
}

type MarkerTone = 'reg' | 'done' | 'scheduled' | 'target' | 'warning' | 'risk' | 'edd'

type Milestone = {
  id: string
  week: number
  label: string
  chipText: string
  tooltip: string
  tone: MarkerTone
  done?: boolean
}

function clamp(val: number, min: number, max: number) {
  return Math.min(max, Math.max(min, val))
}

function pickPrimaryEvent(events: Event[], code: string): Event | undefined {
  const matching = events.filter(event => event.eventType === code)
  if (!matching.length) return undefined
  return (
    matching.find(event => event.source === 'manual' && event.status === 'completed') ??
    matching.find(event => event.source === 'manual' && event.status === 'scheduled') ??
    matching.find(event => event.source === 'manual') ??
    matching[0]
  )
}

export function PregnancyTimelineBar({ pregnancy, asOf }: { pregnancy: Pregnancy; asOf: string }) {
  const { t } = useTranslation()
  const { timeline } = pregnancy
  if (!timeline) return null

  const currentGestation = timeline.gestation ?? pregnancy.calculatedGestationAtDelivery ?? null
  const currentWeeks = currentGestation ? currentGestation.weeks + currentGestation.days / 7 : null
  const maxWeeks = currentWeeks !== null && currentWeeks > 40 ? Math.max(42, Math.ceil(currentWeeks + 0.5)) : 40
  const isCompleted = pregnancy.status !== 'active'

  const lmpDay =
    pregnancy.regDate && pregnancy.regWeeks !== null
      ? parseIsoDay(pregnancy.regDate) - (pregnancy.regWeeks * 7 + (pregnancy.regDays ?? 0))
      : timeline.gestation && timeline.gestationDate
        ? parseIsoDay(timeline.gestationDate) - (timeline.gestation.weeks * 7 + timeline.gestation.days)
        : parseIsoDay(timeline.edd) - 280

  const dateToWeek = (iso: string | null | undefined) => (iso ? (parseIsoDay(iso) - lmpDay) / 7 : null)
  const pct = (week: number) => `${(clamp(week, 0, maxWeeks) / maxWeeks) * 100}%`

  const milestones: Milestone[] = []

  // 1. Registration milestone
  const regWeek =
    pregnancy.regWeeks !== null ? pregnancy.regWeeks + (pregnancy.regDays ?? 0) / 7 : dateToWeek(pregnancy.regDate)
  if (regWeek !== null && regWeek >= 0) {
    const regGestation =
      pregnancy.regWeeks !== null
        ? formatGestation({ weeks: pregnancy.regWeeks, days: pregnancy.regDays ?? undefined })
        : formatGestation({ weeks: Math.floor(regWeek), days: Math.round((regWeek % 1) * 7) })
    milestones.push({
      id: 'reg',
      week: regWeek,
      label: t('Registration'),
      chipText: `${t('Registration')} · ${regGestation}`,
      tooltip: [t('Registration'), regGestation, pregnancy.regDate && formatDate(pregnancy.regDate)]
        .filter(Boolean)
        .join(' · '),
      tone: 'reg',
    })
  }

  // 2. First screening PC
  const screening = pickPrimaryEvent(pregnancy.events, 'first_screening_pc')
  if (screening) {
    const screeningDate = screening.actualStartDate ?? screening.scheduledDate ?? screening.targetStartDate
    const screeningWeek = dateToWeek(screeningDate) ?? 12
    const overdue =
      screening.status === 'no_show' ||
      Boolean(
        screeningDate &&
          screeningDate < asOf &&
          (screening.status === 'scheduled' || screening.status === 'target' || !screening.status),
      )
    const tone: MarkerTone =
      screening.status === 'completed'
        ? 'done'
        : overdue
          ? 'warning'
          : screening.status === 'scheduled'
            ? 'scheduled'
            : 'target'
    const statusLabel =
      overdue && screening.status !== 'no_show'
        ? t('Follow up on outcome')
        : screening.status
          ? t(eventStatuses[screening.status])
          : null
    milestones.push({
      id: 'screening',
      week: clamp(screeningWeek, 0, maxWeeks),
      label: t('1st screening PC'),
      chipText: [t('1st screening PC'), statusLabel].filter(Boolean).join(' · '),
      tooltip: [t('1st screening PC'), statusLabel, screeningDate && formatDate(screeningDate)]
        .filter(Boolean)
        .join(' · '),
      tone,
      done: screening.status === 'completed',
    })
  }

  // 3. Maternity leave / ELN (28 wk for multiple, 30 wk for singleton)
  const leaveWeek = pregnancy.fetusCount > 1 ? 28 : 30
  const leaveEvent = pregnancy.events.find(
    event => event.eventType === 'maternity_leave' && event.status === 'completed',
  )
  const leaveDone = Boolean(leaveEvent)
  const leaveDate = leaveEvent?.actualStartDate ?? timeline.leaveStart
  const leaveWeekFormatted = t('weekShort', { number: number(leaveWeek) })
  milestones.push({
    id: 'leave',
    week: leaveWeek,
    label: t('Maternity leave'),
    chipText: `${t('Maternity leave')} · ${leaveWeekFormatted}`,
    tooltip: [
      `${t('Maternity leave')} (${leaveWeekFormatted})`,
      leaveDone ? t('Completed') : t('Calculated target'),
      leaveDate && formatDate(leaveDate),
    ]
      .filter(Boolean)
      .join(' · '),
    tone: leaveDone ? 'done' : 'target',
    done: leaveDone,
  })

  // 4. TMK window (34–36 wk) when highRisk or any TMK event exists
  const tmkEvents = pregnancy.events.filter(event => event.eventType === 'tmk')
  const showTmk = pregnancy.highRisk || tmkEvents.length > 0
  if (showTmk) {
    const manualTmk = pickPrimaryEvent(
      tmkEvents.filter(event => event.source === 'manual'),
      'tmk',
    )
    const systemTmk = tmkEvents.find(event => event.source === 'system')
    const hasManualProgress = tmkEvents.some(
      event => event.source === 'manual' && (event.status === 'scheduled' || event.status === 'completed'),
    )
    const manualTmkTarget = manualTmk?.scheduledDate ?? manualTmk?.targetStartDate
    const tmkOverdue = manualTmk
      ? manualTmk.status === 'no_show' ||
        Boolean(
          manualTmkTarget &&
            manualTmkTarget < asOf &&
            (manualTmk.status === 'scheduled' || manualTmk.status === 'target'),
        )
      : Boolean(systemTmk?.targetStartDate && systemTmk.targetStartDate < asOf && !hasManualProgress)

    const tmkDone = manualTmk?.status === 'completed'
    const tmkScheduled = manualTmk?.status === 'scheduled' && !tmkOverdue
    const tmkTone: MarkerTone = tmkDone ? 'done' : tmkOverdue ? 'warning' : tmkScheduled ? 'scheduled' : 'risk'
    const tmkDate = manualTmk?.actualStartDate ?? manualTmk?.scheduledDate ?? systemTmk?.targetStartDate
    const tmkStatusText = tmkDone
      ? t('Completed')
      : tmkOverdue
        ? t('Follow up on outcome')
        : tmkScheduled
          ? t('Scheduled')
          : t('{{range}} gestational weeks', { range: '34–36' })
    milestones.push({
      id: 'tmk',
      week: 35,
      label: t('Telemedicine consultation'),
      chipText: `${t('Telemedicine consultation')} · ${tmkDone ? t('Completed') : t('{{range}} gestational weeks', { range: '34–36' })}`,
      tooltip: [
        t('Telemedicine consultation'),
        t('{{range}} gestational weeks', { range: '34–36' }),
        tmkStatusText !== t('{{range}} gestational weeks', { range: '34–36' }) ? tmkStatusText : null,
        tmkDate && formatDate(tmkDate),
      ]
        .filter(Boolean)
        .join(' · '),
      tone: tmkTone,
      done: tmkDone,
    })
  }

  // 5. EDD (40 wk)
  milestones.push({
    id: 'edd',
    week: 40,
    label: t('Estimated due date'),
    chipText: `${t('Est. due date')} · ${formatDate(timeline.edd, 'short')}`,
    tooltip: `${t('Estimated due date')} (${t('weekShort', { number: number(40) })}) · ${formatDate(timeline.edd)}`,
    tone: 'edd',
  })

  const trimester = currentGestation ? (currentGestation.weeks < 14 ? 1 : currentGestation.weeks < 28 ? 2 : 3) : null
  const ticks = maxWeeks > 40 ? [0, 14, 28, 40, maxWeeks] : [0, 14, 28, 40]
  const currentPercent = currentWeeks !== null ? (clamp(currentWeeks, 0, maxWeeks) / maxWeeks) * 100 : 0

  return (
    <figure
      className="pregnancy-timeline"
      data-completed={isCompleted || undefined}
      aria-label={t('Pregnancy timeline')}
    >
      <Group justify="space-between" align="baseline" gap="xs" wrap="wrap">
        <Group gap="xs" align="baseline">
          {currentGestation && (
            <Text size="sm" fw={700} className="pregnancy-timeline-current">
              {formatGestation(currentGestation)}
            </Text>
          )}
          {trimester && (
            <Text size="xs" c="dimmed">
              {t('Trimester {{number}}', { number: number(trimester) })}
            </Text>
          )}
        </Group>
        <Text size="xs" c="dimmed">
          {t('Est. due date')}:{' '}
          <Text component="span" size="xs" fw={600} c="var(--mantine-color-text)">
            {formatDate(timeline.edd)}
          </Text>
        </Text>
      </Group>

      <div className="pregnancy-timeline-track-wrap">
        <div className="pregnancy-timeline-track">
          <div className="pregnancy-trimester pregnancy-trimester-1" style={{ width: pct(14) }}>
            <span className="pregnancy-trimester-label" aria-hidden="true">
              I
            </span>
          </div>
          <div className="pregnancy-trimester pregnancy-trimester-2" style={{ width: pct(14) }}>
            <span className="pregnancy-trimester-label" aria-hidden="true">
              II
            </span>
          </div>
          <div className="pregnancy-trimester pregnancy-trimester-3" style={{ width: pct(12) }}>
            <span className="pregnancy-trimester-label" aria-hidden="true">
              III
            </span>
          </div>
          {maxWeeks > 40 && (
            <div className="pregnancy-trimester pregnancy-trimester-post" style={{ width: pct(maxWeeks - 40) }} />
          )}

          {showTmk && (
            <div className="pregnancy-tmk-window" style={{ left: pct(34), width: pct(2) }} aria-hidden="true" />
          )}

          {currentWeeks !== null && (
            <div className="pregnancy-timeline-progress" style={{ width: `${currentPercent}%` }} aria-hidden="true" />
          )}
        </div>

        <div className="pregnancy-timeline-markers">
          {milestones.map(milestone => (
            <Tooltip
              key={milestone.id}
              label={milestone.tooltip}
              position="top"
              withArrow
              events={{ hover: true, focus: true, touch: true }}
              zIndex={250}
            >
              <button
                type="button"
                className="pregnancy-milestone-pin"
                data-tone={milestone.tone}
                data-done={milestone.done || undefined}
                style={{ left: pct(milestone.week) }}
                aria-label={milestone.tooltip}
              >
                <span className="pregnancy-milestone-dot" aria-hidden="true">
                  {milestone.done && <Check size={9} strokeWidth={2.75} />}
                </span>
              </button>
            </Tooltip>
          ))}

          {currentWeeks !== null && currentGestation && (
            <Tooltip
              label={`${t(isCompleted ? 'Gestation at outcome' : 'Current gestation')}: ${formatGestation(currentGestation)}`}
              position="top"
              withArrow
              events={{ hover: true, focus: true, touch: true }}
              zIndex={255}
            >
              <button
                type="button"
                className="pregnancy-current-pin"
                style={{ left: `${currentPercent}%` }}
                aria-label={`${t(isCompleted ? 'Gestation at outcome' : 'Current gestation')}: ${formatGestation(currentGestation)}`}
              />
            </Tooltip>
          )}
        </div>

        <div className="pregnancy-timeline-scale" aria-hidden="true">
          {ticks.map(week => (
            <span
              key={week}
              className="pregnancy-scale-tick"
              data-edge={week === 0 ? 'start' : week === maxWeeks ? 'end' : undefined}
              style={{ left: pct(week) }}
            >
              {number(week)}
            </span>
          ))}
        </div>
      </div>

      <ul className="pregnancy-timeline-legend">
        {milestones.map(milestone => (
          <li
            key={milestone.id}
            className="pregnancy-legend-chip"
            data-tone={milestone.tone}
            data-done={milestone.done || undefined}
          >
            <span className="pregnancy-legend-swatch" aria-hidden="true">
              {milestone.done && <Check size={9} strokeWidth={2.75} />}
            </span>
            <span>{milestone.chipText}</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}
