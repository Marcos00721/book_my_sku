import { formatMoney } from './quote/money'
import { projectFacts } from './projectOverview'

/** The money and progress of a project at a glance. Nothing until there is something to show. */
export function ProjectFacts({ overview }) {
  const facts = projectFacts(overview)
  if (!facts.length) return null
  return <ul className="project-facts-strip" aria-label="Project at a glance">
    {facts.map(fact => <li key={fact.key} className={`project-fact${fact.tone ? ` is-${fact.tone}` : ''}`}>
      <span>{fact.label}</span>
      <strong>{fact.money ? formatMoney(fact.value) : fact.value}</strong>
      {fact.detail && <small>{fact.detail.money ? `${formatMoney(fact.detail.money)} ${fact.detail.text}` : fact.detail}</small>}
    </li>)}
  </ul>
}
