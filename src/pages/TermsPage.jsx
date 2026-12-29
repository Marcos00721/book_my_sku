import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Link } from 'react-router-dom'
import { BrandMark } from '../components/auth/BrandMark'
import { ThemeToggle } from '../components/ui/ThemeToggle'
import '../styles/terms.css'

const termsVersion = import.meta.env.VITE_REGISTRATION_TERMS_VERSION || ''
// Change this date, and the terms version, whenever the text below changes.
const LAST_UPDATED = '29 December 2026'
// A section is "current" once its heading is this close to the top of the window.
const CURRENT_LINE_PX = 140

// Each section: a heading, then paragraphs (strings) and bullet lists (arrays).
const sections = [
  {
    id: 'agreement',
    title: 'Agreement to these terms',
    body: [
      'These Terms and Conditions are an agreement between you and BookMySku. They apply when you register, apply for a workspace, or use any part of the BookMySku service.',
      'By ticking “I accept the Terms and Conditions” and creating an account, you confirm that you have read these terms and agree to them. If you are registering for a company, you confirm that you are allowed to accept these terms for that company, and “you” means both you and the company.',
      'If you do not agree to these terms, do not create an account or use the service.',
    ],
  },
  {
    id: 'service',
    title: 'The service',
    body: [
      'BookMySku is an online workspace for running a product business. It lets you manage clients, suppliers, leads and projects, keep a product catalog with pricing, prepare quotes, invoices and purchase orders, and work together with your team.',
      'We may add, change or remove features over time. We will not remove a feature you pay for without a good reason, and where a change is significant we will try to tell you in advance.',
    ],
  },
  {
    id: 'registration',
    title: 'Registration and approval',
    body: [
      'To register you must give accurate details about yourself and your company, and confirm your email address. Keep these details up to date.',
      'Every application is reviewed. We may approve it, ask you to correct it, or decline it, and we do not have to give a reason. You get access to a workspace only after your application is approved and setup is complete.',
      'You must be at least 18 years old and able to enter into a binding agreement to use BookMySku.',
    ],
  },
  {
    id: 'account',
    title: 'Your account and security',
    body: [
      'You are responsible for everything done through your account. To keep it safe:',
      [
        'Keep your password private and do not share your sign-in with anyone.',
        'Use the extra sign-in protection we offer where it is available to you.',
        'Tell us straight away if you think someone else has used your account.',
      ],
      'We are not responsible for loss caused by someone using your account because your sign-in details were not kept safe.',
    ],
  },
  {
    id: 'team',
    title: 'Your workspace and team',
    body: [
      'The workspace owner decides who is invited and what each person can see and do. The owner is responsible for the people they invite and for removing access that is no longer needed.',
      'Each person needs their own account. A seat is for one person and may not be shared.',
    ],
  },
  {
    id: 'billing',
    title: 'Subscription and payment',
    body: [
      'BookMySku is a paid subscription. The price, the number of seats and the billing period are shown to you before you pay, together with the recurring billing terms. You must accept those billing terms separately at checkout, and they apply together with these terms.',
      'Payments are taken by our payment provider. We do not store your full card details. Your subscription renews automatically until you cancel it. Unless the billing terms or the law say otherwise, payments already made are not refunded.',
      'If a payment fails or is overdue, we may limit or pause access to your workspace until it is paid.',
    ],
  },
  {
    id: 'your-data',
    title: 'Your data',
    body: [
      'Everything you and your team put into BookMySku — clients, suppliers, products, prices, quotes, invoices, files and notes — stays yours. You give us permission to store, process and display it only so we can run the service for you.',
      'You are responsible for your data: that it is accurate, that you are allowed to use it, and that you have told the people it is about where the law requires that.',
      'We use your registration and contact details to review your application, run your account, send service messages and provide support. We do not sell your data.',
    ],
  },
  {
    id: 'your-customers',
    title: 'Your quotes, invoices and customers',
    body: [
      'BookMySku is a tool. The quotes, invoices, purchase orders and emails you send from it are yours, and any agreement they create is between you and your customer or supplier. We are not a party to those agreements.',
      'You are responsible for your prices, taxes, product details, delivery and for following the laws that apply to your business. Always check documents before you send them.',
    ],
  },
  {
    id: 'third-parties',
    title: 'Connected services',
    body: [
      'You can connect BookMySku to services run by other companies, such as payment, email and product-catalog providers. Those services have their own terms and privacy policies, which you accept with them directly.',
      'When you connect a service, you allow us to exchange the data needed for the connection to work. We are not responsible for services we do not run, including when they are unavailable or change.',
    ],
  },
  {
    id: 'acceptable-use',
    title: 'Acceptable use',
    body: [
      'You agree not to:',
      [
        'Use BookMySku for anything unlawful, fraudulent or misleading.',
        'Upload content you have no right to use, or content that is harmful or offensive.',
        'Send spam or unwanted bulk email through the service.',
        'Try to get into accounts, workspaces or systems that are not yours.',
        'Disturb the service, overload it, or get around its limits and security.',
        'Copy, resell or reverse engineer the service, or use it to build a competing product.',
      ],
    ],
  },
  {
    id: 'ownership',
    title: 'Our intellectual property',
    body: [
      'BookMySku, including its software, design, name and logo, belongs to us and our licensors. These terms give you a limited right to use the service for your own business while your subscription is active. They do not give you ownership of any part of it.',
      'If you send us ideas or feedback, we may use them freely to improve the service.',
    ],
  },
  {
    id: 'availability',
    title: 'Availability and support',
    body: [
      'We work to keep BookMySku available and secure, but we do not promise that it will always be available or free of errors. The service may be unavailable during maintenance or because of problems outside our control.',
      'You should keep your own copies of important documents and records.',
    ],
  },
  {
    id: 'ending',
    title: 'Suspending and ending your account',
    body: [
      'You can stop using BookMySku and cancel your subscription at any time. Cancelling stops future renewals; your access continues until the end of the period you have paid for.',
      'We may suspend or close an account that breaks these terms, puts the service or other users at risk, or has unpaid charges. Where we reasonably can, we will tell you first and give you a chance to fix the problem.',
      'After an account is closed, we may delete its data after a reasonable period, unless the law requires us to keep it.',
    ],
  },
  {
    id: 'disclaimer',
    title: 'Disclaimer',
    body: [
      'The service is provided “as is” and “as available”. As far as the law allows, we give no warranties of any kind, including that the service will meet your needs or that results from using it will be accurate. BookMySku does not give legal, tax or accounting advice.',
    ],
  },
  {
    id: 'liability',
    title: 'Limit of liability',
    body: [
      'As far as the law allows, we are not liable for indirect or consequential loss, or for lost profit, revenue, business, data or goodwill arising from your use of the service.',
      'As far as the law allows, our total liability to you for any claim about the service is limited to the amount you paid us for the service in the 12 months before the claim arose.',
      'Nothing in these terms limits liability that cannot be limited by law.',
    ],
  },
  {
    id: 'changes',
    title: 'Changes to these terms',
    body: [
      'We may update these terms. Each version has a version label and a date, shown at the top of this page. When the terms change in an important way, we will ask you to accept the new version before you continue. If you do not accept it, you should stop using the service.',
    ],
  },
  {
    id: 'contact',
    title: 'Contact',
    body: [
      'If you have a question about these terms, contact the BookMySku support team using the contact details in the emails we send you.',
    ],
  },
]

