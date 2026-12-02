# Prepared JSON import

Prepare your data in a UTF-8 JSON file outside the repository. The importer accepts the current format with `version` set to `1` and a nonempty `patients` array. Extra keys and unsupported versions are rejected.

[Version 1 JSON example](../examples/patient-import.v1.json)

## Patient entries

| Object | Fields |
| --- | --- |
| `person` | `lastName`, `firstName`, and `birthDate` are required. `patronymic`, `surnameHistory`, and `contactPhone` are optional |
| `card` | Optional `localRecordNumber`, `tags`, `rhFactor` (`positive` or `negative`), and up to five `customFields` with `label` and `value` |
| `cases` | Array of observations for the same card. An empty array creates a card without observations |

Use calendar dates in `YYYY-MM-DD` format. Omit unknown optional values. Include repeated observations for a person in a single patient entry. The importer reads `card.rhFactor` from the version 1 file and stores it on the shared patient clinical profile.

## Observations

Each case has `caseType` and `status`. Every new case in the file must match the target journal's configured observation type. General cases use `general` with `monitoring` or `no_followup`. Pregnancy cases use `pregnancy` with `active`, `delivered`, `transferred`, `dropped`, or `terminated`. Both types can also carry `reason`, `tags`, `diagnoses`, and `events`.

Pregnancy cases accept `regDate`, `regWeeks`, `regDays`, `fetusCount`, `chorionCount`, `highRisk`, and `previousCsCount`. An omitted fetus count defaults to one. Registration days require completed weeks. Registration dates and weeks can be provided independently when the source is incomplete. A supplied chorion count cannot exceed the fetus count. `referenceGestation` stores source `weeks` and `days`, optionally with a `date` and `sourceNote`.

Provide a delivery date in `deliveryOutcome.date` and optionally other details in `deliveryOutcome`, which accepts `gestation`, `facility`, `method`, `newborns`, `complications`, and `comment`. The `outcomeDate` field records a transfer, discharge, or termination. The backend calculates pregnancy dates from the supplied registration inputs and keeps them separate from actual events.

## Diagnoses and events

Each diagnosis supplies a `code`. Provide at most one parameter as `value` for a list option, `denominator` for a ratio, or `text` for a text clarification. List entries also accept a text clarification for an unlisted result. The database catalog determines which parameters a code accepts. A free-text diagnosis uses the code `other` and a nonempty `text`. For `amniotic_fluid` and `marginal_cord_insertion`, a pregnancy entry may include `fetusNumber`. Each code can occur once for the observation and once for each selected fetus. Multiple free-text items are allowed.

Each event supplies `eventType` and can include `status`, `referenceDate`, `referralDate`, `targetStartDate`, `targetEndDate`, `scheduledDate`, `scheduledTime`, `actualStartDate`, `actualEndDate`, `notes`, `result`, and `specialist`. Scheduled events and appointment times require an appointment date. Target and actual periods require an ordered start and end. An imported school attendance uses `school_lesson_1` through `school_lesson_5` and the status `completed`. Attendance dates can be omitted when unknown. Each lesson can occur once per pregnancy.

## Run the import

From the repository root, load the fictional card into an existing local test workspace.

```sh
pnpm db:seed --file examples/patient-import.v1.json --workspace '<workspace-id>'
```

Pass the absolute path to your file to import your own data. The command validates the input and writes the import in one transaction. It reports counts of cards and observations. A repeat with identical file contents and the same workspace produces no duplicate rows. Edited files count as a separate import. The importer creates people and cards from the file's grouping. Use the journal interface to match existing patients when adding individual cards.
