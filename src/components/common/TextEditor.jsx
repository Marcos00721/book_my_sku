import { useEffect, useId, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { Selection, TextSelection } from '@tiptap/pm/state'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, BetweenHorizontalEnd, BetweenHorizontalStart,
  BetweenVerticalEnd, BetweenVerticalStart, Bold, Captions, Code2, Columns2, FileCode2, Highlighter, ImagePlus,
  IndentDecrease, IndentIncrease, Italic, Link2, List, ListChecks, ListOrdered, Maximize2, Minimize2, Minus,
  MoreHorizontal, PanelTop, Quote, Redo2, RemoveFormatting, RotateCcw, Rows2, Strikethrough,
  Subscript as SubscriptIcon, Superscript as SuperscriptIcon, Table, TableCellsMerge, TableCellsSplit, Trash2,
  Underline, Undo2, Unlink,
} from 'lucide-react'
import { theme } from '@/crm-theme'
import { hasRichTextContent, toEditorHtml } from '../../utils/richText'
import { cleanPastedHtml, imageFileToSrc, imageFilesFrom } from '../../utils/editorImages'
import { serializeNoteImages } from '../../services/noteImages'
import '../../styles/note-pictures.css'
import { FieldFrame } from './FieldFrame'
import { Tooltip } from './Tooltip'
import { ColorPanel, ImageDescriptionPanel, ImagePanel, LinkPanel } from './TextEditorPanels'
import { editorExtensions } from './textEditorExtensions'

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'

const formats = [
  { label: 'Bold', mark: 'bold', command: 'toggleBold', icon: Bold, keys: 'B', compact: true },
  { label: 'Italic', mark: 'italic', command: 'toggleItalic', icon: Italic, keys: 'I', compact: true },
  { label: 'Underline', mark: 'underline', command: 'toggleUnderline', icon: Underline, keys: 'U', compact: true },
  { label: 'Strikethrough', mark: 'strike', command: 'toggleStrike', icon: Strikethrough, keys: 'Shift+S' },
  { label: 'Inline code', mark: 'code', command: 'toggleCode', icon: Code2, keys: 'E' },
  { label: 'Subscript', mark: 'subscript', command: 'toggleSubscript', icon: SubscriptIcon, keys: ',' },
  { label: 'Superscript', mark: 'superscript', command: 'toggleSuperscript', icon: SuperscriptIcon, keys: '.' },
]
const alignments = [
  { value: 'left', label: 'Align left', icon: AlignLeft },
  { value: 'center', label: 'Align center', icon: AlignCenter },
  { value: 'right', label: 'Align right', icon: AlignRight },
  { value: 'justify', label: 'Justify', icon: AlignJustify },
]
const lists = [
  { label: 'Bullet list', mark: 'bulletList', command: 'toggleBulletList', icon: List, compact: true },
  { label: 'Numbered list', mark: 'orderedList', command: 'toggleOrderedList', icon: ListOrdered, compact: true },
  { label: 'Checklist', mark: 'taskList', command: 'toggleTaskList', icon: ListChecks },
]
const blocks = [
  { label: 'Block quote', mark: 'blockquote', command: 'toggleBlockquote', icon: Quote },
  { label: 'Code block', mark: 'codeBlock', command: 'toggleCodeBlock', icon: FileCode2 },
]
const tableTools = [
  { label: 'Add row above', command: 'addRowBefore', icon: BetweenHorizontalStart },
  { label: 'Add row below', command: 'addRowAfter', icon: BetweenHorizontalEnd },
  { label: 'Delete row', command: 'deleteRow', icon: Rows2 },
  { label: 'Add column left', command: 'addColumnBefore', icon: BetweenVerticalStart },
  { label: 'Add column right', command: 'addColumnAfter', icon: BetweenVerticalEnd },
  { label: 'Delete column', command: 'deleteColumn', icon: Columns2 },
  { label: 'Toggle header row', command: 'toggleHeaderRow', icon: PanelTop },
  { label: 'Merge cells', command: 'mergeCells', icon: TableCellsMerge },
  { label: 'Split cell', command: 'splitCell', icon: TableCellsSplit },
  { label: 'Delete table', command: 'deleteTable', icon: Trash2 },
]
const FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '30px', '36px', '48px']

