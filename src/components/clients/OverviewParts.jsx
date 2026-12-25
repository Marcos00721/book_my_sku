import { useId } from 'react'
import { ArrowRight, Check, ChevronRight, Mail, Phone } from 'lucide-react'
import { Action } from '../workspace/Elements'
import { phoneHref, phoneLabel, postalLines } from './clientText'

/*
 * The pieces of the client and supplier Overview tabs: what is still missing,
 * then the facts, then the notes, then a footer with the history link.
 * A supplier shows them in one panel, like a product's Details tab.
 * A client shows each part as its own card (`className="panel"`).
 */

/** One part of the overview: a small heading with an optional link on the right. */
export function OverviewSection({ title, action, className = '', children }) {
  const id = useId()
  return (
    <section className={`record-section ${className}`.trim()} aria-labelledby={id}>
      <header className="record-section-heading">
        <h2 id={id}>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  )
}

/** A quiet link in a section heading, such as "All contacts" or "Edit". */
export function SectionLink({ onClick, children, arrow = false, ...props }) {
  return (
    <Action variant="text-button" className="record-section-link" onClick={onClick} {...props}>
      {children}
      {arrow && <ChevronRight size={15} aria-hidden="true" />}
    </Action>
  )
}

/**
 * Facts read as a list: the label above its value, a thin line under each.
 * With `rows`, each fact is one line instead: the label on the left, its value on the right.
 * An item can end with an action (such as <FactAction>), shown beside the fact's label.
 */
export function Facts({ items, rows = false }) {
  return (
    <dl className={rows ? 'record-facts record-facts--rows' : 'record-facts'}>
      {items.map(([label, value, action]) => (
        <div key={label} className={action ? 'has-action' : undefined}>
          <dt>{label}</dt>
          <dd>
            {value}
            {action}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** The small "Edit" beside one fact's label. `label` names what it edits, for screen readers. */
export function FactAction({ label, children = 'Edit', ...props }) {
  return (
    <Action variant="text-button" className="record-fact-action" aria-label={label} {...props}>
      {children}
    </Action>
  )
}

export function Person({ contact }) {
  return (
    <span className="record-person">
      <strong>{contact.name}</strong>
      {contact.jobTitle && <span className="muted">{contact.jobTitle}</span>}
      {contact.email && <a className="app-link" href={`mailto:${contact.email}`}><Mail size={14} aria-hidden="true" />{contact.email}</a>}
      {contact.phone && <a className="app-link" href={phoneHref(contact.phone)}><Phone size={14} aria-hidden="true" />{phoneLabel(contact.phone)}</a>}
    </span>
  )
}

/** An address the way it is written on an envelope. */
export function Postal({ name, address, countries }) {
  return (
    <address className="client-postal">
      {name && <strong>{name}</strong>}
      {postalLines(address, countries).map(line => <span key={line}>{line}</span>)}
    </address>
  )
}

/** The button under a step that still needs doing. */
export function StepAction({ children, ...props }) {
  return (
    <Action variant="text-button" className="record-step-action" {...props}>
      {children}
      <ArrowRight size={14} aria-hidden="true" />
    </Action>
  )
}

/**
 * What still blocks a quote or an order, each step with the one action that fixes it.
 * Hidden once everything is in place. With `list`, it is a card of its own with one step per line.
 */
export function Readiness({ title, intro, steps, list = false }) {
  const id = useId()
  const done = steps.filter(step => step.done).length
  if (!steps.length || done === steps.length) return null
  return (
    <section className={list ? 'panel record-readiness record-readiness--list' : 'record-readiness'} aria-labelledby={id}>
      <header className="record-readiness-heading">
        <div>
          <h2 id={id}>{title}</h2>
          <p>{intro}</p>
        </div>
        <span className="record-readiness-count">{done} of {steps.length} done</span>
      </header>
      <div className="record-readiness-bar" aria-hidden="true">
        <span style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="record-readiness-steps">
        {steps.map(step => (
          <li key={step.key} className={step.done ? 'is-done' : undefined}>
            <span className="record-readiness-mark" aria-hidden="true">{step.done && <Check size={13} />}</span>
            <div>
              <strong>{step.title}</strong>
              <span>{step.done ? step.doneText : step.todoText}</span>
              {!step.done && step.action}
            </div>
            <span className="sr-only">{step.done ? 'Done' : 'To do'}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** "View history" on the left and, for people who may, the archive button on the right. */
export function OverviewFooter({ showHistory, archiveLabel, onArchive }) {
  return (
    <footer className="record-overview-footer">
      <Action variant="text-button" className="record-footer-button" onClick={showHistory}>View history</Action>
      {onArchive && (
        <Action variant="text-button" className="record-footer-button record-archive-button" onClick={onArchive}>{archiveLabel}</Action>
      )}
    </footer>
  )
}
