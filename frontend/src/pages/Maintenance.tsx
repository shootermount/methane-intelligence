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
    <Page title="Repairs" note="Create tasks on the event page. Statuses and full history live there too." actions={<Link className="btn btn-primary" to="/events">Choose an event</Link>}>
      <Panel>
        <div className="mb-4 flex gap-2" role="group" aria-label="Task state">
          {[true, false].map(v => <button key={String(v)} aria-pressed={open === v} className={`btn ${open === v ? 'bg-raised' : 'text-muted hover:text-ink'}`} onClick={() => setOpen(v)}>{v ? 'Open' : 'Closed'} {data.filter(t => isOpen(t) === v).length}</button>)}
        </div>
        <Table head={['Unit and work', 'Priority', 'Status', 'Assignee', open ? 'Due' : 'Completed', ['Estimate', 'num']]} empty={!rows.length && (open ? 'No open tasks.' : 'No closed tasks.')}>
          {rows.map(t => (
            <tr key={t.id} className="hover:bg-raised">
              <td className="min-w-56"><Link className="link" to={`/events/${t.event_id}`}>#{t.event_id}, {t.equipment}</Link><span className="block text-muted">{t.description}</span></td>
              <td><PriorityTag p={t.priority} score={t.priority_score} /></td><td><StatusTag s={t.status} /></td><td>{t.assigned_to}</td>
              <td className="whitespace-nowrap">{date(t.completed_date ?? t.planned_date)}{t.overdue && <span className="block text-serious">overdue</span>}</td>
              <td className="num">{money(t.repair_cost)}</td>
            </tr>
          ))}
        </Table>
      </Panel>
    </Page>
  )
}