const isSection = (id) => sections.some((section) => section.id === id)

/** The section being read now. `picked` is the one last chosen from the contents. */
function sectionInView(picked) {
  const page = document.documentElement
  // At the very end, short sections never reach the top: keep the one that was picked.
  if (window.innerHeight + window.scrollY >= page.scrollHeight - 4) {
    const top = picked ? document.getElementById(picked)?.getBoundingClientRect().top : null
    if (top != null && top >= 0 && top < window.innerHeight) return picked
    return sections.at(-1).id
  }
  let current = sections[0].id
  for (const section of sections) {
    const top = document.getElementById(section.id)?.getBoundingClientRect().top
    if (top != null && top <= CURRENT_LINE_PX) current = section.id
  }
  return current
}

/** The registration terms. Public: no sign-in, opened in a new tab from the sign-up form. */
export function TermsPage() {
  const [active, setActive] = useState(sections[0].id)
  // The contents list is a drop-down on small screens.
  const [open, setOpen] = useState(false)
  const picked = useRef(null)
  const contents = useRef(null)

  useEffect(() => {
    document.title = 'Terms and Conditions | BookMySku'
  }, [])

  // Follow the reading position, at most once per frame.
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      setActive(sectionInView(picked.current))
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    // Scrolling by hand forgets the section that was picked from the contents.
    const forgetPicked = () => {
      picked.current = null
    }
    // A link straight to a section (/terms#billing) arrives before this page is loaded.
    const linked = decodeURIComponent(window.location.hash.slice(1))
    if (isSection(linked)) {
      picked.current = linked
      document.getElementById(linked).scrollIntoView({ behavior: 'instant' })
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    window.addEventListener('wheel', forgetPicked, { passive: true })
    window.addEventListener('touchmove', forgetPicked, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      window.removeEventListener('wheel', forgetPicked)
      window.removeEventListener('touchmove', forgetPicked)
    }
  }, [])

  // The open drop-down closes on Escape or a click outside it.
  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    const onPointer = (event) => {
      if (!contents.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  function pick(id) {
    picked.current = id
    setActive(id)
    setOpen(false)
  }

  const activeIndex = sections.findIndex((section) => section.id === active)

  return (
    <div className="terms-page">
      <header className="terms-bar">
        <div className="terms-bar-inner">
          <BrandMark />
          <ThemeToggle />
        </div>
      </header>

      <div className="terms-layout">
        <nav ref={contents} className="terms-toc" aria-label="On this page" data-open={open || undefined}>
          <p className="terms-toc-title" aria-hidden="true">On this page</p>
          <button
            type="button"
            className="terms-toc-toggle"
            aria-expanded={open}
            aria-controls="terms-toc-list"
            onClick={() => setOpen((value) => !value)}
          >
            <span>
              <span className="sr-only">On this page: </span>
              {activeIndex + 1}. {sections[activeIndex].title}
            </span>
            <ChevronDown aria-hidden="true" />
          </button>
          <ol id="terms-toc-list">
            {sections.map((section, index) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  aria-current={section.id === active ? 'location' : undefined}
                  onClick={() => pick(section.id)}
                >
                  <span className="terms-num">{index + 1}.</span>
                  {section.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <main className="terms-content">
          <header className="terms-hero">
            <p className="terms-eyebrow">Legal</p>
            <h1>Terms and Conditions</h1>
            <p className="terms-meta">
              {termsVersion && <span>Version {termsVersion}</span>}
              <span>Last updated {LAST_UPDATED}</span>
            </p>
            <p className="terms-lead">
              Please read these terms carefully. They set out the rules for using BookMySku, and what you and we are each responsible for.
            </p>
          </header>

          {sections.map((section, index) => (
            <section key={section.id} id={section.id} className="terms-section" aria-labelledby={`${section.id}-title`}>
              <h2 id={`${section.id}-title`}>
                <span className="terms-num">{index + 1}.</span>
                {section.title}
              </h2>
              {section.body.map((block, blockIndex) =>
                Array.isArray(block) ? (
                  <ul key={blockIndex}>
                    {block.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                ) : (
                  <p key={blockIndex}>{block}</p>
                ),
              )}
            </section>
          ))}

          <footer className="terms-footer">
            <span>© {new Date().getFullYear()} BookMySku</span>
            <span>
              <Link to="/register">Create an account</Link>
              <Link to="/login">Sign in</Link>
            </span>
          </footer>
        </main>
      </div>
    </div>
  )
}
