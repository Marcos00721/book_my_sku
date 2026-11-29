import { LayoutGrid, List } from 'lucide-react'
import { Button } from './Button'
import '../../styles/list-views.css'

export function ListViewSwitch({ view, onChange, label }) {
  return <div className="list-view-switch" role="group" aria-label={label}>
    <Button size="sm" aria-label="Table" title="Table view" variant={view === 'table' ? 'secondary' : 'ghost'} aria-pressed={view === 'table'} onClick={() => onChange('table')}>
      <List size={16} aria-hidden="true" /><span>Table</span>
    </Button>
    <Button size="sm" aria-label="Cards" title="Card view" variant={view === 'cards' ? 'secondary' : 'ghost'} aria-pressed={view === 'cards'} onClick={() => onChange('cards')}>
      <LayoutGrid size={16} aria-hidden="true" /><span>Cards</span>
    </Button>
  </div>
}
