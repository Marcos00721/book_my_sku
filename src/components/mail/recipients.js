// Recipient lines of the compose window: addresses as chips.
import { formatRecipients, parseRecipients } from '../../services/mail'

export const RECIPIENT_FIELDS = ['to', 'cc', 'bcc']

// Chips keep what was typed; invalid ones stay visible so they can be fixed.
function toChips(text) {
  return String(text || '').split(/[,;\n]/).map((part) => part.trim()).filter(Boolean).map((part) => {
    const [recipient] = parseRecipients(part).recipients
    return recipient ? { valid: true, ...recipient, raw: formatRecipients([recipient]) } : { valid: false, raw: part }
  })
}

// Saved recipients become chips directly: a name such as "Lee, Morgan" must not be split at its comma.
export function recipientChips(list = []) {
  return list.map(({ address, displayName }) => (parseRecipients(address).recipients.length === 1
    ? { valid: true, address, displayName: displayName || address, raw: formatRecipients([{ address, displayName }]) }
    : { valid: false, raw: address }))
}

export function addChips(chips, text) {
  const seen = new Set(chips.filter((chip) => chip.valid).map((chip) => chip.address.toLowerCase()))
  const added = toChips(text).filter((chip) => {
    if (!chip.valid) return true
    const key = chip.address.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return [...chips, ...added]
}

// The chips of one line plus what is still typed in it: who gets the email, and what isn't an address.
export function collectRecipients(chips, text) {
  const all = addChips(chips, text)
  return {
    recipients: all.filter((chip) => chip.valid).map(({ address, displayName }) => ({ address, displayName })),
    invalid: all.filter((chip) => !chip.valid).map((chip) => chip.raw),
  }
}
