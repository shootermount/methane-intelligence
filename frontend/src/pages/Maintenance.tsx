import { useState } from 'react'
import { Link } from 'react-router-dom'
import { date, money, type Task } from '../api'
import { Loading, Page, Panel, PriorityTag, StatusTag, Table, useData } from '../ui'

export default function Maintenance() {
  const { data, error, reload } = useData<Task[]>('/api/tasks')
  const [open, setOpen] = useState(true)
  if (!data) return <Loading error={error} retry={reload} />
  const isOpen = (t: Task) => !t.completed_date && t.status !== 'False Positive'
  const rows = data.filter(t => isOpen(t) === open)
  return (
    <Page title="Repairs" note="To plan a new repair, open an alert and confirm the leak.">
      <Panel>
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Show tasks">
          {[true, false].map(v => <button key={String(v)} aria-pressed={open === v} className={`btn ${open === v ? 'btn-primary' : 'btn-plain'}`} onClick={() => setOpen(v)}>{v ? 'To do' : 'Finished'} ({data.filter(t => isOpen(t) === v).length})</button>)}
        </div>
        <Table name="Repair tasks" head={['Task', 'Priority', 'Status', 'Who', open ? 'Due' : 'Finished', ['Cost', 'num']]} empty={!rows.length && (open ? 'No repairs are waiting.' : 'No finished repairs yet.')}>
          {rows.map(t => (
            <tr key={t.id} className="hover:bg-bg">
              <td className="min-w-56"><Link className="link" to={`/events/${t.event_id}`}>{t.equipment}, alert #{t.event_id}</Link><span className="block text-muted">{t.description}</span></td>
              <td><PriorityTag p={t.priority} score={t.priority_score} /></td><td><StatusTag s={t.status} /></td><td>{t.assigned_to}</td>
              <td className="whitespace-nowrap">{date(t.completed_date ?? t.planned_date)}{t.overdue && <span className="block font-medium text-critical">Overdue</span>}</td>
              <td className="num">{money(t.repair_cost)}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </Page>
  )
}
