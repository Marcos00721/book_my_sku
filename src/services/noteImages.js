// Pictures in client notes. Each picture is uploaded as a client file first; the saved notes keep
// only <img data-client-file-id="…">. To show it, the file is fetched through a short-lived private
// link and turned into a local object URL. Links and object URLs never go into the saved notes.
import { ApiError } from './api'
import { clientFileLink, readClientFiles, uploadClientFile } from './clientFiles'

const RASTER = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }
const EXTENSIONS = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }
export const NOTE_FILE_ID = /^[a-f0-9]{24}$/
// A picture wider than this starts smaller in the notes; it can be resized after.
const START_WIDTH = 640

const wait = ms => new Promise(resolve => { setTimeout(resolve, ms) })

function pictureType(file) {
  if (RASTER[file.type]) return file.type
  const extension = String(file.name || '').split('.').at(-1).toLowerCase()
  return EXTENSIONS[extension] || ''
}

function naturalSize(url) {
  return new Promise(resolve => {
    const image = new window.Image()
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => resolve(null)
    image.src = url
  })
}

/** Remove runtime picture addresses before notes are saved: only the file reference is kept. */
export function serializeNoteImages(html) {
  if (!html || !html.includes('data-client-file-id')) return html
  const document = new DOMParser().parseFromString(html, 'text/html')
  for (const image of document.querySelectorAll('img[data-client-file-id]')) {
    image.removeAttribute('src')
    image.removeAttribute('srcset')
  }
  return document.body.innerHTML
}

/**
 * Uploads and shows note pictures for one client. `filesPath` is the client's files path.
 * Call `release()` when the screen closes, so the browser frees the pictures.
 */
export function createNoteImageStore(filesPath) {
  const urls = new Map()
  const types = new Map()
  let metadata = null
  let released = false

  async function fileInfo(id, refresh = false) {
    if (types.has(id)) return { contentType: types.get(id), state: 'ready' }
    if (!metadata || refresh) {
      metadata = readClientFiles(filesPath).catch(error => { metadata = null; throw error })
    }
    const list = await metadata
    return list.items.find(item => item.id === id) || null
  }

  return {
    kind: 'client-files',

    /** Upload one picture and wait until the server has checked it. Returns `{ id, src, width, height }`. */
    async upload(file) {
      const type = pictureType(file)
      if (!type) throw new ApiError('Use a PNG, JPEG, GIF or WebP picture.', { code: 'NOTE_IMAGE_TYPE' })
      const key = crypto.randomUUID()
      let result = null
      // The same key returns the same upload, so asking again only checks whether it is ready.
      for (let attempt = 0; attempt < 8; attempt += 1) {
        result = await uploadClientFile(filesPath, file, { key })
        if (result?.currentState === 'ready' || result?.file?.state === 'ready') break
        await wait(1500)
      }
      const id = result?.file?.id
      if (!id || !(result.currentState === 'ready' || result.file.state === 'ready')) {
        throw new ApiError('The picture is still being saved. Try adding it again in a moment.', { code: 'NOTE_IMAGE_PENDING' })
      }
      types.set(id, result.file.contentType || type)
      const src = URL.createObjectURL(file)
      if (released) URL.revokeObjectURL(src)
      else urls.set(id, Promise.resolve(src))
      const size = await naturalSize(src)
      if (!size?.width || !size?.height) return { id, src, width: null, height: null }
      const scale = Math.min(1, START_WIDTH / size.width)
      return {
        id, src,
        width: Math.max(1, Math.min(9999, Math.round(size.width * scale))),
        height: Math.max(1, Math.min(9999, Math.round(size.height * scale))),
      }
    },

    /** A local address for a saved picture. Rejects when the picture can't be shown. */
    resolve(id, { retry = false } = {}) {
      if (!NOTE_FILE_ID.test(id || '')) return Promise.reject(new ApiError('This picture is not available.', { code: 'NOTE_IMAGE_UNAVAILABLE' }))
      if (retry) urls.delete(id)
      if (!urls.has(id)) {
        const loading = (async () => {
          const info = await fileInfo(id, retry)
          if (!info || info.state !== 'ready' || !RASTER[info.contentType]) {
            throw new ApiError('This picture is not available.', { code: 'NOTE_IMAGE_UNAVAILABLE' })
          }
          const link = await clientFileLink(filesPath, id)
          const response = await fetch(link, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
          if (!response.ok) throw new ApiError('This picture could not be loaded.', { code: 'NOTE_IMAGE_UNAVAILABLE' })
          const blob = new Blob([await response.arrayBuffer()], { type: info.contentType })
          const src = URL.createObjectURL(blob)
          if (released) URL.revokeObjectURL(src)
          return src
        })()
        loading.catch(() => urls.delete(id))
        urls.set(id, loading)
      }
      return urls.get(id)
    },

    /** The screen is open (again): pictures may be kept. */
    retain() {
      released = false
    },

    release() {
      released = true
      for (const pending of urls.values()) pending.then(src => URL.revokeObjectURL(src), () => {})
      urls.clear()
    },
  }
}
