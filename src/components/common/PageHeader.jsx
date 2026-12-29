import { useEffect } from 'react'
import { theme } from '@/crm-theme'

/** `badge` sits beside the title, e.g. the status of the thing the page is about. */
export function PageHeader({ eyebrow, title, description, actions, badge }) {
  useEffect(() => {
    document.title = `${title} | BookMySku`
  }, [title])

  return (
    <header className="page-heading">
      <div>
        {eyebrow ? (
          <p className={theme.cx('eyebrow', theme.pageEyebrow)}>{eyebrow}</p>
        ) : null}
        {badge ? (
          <div className="page-title-row">
            <h1 className={theme.pageTitle}>{title}</h1>
            {badge}
          </div>
        ) : (
          <h1 className={theme.pageTitle}>{title}</h1>
        )}
        {description ? (
          <p className={theme.cx('muted', theme.pageDescription)}>{description}</p>
        ) : null}
      </div>
      {actions ? <div className="actions">{actions}</div> : null}
    </header>
  )
}
