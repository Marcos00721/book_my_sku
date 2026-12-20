import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useWorkspace } from '../../hooks/WorkspaceContext'
import { useResource } from '../../hooks/useResource'
import { useMutation } from '../../hooks/useMutation'
import { mutate, readData, queryPath } from '../../services/workspace'
import { sendImageBytes } from '../../services/productImageUpload'
import {
  Action,
  ErrorNotice,
} from '../../components/workspace/Elements'
import { VariantSelect } from '../../components/workspace/VariantSelect'
import {
  ConflictReview,
  MutationRetry,
} from '../../components/workspace/RecordTools'
import { useDraftGuard } from '../../hooks/useDraftGuard'
import { MultipleUploader } from '../../components/common/uploader'
import { Button } from '../../components/common'
import { askConfirm } from '../../components/common/confirm'
import { ProductImageList, ProductImagePreviewContent } from '../../components/customProducts/ProductImageList'
import { Skeleton } from '../../components/ui/Skeleton'
import '../../styles/product-media.css'

const IMAGE_PLACEHOLDER = {
  label: 'Upload product images',
  accept: ['image/jpeg', 'image/png', 'image/webp'],
  hint: 'JPG, PNG or WebP · up to 10 MB each · up to 20 images · a white background works best',
}

const MAX_FILES = 20
const MAX_SIZE_MB = 10

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')
}

/** One plain line under the library heading: which cover is in use, or how to see a photo bigger. */
function coverNote(media, variantId, editable) {
  if (!media.items?.length) return null
  if (!media.source) return editable ? 'No cover yet. Pick a photo and press Set as cover.' : 'No cover yet.'
  if (variantId) return media.source === 'variant' ? 'This variant has its own cover.' : 'This variant uses the product cover.'
  return 'Click a photo to see it full size.'
}

/** Short-lived private access URLs for ready assets. */
function useAssetAccessUrls(path, assets) {
  const [urls, setUrls] = useState({})
  const request = useRef(0)

  useEffect(() => {
    const ticket = ++request.current
    let cancelled = false
    const ready = (assets || []).filter((asset) => asset.state === 'ready')

    ;(async () => {
      if (!ready.length) {
        if (!cancelled && ticket === request.current) setUrls({})
        return
      }
      const next = {}
      await Promise.all(
        ready.map(async (asset) => {
          try {
            const result = await readData(`${path}/media/${asset.id}/access`)
            const url = new URL(result.url)
            if (url.protocol !== 'https:' || url.username || url.password) return
            next[asset.id] = {
              href: url.href,
              ttl: Math.min(300, Number(result.expiresInSeconds) || 300),
            }
          } catch {
            /* thumb failure is non-fatal */
          }
        }),
      )
      if (!cancelled && ticket === request.current) setUrls(next)
    })()

    return () => {
      cancelled = true
    }
  }, [path, assets])

  useEffect(() => {
    const timers = Object.entries(urls).map(([id, entry]) =>
      setTimeout(() => {
        setUrls((current) => {
          if (!current[id]) return current
          const copy = { ...current }
          delete copy[id]
          return copy
        })
      }, Math.max(0, (entry.ttl || 300) * 1000)),
    )
    return () => timers.forEach(clearTimeout)
  }, [urls])

  return urls
}

