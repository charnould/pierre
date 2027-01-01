import { ActionCombobox } from '@/shared/components/inspector/action-combobox'
import { CaseBucketBadge } from '@/shared/components/inspector/case-bucket-badge'
import { CaseBucketSelect } from '@/shared/components/inspector/case-bucket-form'
import { toLocalIsoDate } from '@/shared/components/ui/date-picker'
import { Input } from '@/shared/components/ui/input'
import { TableCell, TableRow } from '@/shared/components/ui/table'
import type { ColumnValuesConfig } from '@/shared/lib/ui-settings/tickets-table'

import { type ChronologyEntry, sortChronology } from '../lib/case-file-chronology'
import { repaymentActionOptions } from '../lib/repayment-action'
import { repaymentBucketOptions } from '../lib/repayment-bucket'
import {
  AddButton,
  bindNullableText,
  DateField,
  EditableTable,
  formatIsoDate,
  FormSection,
  RemoveButton,
  type TableColumn
} from './form-controls'

const COLUMNS: readonly TableColumn[] = [
  { header: 'Événement', colClass: 'w-col-34' },
  { header: 'Réalisation', colClass: 'w-col-22' },
  'Commentaire',
  { header: 'Retirer', colClass: 'w-col-8', center: true, srOnly: true }
]

function createEntry(kind: 'action' | 'phase'): ChronologyEntry {
  return {
    key: crypto.randomUUID(),
    origin: Date.now(),
    editable: true,
    item:
      kind === 'action'
        ? {
            kind: 'action',
            action: '',
            date_realisation: toLocalIsoDate(new Date()),
            commentaire: null
          }
        : {
            kind: 'phase',
            phase: '',
            date_realisation: toLocalIsoDate(new Date()),
            commentaire: null
          }
  }
}

export function ChronologySection(p: {
  entries: ChronologyEntry[]
  onChange: (entries: ChronologyEntry[]) => void
  columnValues?: ColumnValuesConfig
  phaseDisabled?: boolean
}) {
  const catalog = repaymentActionOptions().map((o) => o.label)
  const phases = repaymentBucketOptions()
  const rows = sortChronology(p.entries)
  function update(next: ChronologyEntry[]) {
    return p.onChange(sortChronology(next))
  }
  function setItem(key: string, item: ChronologyEntry['item']) {
    return update(rows.map((e) => (e.key === key ? { ...e, item } : e)))
  }

  return (
    <FormSection id="chronologie" title="Chronologie">
      <EditableTable
        caption="Chronologie"
        columns={COLUMNS}
        empty="Aucun événement renseigné."
        isEmpty={rows.length === 0}
      >
        {rows.map(({ key, editable, item }) =>
          !editable ? (
            <TableRow key={key}>
              <TableCell>
                {item.kind === 'phase' ? (
                  <CaseBucketBadge
                    bucket={
                      phases.find((o) => o.id === item.phase) ?? {
                        id: item.phase,
                        label: item.phase
                      }
                    }
                    columnValues={p.columnValues}
                  />
                ) : (
                  item.action
                )}
              </TableCell>
              <TableCell>{formatIsoDate(item.date_realisation)}</TableCell>
              <TableCell>{item.commentaire}</TableCell>
              <TableCell />
            </TableRow>
          ) : (
            <TableRow key={key}>
              <TableCell>
                {item.kind === 'phase' ? (
                  <CaseBucketSelect
                    id={`chronologie_${key}_phase`}
                    ariaLabel="Phase"
                    value={item.phase || null}
                    options={phases}
                    columnValues={p.columnValues}
                    onValueChange={(phase) => setItem(key, { ...item, phase: phase ?? '' })}
                  />
                ) : (
                  <ActionCombobox
                    id={`chronologie_${key}_action`}
                    value={item.action}
                    items={
                      item.action && !catalog.includes(item.action)
                        ? [item.action, ...catalog]
                        : catalog
                    }
                    onValueChange={(action) => setItem(key, { ...item, action })}
                  />
                )}
              </TableCell>
              <TableCell>
                <DateField
                  id={`chronologie_${key}_date`}
                  label="Date de réalisation"
                  value={item.date_realisation || null}
                  onChange={(d) => setItem(key, { ...item, date_realisation: d ?? '' })}
                />
              </TableCell>
              <TableCell>
                <Input
                  id={`chronologie_${key}_commentaire`}
                  aria-label="Commentaire"
                  {...bindNullableText(item.commentaire, (commentaire) =>
                    setItem(key, { ...item, commentaire })
                  )}
                />
              </TableCell>
              <TableCell className="text-center">
                <RemoveButton
                  label={
                    item.kind === 'phase'
                      ? 'Retirer ce changement de phase'
                      : `Retirer ${item.action || 'cette action'}`
                  }
                  onClick={() => update(rows.filter((c) => c.key !== key))}
                />
              </TableCell>
            </TableRow>
          )
        )}
      </EditableTable>
      <div className="ms-2 flex flex-wrap gap-2">
        <AddButton
          id="chronologie_ajouter_action"
          onClick={() => update([...rows, createEntry('action')])}
        >
          Ajouter une action
        </AddButton>
        <AddButton
          disabled={p.phaseDisabled}
          onClick={() => update([...rows, createEntry('phase')])}
        >
          Changer la phase
        </AddButton>
      </div>
    </FormSection>
  )
}