function ToolbarButton({ label, keys, active, disabled, onClick, children }) {
  return (
    <Tooltip content={keys ? `${label} (${MOD}${keys})` : label}>
      <button
        type="button"
        className={theme.cx('text-editor-tool', active && 'is-active')}
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
      >
        {children}
      </button>
    </Tooltip>
  )
}

function readState(editor) {
  const text = editor.getText().trim()
  const known = (name) => Boolean(editor.schema.marks[name] || editor.schema.nodes[name])
  const active = (name) => known(name) && editor.isActive(name)
  const style = known('textStyle') ? editor.getAttributes('textStyle') : {}
  const image = active('image') ? editor.getAttributes('image') : null
  const inTable = active('table')
  const can = () => editor.can()
  const canIndent = (name, lift = false) => Boolean(editor.schema.nodes[name])
    && (lift ? can().liftListItem(name) : can().sinkListItem(name))
  const blockAttrs = active('heading') ? editor.getAttributes('heading') : (known('paragraph') ? editor.getAttributes('paragraph') : {})
  return {
    active: Object.fromEntries([...formats, ...lists, ...blocks, { mark: 'link' }].map(({ mark }) => [mark, active(mark)])),
    block: active('heading') ? String(editor.getAttributes('heading').level) : active('paragraph') ? 'paragraph' : '',
    align: (image ? image.align : blockAttrs.textAlign) || 'left',
    fontSize: style.fontSize || '',
    color: style.color || '',
    highlight: style.backgroundColor || '',
    image: image && { alt: image.alt || '', sized: Boolean(image.width || image.height) },
    table: inTable ? Object.fromEntries(tableTools.map(({ command }) => [command, can()[command]()])) : null,
    undo: can().undo(),
    redo: can().redo(),
    indent: canIndent('listItem') || canIndent('taskItem'),
    outdent: canIndent('listItem', true) || canIndent('taskItem', true),
    words: text ? text.split(/\s+/u).length : 0,
    // Count code points so an emoji is one character, not two.
    characters: Array.from(editor.state.doc.textContent).length,
  }
}

// Pasted web pages can carry pictures that live elsewhere. Notes that keep pictures as files
// (or none at all) can't save those, so they are left out with a note.
function withoutPastedPictures(html) {
  if (!/<img\b/i.test(html)) return { html, dropped: false }
  const document = new DOMParser().parseFromString(html, 'text/html')
  const images = document.querySelectorAll('img')
  images.forEach((image) => image.remove())
  return { html: document.body.innerHTML, dropped: images.length > 0 }
}

/**
 * Shared rich-text editor. Text has no length limit. Pictures can be pasted,
 * dropped or uploaded; they are scaled down and embedded in the saved HTML.
 * `pictures` changes that: `false` allows no pictures (with `picturesHint` saying where they go
 * instead); a note-picture store (useNoteImages) uploads each picture as a file and saves only
 * a reference to it.
 */