// `actions` adds buttons to the heading, such as the one that opens the mockups.
export function ProductMedia({ path, product, changed, actions }) {
  const workspace = useWorkspace()
  const [variantId, setVariant] = useState('')
  const resource = useResource(queryPath(`${path}/media`, { variantId }))
  const [busyUpload, setBusyUpload] = useState(false)
  const [intentError, setIntentError] = useState(null)
  const [revisionDraft, setRevisionDraft] = useState(null)
  const [cleanupResult, setCleanupResult] = useState('')
  const association = useMutation()
  const cleanup = useMutation()
  /** Same original bytes → reuse reserved asset id for PUT retry. */
  const reserved = useRef(new Map())

  const editable =
    workspace.canWrite('products.edit') &&
    product.status !== 'archived'

  useDraftGuard(busyUpload)

  // While another "Cover for" choice loads, keep the last photos on screen (with actions off)
  // so the upload box and library don't vanish and uploads in progress keep going.
  const [lastMedia, setLastMedia] = useState(null)
  if (resource.data && resource.data !== lastMedia) setLastMedia(resource.data)
  const media = resource.data ?? (resource.loading ? lastMedia : null)
  const accessUrls = useAssetAccessUrls(path, media?.items)
  const revision = revisionDraft ?? media?.revision ?? product.revision
  const actionsDisabled = !editable || busyUpload || resource.loading ||
    association.pending || association.uncertain || cleanup.pending || cleanup.uncertain

  function reload() {
    setRevisionDraft(null)
    resource.reload()
    changed()
  }

  // An image the server is still processing turns ready on its own, so look again
  // every few seconds, for about a minute at most.
  const processing = Boolean(media?.items?.some((asset) => asset.state === 'processing'))
  const processingChecks = useRef(0)
  const reloadMedia = resource.reload
  useEffect(() => {
    if (!processing) {
      processingChecks.current = 0
      return undefined
    }
    if (busyUpload || processingChecks.current >= 20) return undefined
    const timer = setTimeout(() => {
      processingChecks.current += 1
      reloadMedia()
    }, 3000)
    return () => clearTimeout(timer)
  }, [processing, busyUpload, media, reloadMedia])

  const existingItems = useMemo(() => {
    const items = media?.items || []
    return items.map((asset) => {
      const isCover = media?.effectiveAssetId === asset.id
      const access = accessUrls[asset.id]
      const failed = asset.state === 'failed'
      const ready = asset.state === 'ready'
      return {
        id: asset.id,
        assetId: asset.id,
        name: asset.filename || `Image ${asset.id.slice(-6)}`,
        size: asset.size ?? 0,
        type: asset.type || '',
        version: asset.version,
        sha256: asset.sha256,
        status: ready ? 'uploaded' : failed ? 'failed' : 'pending',
        progress: ready ? 100 : 0,
        previewUrl: access?.href,
        remote: true,
        isCover,
        inherited: isCover && Boolean(variantId) && media.source === 'primary',
        canRemove: editable && isCover && (!variantId || media.source === 'variant'),
        actionsDisabled,
        removeLabel: variantId ? 'Clear variant cover' : 'Clear cover',
        error: failed
          ? 'This file couldn’t be used. Upload it again.'
          : undefined,
      }
    })
  }, [accessUrls, media, variantId, actionsDisabled, editable])

  const uploadFile = useCallback(
    async (file, { signal, onProgress }) => {
      setIntentError(null)
      let bytes
      try {
        bytes = await file.arrayBuffer()
      } catch {
        throw new Error('The image could not be read. Select it again.')
      }
      const hash = await sha256Hex(bytes)
      const cacheKey = `${hash}:${file.type}`
      let assetId = reserved.current.get(cacheKey)

      if (!assetId) {
        try {
          const data = await mutate('post', `${path}/media/intents`, {
            expectedRevision: revision,
            sha256: hash,
            type: file.type,
          })
          assetId = data.id
          reserved.current.set(cacheKey, assetId)
        } catch (failure) {
          setIntentError(failure)
          throw new Error(
            failure?.message ||
              'Could not reserve an upload slot. Please try again.',
            { cause: failure },
          )
        }
      }

      try {
        await sendImageBytes(
          `${path}/media/${assetId}/content`,
          bytes,
          file.type,
          signal,
          onProgress,
        )
      } catch (failure) {
        if (signal.aborted) throw failure
        // Keep reserved asset id so Retry reuses the same PUT target + bytes.
        throw new Error(
          failure?.message || 'Upload failed. Please try again.',
          { cause: failure },
        )
      }
      reserved.current.delete(cacheKey)
      return { assetId }
    },
    [path, revision],
  )

  async function associate(assetId) {
    if (actionsDisabled) return
    setIntentError(null)
    if (
      await association.run('post', `${path}/media/association`, {
        expectedRevision: revision,
        assetId,
        ...(variantId ? { variantId } : {}),
      })
    ) {
      reload()
    }
  }

  async function removeRemote(item) {
    if (actionsDisabled || !item.canRemove) return
    const ok = await askConfirm({
      title: variantId ? 'Clear variant cover?' : 'Clear cover image?',
      message: variantId
        ? 'This variant will use the product cover again. The photo stays in the library.'
        : 'This product will have no cover. The photo stays in the library.',
      confirmLabel: 'Clear',
      cancelLabel: 'Cancel',
      tone: 'danger',
    })
    if (!ok) return
    await associate(null)
  }

  function finishCleanup(data) {
    const removed = data?.removed ?? 0
    const failed = data?.failed ?? 0
    const kept = 'Images still in use, or not old enough yet, were kept.'
    setCleanupResult(data
      ? `${removed} image${removed === 1 ? '' : 's'} removed.${failed ? ` ${failed} couldn’t be removed.` : ''} ${kept}`
      : `Cleanup completed. ${kept}`)
    resource.reload()
  }

  const mediaDisabled = resource.error?.code === 'MEDIA_DISABLED'

  return (
    <div className="product-media">
      <div className="section-heading">
        <h2>Catalog images</h2>
        <div className="actions product-media-actions">
          {actions}
          <Action variant="icon-button" aria-label="Refresh images" title="Refresh images" onClick={() => resource.reload()}>
            <RefreshCw size={16} aria-hidden="true" className={resource.loading ? 'motion-safe:animate-spin' : undefined} />
          </Action>
        </div>
      </div>

      <p className="product-media-lead">
        The <strong>cover</strong> is the main photo of this product. Variants
        use it unless they have their own.
      </p>

      <ErrorNotice error={resource.error} retry={resource.reload} />
      {mediaDisabled && (
        <p className="notice">
          Image uploads aren’t turned on for this workspace yet, so photos
          can’t be added here.
        </p>
      )}
      <ErrorNotice
        error={intentError || association.error || cleanup.error}
      />
      <MutationRetry mutation={association} saved={reload} />
      <MutationRetry mutation={cleanup} saved={finishCleanup} />
      <ConflictReview
        error={intentError}
        path={path}
        values={{ revision }}
        onReview={(current) => {
          setRevisionDraft(current.revision)
          setIntentError(null)
        }}
      />

      {resource.loading && !media ? (
        <div className="product-media-skeleton" role="status" aria-busy="true">
          <span className="sr-only">Loading images…</span>
          <Skeleton className="product-media-skeleton-drop" />
          <div className="product-image-grid">
            {[0, 1, 2, 3].map((index) => <Skeleton key={index} className="product-media-skeleton-card" />)}
          </div>
        </div>
      ) : null}

      {media && !mediaDisabled ? (
        <>
          <MultipleUploader
            readOnly={!editable}
            filePlaceholder={IMAGE_PLACEHOLDER}
            maxSizeMB={MAX_SIZE_MB}
            maxFiles={MAX_FILES}
            disabled={!editable || association.pending || association.uncertain || cleanup.pending || cleanup.uncertain}
            ListComponent={ProductImageList}
            PreviewContent={ProductImagePreviewContent}
            showSummary={false}
            listProps={{ note: resource.loading ? 'Loading…' : coverNote(media, variantId, editable) }}
            listToolbar={
              <div className="product-image-target">
                <VariantSelect path={path} label="Cover for" emptyLabel="Whole product" hideWhenNone
                  disabled={busyUpload} value={variantId} change={setVariant} />
              </div>
            }
            existing={existingItems}
            uploadFile={editable ? uploadFile : undefined}
            onBusyChange={setBusyUpload}
            onUploaded={reload}
            onSetCover={
              editable
                ? (item) => {
                    if (item.assetId) void associate(item.assetId)
                  }
                : undefined
            }
            onRemove={editable ? removeRemote : undefined}
          />

          {editable && (
            <div className="product-media-cleanup">
              <p className="muted">Remove old photos that no cover or sent document uses.</p>
              <Button
                variant="secondary"
                disabled={actionsDisabled}
                onClick={async () => {
                  const ok = await askConfirm({
                    title: 'Clean up unused images?',
                    message:
                      'Remove old photos that no cover or sent document uses? Photos still in use are kept.',
                    confirmLabel: 'Clean up',
                    cancelLabel: 'Cancel',
                  })
                  if (!ok) return
                  setCleanupResult('')
                  const result = await cleanup.run('post', `${path}/media/cleanup`, {})
                  if (result) finishCleanup(result.data)
                }}
              >
                {cleanup.pending ? 'Cleaning up…' : 'Clean up unused images'}
              </Button>
            </div>
          )}
          {cleanupResult && <p className="notice" role="status">{cleanupResult}</p>}
        </>
      ) : null}
    </div>
  )
}
