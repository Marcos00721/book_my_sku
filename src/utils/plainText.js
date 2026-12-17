// Text pasted from spreadsheets, email and chat apps often carries tabs and invisible
// characters. The server refuses them, so they are removed instead of showing an error
// the person cannot see the reason for.
export function cleanPlainText(value) {
  return String(value ?? '').replace(/\t/g, ' ').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
}

// The same, keeping line breaks: for text that is turned into paragraphs or HTML.
export function cleanMultilineText(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n').split('\n').map(cleanPlainText).join('\n')
}
