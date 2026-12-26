import { useEffect } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Check, LoaderCircle } from 'lucide-react'
import '../../styles/setup-celebration.css'

// Two soft rings spread out once the tick has drawn.
const RING_DELAYS = [0.55, 0.85]
const STEP_START = 0.75
const STEP_GAP = 0.35
const STEP_STATE_TEXT = {
  done: 'done',
  active: 'in progress',
  pending: 'next',
}

/**
 * A success moment: a circle and tick draw themselves, then an optional
 * checklist shows what is done and what happens next.
 * steps: [{ label, state: 'done' | 'active' | 'pending' }]
 */
export function SetupCelebration({
  title,
  description,
  onContinue,
  continueLabel = 'Continue',
  autoAdvanceMs = 2200,
  steps = null,
  // false: the screen moves on by itself and offers no button.
  showContinue = true,
}) {
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    if (!onContinue || !autoAdvanceMs) return undefined
    // Still auto-advance with reduced motion — just skip the long delay.
    const timer = setTimeout(onContinue, reduceMotion ? 0 : autoAdvanceMs)
    return () => clearTimeout(timer)
  }, [onContinue, reduceMotion, autoAdvanceMs])

  const timing = (delay, duration) =>
    reduceMotion ? { duration: 0 } : { delay, duration, ease: 'easeOut' }

  return (
    <section
      className="setup-celebration"
      aria-live="polite"
      aria-label={title}
    >
      <div className="setup-celebration-stage" aria-hidden="true">
        {!reduceMotion &&
          RING_DELAYS.map((delay) => (
            <motion.span
              key={delay}
              className="setup-celebration-ring"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: [0, 0.6, 0], scale: [0.85, 1, 1.75] }}
              transition={{ delay, duration: 1.1, ease: 'easeOut' }}
            />
          ))}
        <svg className="setup-celebration-tick" viewBox="0 0 72 72">
          <motion.circle
            className="setup-celebration-tick-fill"
            cx="36"
            cy="36"
            r="33"
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={timing(0.2, 0.35)}
          />
          <motion.circle
            className="setup-celebration-tick-circle"
            cx="36"
            cy="36"
            r="33"
            transform="rotate(-90 36 36)"
            initial={reduceMotion ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={timing(0, 0.5)}
          />
          <motion.path
            className="setup-celebration-tick-mark"
            d="M22 37.5 L31.5 47 L50.5 27.5"
            initial={reduceMotion ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={timing(0.4, 0.35)}
          />
        </svg>
      </div>
      <motion.div
        className="setup-celebration-copy"
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={timing(0.3, 0.35)}
      >
        <h2>{title}</h2>
        {description ? <p className="muted">{description}</p> : null}
      </motion.div>
      {steps?.length ? (
        <ol className="setup-celebration-steps" aria-label="What happens next">
          {steps.map((step, index) => {
            const delay = STEP_START + index * STEP_GAP
            return (
              <motion.li
                key={step.label}
                className={`setup-celebration-step is-${step.state}`}
                aria-current={step.state === 'active' ? 'step' : undefined}
                initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={timing(delay, 0.25)}
              >
                <motion.span
                  className="setup-celebration-step-icon"
                  aria-hidden="true"
                  initial={reduceMotion ? false : { scale: 0.4 }}
                  animate={{ scale: 1 }}
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { delay: delay + 0.12, type: 'spring', stiffness: 420, damping: 18 }
                  }
                >
                  {step.state === 'done' ? (
                    <Check size={14} strokeWidth={3} />
                  ) : step.state === 'active' ? (
                    <LoaderCircle size={14} className="spin" />
                  ) : null}
                </motion.span>
                <span>{step.label}</span>
                <span className="sr-only">
                  {' '}({STEP_STATE_TEXT[step.state] ?? step.state})
                </span>
              </motion.li>
            )
          })}
        </ol>
      ) : null}
      {onContinue && showContinue ? (
        <button type="button" className="button" onClick={onContinue}>
          {continueLabel}
        </button>
      ) : null}
    </section>
  )
}
