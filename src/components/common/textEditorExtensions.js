import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import Image from '@tiptap/extension-image'
import TextAlign from '@tiptap/extension-text-align'
import { BackgroundColor, Color, FontSize, TextStyle } from '@tiptap/extension-text-style'
import { TableKit } from '@tiptap/extension-table'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { isSafeImageSrc, isSafeLinkUrl } from '../../utils/richText'

const NOTE_FILE_ID = /^[a-f0-9]{24}$/

export const IMAGE_ALIGNMENTS = ['left', 'center', 'right']

const pixels = (value) => (/^\d{1,5}$/.test(value || '') && Number(value) > 0 ? Number(value) : null)

/** Pictures: embedded or web-hosted only, resizable, with optional alignment. */
const EditorImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: { default: null, parseHTML: (element) => pixels(element.getAttribute('width')) },
      height: { default: null, parseHTML: (element) => pixels(element.getAttribute('height')) },
      align: {
        default: null,
        parseHTML: (element) => (IMAGE_ALIGNMENTS.includes(element.dataset.align) ? element.dataset.align : null),
        renderHTML: ({ align }) => (align ? { 'data-align': align } : {}),
      },
      // A picture uploaded as a client file. Saved notes keep only this reference; the editor
      // fills in a private local address to show it, which is removed again before saving.
      fileId: {
        default: null,
        parseHTML: (element) => (NOTE_FILE_ID.test(element.dataset.clientFileId || '') ? element.dataset.clientFileId : null),
        renderHTML: ({ fileId }) => (fileId ? { 'data-client-file-id': fileId } : {}),
      },
    }
  },
  parseHTML() {
    return [
      { tag: 'img[data-client-file-id]', getAttrs: (element) => (NOTE_FILE_ID.test(element.dataset.clientFileId || '') ? null : false) },
      { tag: 'img[src]', getAttrs: (element) => (isSafeImageSrc(element.getAttribute('src')) ? null : false) },
    ]
  },
})

export function editorExtensions({ placeholder, profile }) {
  const link = { openOnClick: false, defaultProtocol: 'https', isAllowedUri: isSafeLinkUrl }
  if (profile === 'description') {
    return [
      StarterKit.configure({
        heading: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        link,
      }),
      Placeholder.configure({ placeholder }),
    ]
  }
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link,
    }),
    Placeholder.configure({ placeholder }),
    TextStyle,
    Color,
    BackgroundColor,
    FontSize,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Subscript,
    Superscript,
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: true } }),
    EditorImage.configure({
      allowBase64: true,
      resize: {
        enabled: true,
        directions: ['top-left', 'top-right', 'bottom-left', 'bottom-right'],
        minWidth: 40,
        minHeight: 40,
        alwaysPreserveAspectRatio: true,
      },
    }),
  ]
}