export function TextEditor({
  label, hint, error, required = false, id, name, className = '', disabled = false,
  rows = 5, placeholder = 'Start typing…', value = '', onChange, onBlur, compactToolbar = true,
  profile, toolbar, pictures, picturesHint = 'Pictures can’t be added here.',
}) {
  const autoId = useId()
  const fieldId = id || autoId
  const rootRef = useRef(null)
  const [panel, setPanel] = useState(null)
  const [notice, setNotice] = useState('')
  const [pendingImages, setPendingImages] = useState(0)
  const [expandedToolbar, setExpandedToolbar] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const descriptionProfile = profile === 'description'
  // toolbar="simple": only bold, italic and bullets, and no word count. The content rules (and
  // keyboard shortcuts) stay those of the profile, so saved formatting is never lost.
  const simpleToolbar = toolbar === 'simple'
  const showAllTools = !descriptionProfile && !simpleToolbar && (!compactToolbar || expandedToolbar || fullscreen)
  const minHeight = Math.max(4, Number(rows) || 5) * 1.5
  const describedBy = [
    hint && !error && `${fieldId}-hint`, error && `${fieldId}-error`, `${fieldId}-status`,
  ].filter(Boolean).join(' ')
  // Paste and drop handlers are fixed when the editor is created; they call the latest version.
  const addImagesRef = useRef(null)
  const profileRef = useRef(profile)
  profileRef.current = profile
  const picturesRef = useRef(pictures)
  picturesRef.current = pictures
  const picturesHintRef = useRef(picturesHint)
  picturesHintRef.current = picturesHint
  const noPictures = pictures === false
  const pictureFiles = Boolean(pictures && typeof pictures === 'object')

  const editor = useEditor({
    extensions: editorExtensions({ placeholder, profile }),
    content: toEditorHtml(value),
    editable: !disabled,
    editorProps: {
      attributes: {
        id: fieldId,
        class: 'text-editor-prose',
        role: 'textbox',
        'aria-label': label || 'Editor',
        'aria-multiline': 'true',
        'aria-required': String(required),
        'aria-disabled': String(disabled),
        'aria-invalid': String(Boolean(error)),
        'aria-describedby': describedBy,
      },
      transformPastedHTML: (html) => {
        const cleaned = cleanPastedHtml(html)
        if (picturesRef.current !== undefined && picturesRef.current !== null) {
          const kept = withoutPastedPictures(cleaned.html)
          setNotice(picturesRef.current === false && (kept.dropped || cleaned.droppedImages)
            ? picturesHintRef.current
            : kept.dropped
              ? 'Pictures from other pages aren’t copied. Save the picture, then add it with Insert image.'
              : cleaned.droppedImages
                ? 'Some pictures stayed behind because they are saved only on your computer. Add them with Insert image.'
                : '')
          return kept.html
        }
        setNotice(cleaned.droppedImages
          ? 'Some pictures stayed behind because they are saved only on your computer. Add them with Insert image.'
          : '')
        return cleaned.html
      },
      handlePaste: (view, event) => {
        const files = imageFilesFrom(event.clipboardData)
        if ((profileRef.current === 'description' || picturesRef.current === false) && files.length) {
          // Text copied with a picture of itself (spreadsheets) still pastes as text.
          const html = event.clipboardData.getData('text/html')
          if (picturesRef.current === false && html && new DOMParser().parseFromString(html, 'text/html').body.textContent.trim()) return false
          event.preventDefault()
          setNotice(picturesRef.current === false ? picturesHintRef.current : 'Pictures are not included in these descriptions.')
          return true
        }
        if (!files.length) return false
        // Spreadsheets and documents also copy a picture of the selection; keep their text instead.
        const html = event.clipboardData.getData('text/html')
        if (html && new DOMParser().parseFromString(html, 'text/html').body.textContent.trim()) return false
        event.preventDefault()
        addImagesRef.current?.(files)
        return true
      },
      handleDrop: (view, event, slice, moved) => {
        if (moved || !event.dataTransfer?.files?.length) return false
        if (profileRef.current === 'description' || picturesRef.current === false) {
          event.preventDefault()
          setNotice(picturesRef.current === false ? picturesHintRef.current : 'Pictures are not included in these descriptions.')
          return true
        }
        event.preventDefault()
        const files = imageFilesFrom(event.dataTransfer)
        if (!files.length) {
          setNotice('Only pictures can be dropped here. Attach other files to the record instead.')
          return true
        }
        addImagesRef.current?.(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos)
        return true
      },
    },
    onUpdate: ({ editor: current, transaction }) => {
      // Showing a saved picture changes nothing that is saved.
      if (transaction?.getMeta('noteImageShown')) return
      const html = serializeNoteImages(current.getHTML())
      const next = hasRichTextContent(html) ? html : ''
      onChange?.({ target: { name, value: next }, currentTarget: { name, value: next } })
    },
    onBlur: ({ editor: current }) => {
      const html = serializeNoteImages(current.getHTML())
      onBlur?.({ target: { name, value: hasRichTextContent(html) ? html : '' } })
    },
  })

  // Subscribe to selection changes as well as typing, so toolbar states stay accurate.
  const state = useEditorState({ editor, selector: ({ editor: current }) => (current ? readState(current) : null) })

  useEffect(() => {
    if (editor) editor.setEditable(!disabled)
  }, [disabled, editor])

  useEffect(() => {
    if (!editor) return
    const current = serializeNoteImages(editor.getHTML())
    const incoming = toEditorHtml(value)
    if ((hasRichTextContent(current) ? current : '') === (hasRichTextContent(incoming) ? incoming : '')) return
    editor.commands.setContent(incoming, { emitUpdate: false })
  }, [editor, value])

  // Saved pictures arrive as file references only. Fetch each one privately and show it.
  const [pictureProblem, setPictureProblem] = useState(0)
  const [pictureRetry, setPictureRetry] = useState(0)
  // Pictures that couldn't be shown are not asked for again on every keystroke, only on "Try again".
  const failedPictures = useRef(new Set())
  useEffect(() => {
    if (!editor || !pictureFiles) return
    let cancelled = false
    const show = () => {
      const waiting = new Set()
      editor.state.doc.descendants((node) => {
        if (node.type.name === 'image' && node.attrs.fileId && !node.attrs.src && !failedPictures.current.has(node.attrs.fileId)) waiting.add(node.attrs.fileId)
      })
      if (!waiting.size) return
      let failed = 0
      Promise.allSettled([...waiting].map((fileId) => pictures.resolve(fileId, { retry: pictureRetry > 0 })
        .then((src) => ({ fileId, src })))).then((results) => {
        if (cancelled || editor.isDestroyed) return
        const found = new Map(results.filter((result) => result.status === 'fulfilled').map((result) => [result.value.fileId, result.value.src]))
        for (const fileId of waiting) if (!found.has(fileId)) failedPictures.current.add(fileId)
        failed = results.length - found.size
        setPictureProblem(failedPictures.current.size || failed)
        if (!found.size) return
        const { tr } = editor.state
        editor.state.doc.descendants((node, position) => {
          if (node.type.name === 'image' && found.has(node.attrs.fileId) && !node.attrs.src) {
            tr.setNodeMarkup(position, undefined, { ...node.attrs, src: found.get(node.attrs.fileId) })
          }
        })
        if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta('noteImageShown', true))
      })
    }
    show()
    editor.on('update', show)
    return () => { cancelled = true; editor.off('update', show) }
  }, [editor, pictureFiles, pictures, pictureRetry])

  useEffect(() => {
    // The description panel belongs to the selected picture; close it when the selection moves on.
    if (!editor || panel?.type !== 'alt') return
    const closeWhenDeselected = () => { if (!editor.isActive('image')) setPanel(null) }
    editor.on('selectionUpdate', closeWhenDeselected)
    return () => { editor.off('selectionUpdate', closeWhenDeselected) }
  }, [editor, panel])

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(rootRef.current) && document.fullscreenElement === rootRef.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  const locked = disabled || !editor
  const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled

  async function addImages(files, position) {
    if (locked) return
    if (noPictures) {
      setNotice(picturesHint)
      return
    }
    if (pictureFiles) {
      setNotice('')
      setPendingImages((count) => count + files.length)
      const results = await Promise.allSettled(files.map((file) => pictures.upload(file)))
      setPendingImages((count) => count - files.length)
      if (editor.isDestroyed || !editor.isEditable) return
      const images = results.filter((result) => result.status === 'fulfilled').map(({ value }) => ({
        type: 'image',
        attrs: { src: value.src, fileId: value.id, ...(value.width ? { width: value.width, height: value.height } : {}) },
      }))
      const failures = results.filter((result) => result.status === 'rejected')
      if (failures.length) {
        const reason = failures[0].reason?.message || 'Use a PNG, JPEG, GIF or WebP picture.'
        setNotice(results.length === 1
          ? `That picture could not be added. ${reason}`
          : `${failures.length} of ${results.length} pictures could not be added. ${reason}`)
      }
      if (images.length) insertImages(images, position)
      return
    }
    setNotice('')
    setPendingImages((count) => count + files.length)
    const results = await Promise.allSettled(files.map(imageFileToSrc))
    setPendingImages((count) => count - files.length)
    if (editor.isDestroyed || !editor.isEditable) return
    const images = results.filter((result) => result.status === 'fulfilled')
      .map((result) => ({ type: 'image', attrs: { src: result.value } }))
    const failed = results.length - images.length
    if (failed) {
      setNotice(results.length === 1
        ? 'That picture could not be added. Use a PNG, JPEG, GIF or WebP image.'
        : `${failed} of ${results.length} pictures could not be added. Use PNG, JPEG, GIF or WebP images.`)
    }
    if (images.length) insertImages(images, position)
  }

  /**
   * Insert pictures and put the cursor after them. Left alone, the editor
   * selects the new picture, so the next paste or keystroke would replace it.
   */
  function insertImages(images, position) {
    const chain = editor.chain().focus()
    const at = position == null ? null : Math.min(position, editor.state.doc.content.size)
    ;(at == null ? chain.insertContent(images) : chain.insertContentAt(at, images))
      .command(({ tr }) => {
        const end = tr.selection.to
        let after = Selection.findFrom(tr.doc.resolve(end), 1, true)
        if (!after) {
          tr.insert(end, editor.schema.nodes.paragraph.create())
          after = TextSelection.create(tr.doc, end + 1)
        }
        tr.setSelection(after)
        return true
      })
      .run()
  }
  useEffect(() => { addImagesRef.current = addImages })

  function run(command, ...args) {
    if (!locked) editor.chain().focus()[command](...args).run()
  }

  function openLink() {
    if (locked) return
    setPanel({
      type: 'link',
      href: editor.getAttributes('link').href || '',
      selection: { from: editor.state.selection.from, to: editor.state.selection.to },
    })
  }

  function togglePanel(type) {
    if (!locked) setPanel((current) => (current?.type === type ? null : { type }))
  }

  function align(value) {
    if (locked) return
    if (state?.image) run('updateAttributes', 'image', { align: value === 'left' || value === 'justify' ? null : value })
    else run('setTextAlign', value)
  }

  function toggleFullscreen() {
    if (document.fullscreenElement === rootRef.current) {
      document.exitFullscreen?.()
      return
    }
    rootRef.current?.requestFullscreen?.()
      .then(() => editor?.commands.focus())
      .catch(() => setNotice('Full screen is not available in this browser window.'))
  }

  const closePanel = () => { setPanel(null); editor?.commands.focus() }
  const status = pendingImages
    ? `${pictureFiles ? 'Uploading' : 'Adding'} ${pendingImages === 1 ? 'picture' : `${pendingImages} pictures`}…`
    : notice || (pictureProblem ? `${pictureProblem === 1 ? 'A picture' : `${pictureProblem} pictures`} couldn’t be shown right now. ${pictureProblem === 1 ? 'It is' : 'They are'} still saved.` : '')

  return (
    <FieldFrame id={fieldId} label={label} required={required} hint={hint} error={error} className={className}>
      {({ invalid }) => (
        <div
          ref={rootRef}
          className={theme.cx('text-editor text-editor--rich', invalid && 'text-editor--invalid', disabled && 'text-editor--disabled',
            fullscreen && 'text-editor--fullscreen', simpleToolbar && 'text-editor--simple')}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
              event.preventDefault()
              event.stopPropagation()
              openLink()
            }
          }}
        >
          <div className="text-editor-toolbar" role="toolbar" aria-label={`${label || 'Editor'} formatting`}>
            {!simpleToolbar && <div className="text-editor-tool-group" role="group" aria-label="History">
              <ToolbarButton label="Undo" keys="Z" disabled={locked || !state?.undo} onClick={() => run('undo')}><Undo2 size={16} /></ToolbarButton>
              <ToolbarButton label="Redo" keys="Shift+Z" disabled={locked || !state?.redo} onClick={() => run('redo')}><Redo2 size={16} /></ToolbarButton>
            </div>}
            {showAllTools && <div className="text-editor-tool-group" role="group" aria-label="Text size">
              <select className="text-editor-style-select" aria-label="Text style" disabled={locked} value={state?.block || ''}
                onChange={(event) => {
                  if (event.target.value === 'paragraph') run('setParagraph')
                  else run('setHeading', { level: Number(event.target.value) })
                }}>
                <option value="" disabled>Text style</option>
                <option value="paragraph">Paragraph</option>
                <option value="1">Heading 1</option>
                <option value="2">Heading 2</option>
                <option value="3">Heading 3</option>
              </select>
              <select className="text-editor-style-select" aria-label="Font size" disabled={locked} value={state?.fontSize || ''}
                onChange={(event) => (event.target.value ? run('setFontSize', event.target.value) : run('unsetFontSize'))}>
                <option value="">Default size</option>
                {state?.fontSize && !FONT_SIZES.includes(state.fontSize) && <option value={state.fontSize}>{state.fontSize}</option>}
                {FONT_SIZES.map((size) => <option key={size} value={size}>{size.replace('px', '')}</option>)}
              </select>
            </div>}
            <div className="text-editor-tool-group" role="group" aria-label="Text formatting">
              {formats.filter((format) => simpleToolbar ? ['bold', 'italic'].includes(format.mark)
                : descriptionProfile ? ['bold', 'italic', 'underline', 'strike'].includes(format.mark)
                : showAllTools || format.compact).map(({ label: actionLabel, mark, command, icon: Icon, keys }) => (
                <ToolbarButton key={mark} label={actionLabel} keys={keys} active={Boolean(state?.active[mark])} disabled={locked}
                  onClick={() => run(command)}><Icon size={16} aria-hidden="true" /></ToolbarButton>
              ))}
              {showAllTools && <>
                <ToolbarButton label="Text color" active={panel?.type === 'color'} disabled={locked} onClick={() => togglePanel('color')}>
                  <span className="text-editor-color-icon"><Baseline size={16} aria-hidden="true" /><span style={{ background: state?.color || 'currentColor' }} /></span>
                </ToolbarButton>
                <ToolbarButton label="Highlight color" active={panel?.type === 'highlight'} disabled={locked} onClick={() => togglePanel('highlight')}>
                  <span className="text-editor-color-icon"><Highlighter size={16} aria-hidden="true" /><span style={{ background: state?.highlight || 'transparent' }} /></span>
                </ToolbarButton>
              </>}
            </div>
            {(showAllTools || (state?.image && !descriptionProfile)) && <div className="text-editor-tool-group" role="group" aria-label="Alignment">
              {alignments.filter(({ value }) => !state?.image || value !== 'justify').map(({ value, label: actionLabel, icon: Icon }) => (
                <ToolbarButton key={value} label={state?.image ? `${actionLabel.replace('Align', 'Align image')}` : actionLabel}
                  active={state?.align === value} disabled={locked} onClick={() => align(value)}><Icon size={16} aria-hidden="true" /></ToolbarButton>
              ))}
            </div>}
            <div className="text-editor-tool-group" role="group" aria-label="Lists">
              {lists.filter((list) => simpleToolbar ? list.mark === 'bulletList'
                : !descriptionProfile && (showAllTools || list.compact) || (descriptionProfile && list.mark !== 'taskList' && list.compact)).map(({ label: actionLabel, mark, command, icon: Icon }) => (
                <ToolbarButton key={mark} label={actionLabel} active={Boolean(state?.active[mark])} disabled={locked}
                  onClick={() => run(command)}><Icon size={16} aria-hidden="true" />{simpleToolbar && <span aria-hidden="true">List</span>}</ToolbarButton>
              ))}
              {showAllTools && <>
                <ToolbarButton label="Indent list item" disabled={locked || !state?.indent}
                  onClick={() => run('sinkListItem', editor.isActive('taskItem') ? 'taskItem' : 'listItem')}><IndentIncrease size={16} /></ToolbarButton>
                <ToolbarButton label="Outdent list item" disabled={locked || !state?.outdent}
                  onClick={() => run('liftListItem', editor.isActive('taskItem') ? 'taskItem' : 'listItem')}><IndentDecrease size={16} /></ToolbarButton>
              </>}
            </div>
            {!simpleToolbar && <div className="text-editor-tool-group" role="group" aria-label="Insert">
              <ToolbarButton label={state?.active.link ? 'Edit link' : 'Insert link'} keys="K" active={Boolean(state?.active.link)} disabled={locked}
                onClick={openLink}><Link2 size={16} /></ToolbarButton>
              {showAllTools && <ToolbarButton label="Remove link" disabled={locked || !state?.active.link}
                onClick={() => run('unsetLink')}><Unlink size={16} /></ToolbarButton>}
              {descriptionProfile && blocks.filter((block) => block.mark === 'blockquote').map(({ label: actionLabel, mark, command, icon: Icon }) => (
                <ToolbarButton key={mark} label={actionLabel} active={Boolean(state?.active[mark])} disabled={locked}
                  onClick={() => run(command)}><Icon size={16} aria-hidden="true" /></ToolbarButton>
              ))}
              {!descriptionProfile && !noPictures && <ToolbarButton label="Insert image" active={panel?.type === 'image'} disabled={locked} onClick={() => togglePanel('image')}><ImagePlus size={16} /></ToolbarButton>}
              {showAllTools && <>
                <ToolbarButton label="Insert table" disabled={locked || Boolean(state?.table)}
                  onClick={() => run('insertTable', { rows: 3, cols: 3, withHeaderRow: true })}><Table size={16} /></ToolbarButton>
                {blocks.map(({ label: actionLabel, mark, command, icon: Icon }) => (
                  <ToolbarButton key={mark} label={actionLabel} active={Boolean(state?.active[mark])} disabled={locked}
                    onClick={() => run(command)}><Icon size={16} aria-hidden="true" /></ToolbarButton>
                ))}
                <ToolbarButton label="Insert divider" disabled={locked} onClick={() => run('setHorizontalRule')}><Minus size={16} /></ToolbarButton>
              </>}
            </div>}
            {showAllTools && <div className="text-editor-tool-group" role="group" aria-label="Cleanup and view">
              <ToolbarButton label="Clear formatting" disabled={locked}
                onClick={() => editor.chain().focus().clearNodes().unsetAllMarks().unsetTextAlign().run()}>
                <RemoveFormatting size={16} />
              </ToolbarButton>
              {canFullscreen && <ToolbarButton label={fullscreen ? 'Exit full screen' : 'Full screen'} active={fullscreen} disabled={!editor}
                onClick={toggleFullscreen}>{fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</ToolbarButton>}
            </div>}
            {compactToolbar && !fullscreen && !descriptionProfile && !simpleToolbar && <ToolbarButton label={expandedToolbar ? 'Less formatting' : 'More formatting'} active={expandedToolbar}
              disabled={locked} onClick={() => setExpandedToolbar((open) => !open)}><MoreHorizontal size={16} /></ToolbarButton>}
            {state?.image && !locked && <div className="text-editor-tool-group text-editor-context-tools" role="group" aria-label="Image">
              <ToolbarButton label="Image description" active={panel?.type === 'alt'} onClick={() => togglePanel('alt')}><Captions size={16} /></ToolbarButton>
              <ToolbarButton label="Original image size" disabled={!state.image.sized}
                onClick={() => run('updateAttributes', 'image', { width: null, height: null })}><RotateCcw size={16} /></ToolbarButton>
              <ToolbarButton label="Remove image" onClick={() => run('deleteSelection')}><Trash2 size={16} /></ToolbarButton>
            </div>}
            {state?.table && !locked && <div className="text-editor-tool-group text-editor-context-tools" role="group" aria-label="Table">
              {tableTools.map(({ label: actionLabel, command, icon: Icon }) => (
                <ToolbarButton key={command} label={actionLabel} disabled={!state.table[command]} onClick={() => run(command)}>
                  <Icon size={16} aria-hidden="true" />
                </ToolbarButton>
              ))}
            </div>}
          </div>
          {panel && !locked && (
            panel.type === 'link' ? <LinkPanel key={JSON.stringify(panel)} draft={panel} editor={editor} disabled={disabled} close={closePanel} />
              : panel.type === 'image' ? <ImagePanel disabled={disabled} close={closePanel}
                onFiles={(files) => addImages(files)} onUrl={pictureFiles ? null : (src) => insertImages([{ type: 'image', attrs: { src } }])} />
                : panel.type === 'alt' && state?.image ? <ImageDescriptionPanel editor={editor} initial={state.image.alt} disabled={disabled} close={closePanel} />
                  : panel.type === 'color' || panel.type === 'highlight'
                    ? <ColorPanel key={panel.type} kind={panel.type} editor={editor} disabled={disabled} close={closePanel}
                      current={panel.type === 'color' ? state?.color : state?.highlight} />
                    : null
          )}
          <div className="text-editor-surface" style={{ '--editor-min-height': `${minHeight}rem` }} onClick={(event) => {
            if (event.target === event.currentTarget) editor?.commands.focus()
          }}>
            <EditorContent editor={editor} />
          </div>
          <div className={theme.cx('text-editor-footer', simpleToolbar && 'text-editor-footer--quiet')} id={`${fieldId}-status`}>
            {!simpleToolbar && <span className="text-editor-counter">
              {state?.words || 0} {(state?.words || 0) === 1 ? 'word' : 'words'}
              {' · '}{state?.characters || 0} {(state?.characters || 0) === 1 ? 'character' : 'characters'}
            </span>}
            <span className="text-editor-notice" role="status">{status}</span>
            {pictureProblem > 0 && !pendingImages && !notice && (
              <button type="button" className="app-link text-editor-retry" onClick={() => {
                failedPictures.current.clear()
                setPictureProblem(0)
                setPictureRetry((count) => count + 1)
              }}>Try again</button>
            )}
          </div>
        </div>
      )}
    </FieldFrame>
  )
}
