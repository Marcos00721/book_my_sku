import { AlertTriangle, ArrowRight, Check, CheckCircle2, Info } from 'lucide-react'
import { Action } from '../../workspace/Elements'
import { formatMoney } from '../quote/money'
import { pieces } from './productHelpers'

/**
 * The running total beside the products, with the screen's one main button.
 *   rows        [{ id, name, pieces, amount, text, logos: [{ id, title, amount }] }]
 *   logosText   shown in place of the logo total when it isn't known yet
 *   nextStep    one sentence saying what is still missing, or '' when ready
 *   saveState   '' | 'typing' | 'saving' | 'saved' | 'failed': quantities save by themselves
 */
export function QuoteSoFar({ rows, goodsTotal, logosTotal, logosText, total, charging, nextStep, canContinue, saveState, busy, onContinue, onSave, onCharging, showPrices }) {
  return <aside className="quote-so-far" aria-label="Your quote so far">
    <h3>Your quote so far</h3>
    {rows.length > 0 && <ul className="quote-so-far-rows">
      {rows.map(row => <li key={row.id}>
        <span className="quote-so-far-name">{row.name}<small>{row.pieces ? pieces(row.pieces) : 'No quantity yet'}</small></span>
        {showPrices && <strong>{row.amount ? formatMoney(row.amount) : '—'}</strong>}
      </li>)}
    </ul>}
    {showPrices && <dl>
      <div><dt>Products</dt><dd>{goodsTotal ? formatMoney(goodsTotal) : '—'}</dd></div>
      <div>
        <dt>Logos{onCharging && <button type="button" className="quote-so-far-link" onClick={onCharging}>
          {{ separate: 'Shown separately', included: 'Included in product price', mixed: 'Mixed' }[charging]} · Change
        </button>}</dt>
        <dd>{logosText || (logosTotal ? formatMoney(logosTotal) : '—')}</dd>
      </div>
      <div className="is-total"><dt>Total<small>Before tax and delivery</small></dt><dd aria-live="polite">{total ? formatMoney(total) : '—'}</dd></div>
    </dl>}

    {canContinue && <>
      <Action className="quote-so-far-main" onClick={onContinue} disabled={Boolean(busy)}>
        {busy || <>See the quote<ArrowRight size={17} aria-hidden="true" /></>}
      </Action>
      <p className={nextStep ? 'quote-so-far-next' : 'quote-so-far-next is-ready'} role="status">
        {nextStep ? <Info size={15} aria-hidden="true" /> : <CheckCircle2 size={15} aria-hidden="true" />}
        {nextStep || 'Everything is filled in.'}
      </p>
    </>}
    {saveState === 'failed'
      ? <p className="quote-so-far-saving is-failed" role="status">
          <AlertTriangle size={14} aria-hidden="true" />Your last change isn’t saved.
          <Action variant="text-button" onClick={onSave} disabled={Boolean(busy)}>Save now</Action>
        </p>
      : saveState && saveState !== 'typing' && <p className="quote-so-far-saving" role="status">
          {saveState === 'saved' && <Check size={14} aria-hidden="true" />}
          {saveState === 'saving' ? 'Saving…' : 'Saved'}
        </p>}
  </aside>
}
