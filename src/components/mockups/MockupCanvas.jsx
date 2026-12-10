import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Image as KonvaImage, Layer, Line, Rect, Shape, Stage, Text, Transformer } from 'react-konva'
import { processLogo, renderText, WARP_PAD, warpCanvas } from './mockupImages'

const MIN_SIZE = 12
const ROTATION_SNAPS = [0, 45, 90, 135, 180, 225, 270, 315]

function themeColor(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value ? `rgb(${value})` : fallback
}

/**
 * Render a layer at full surface size, undoing the display scale. Konva floors
 * the bitmap size, so nudge the ratio up to keep e.g. 600 px from becoming 599.
 */
function exportLayer(layer, surface, scale) {
  return layer.toCanvas({
    x: 0,
    y: 0,
    width: surface.width * scale,
    height: surface.height * scale,
    pixelRatio: (1 / scale) * (1 + 1e-9),
  })
}

function setCursor(event, cursor) {
  const container = event.target.getStage()?.container()
  if (container) container.style.cursor = cursor
}

/** One logo or text layer: drawn warped, hit-tested as its plain box. */
function DesignShape({ layer, raster, onSelect, onChange }) {
  const { kind, text, removeWhite, whiteLevel, tint, width, height, curve, wrap, tilt } = layer
  const source = useMemo(() => {
    if (kind === 'text') return renderText(text)
    return raster ? processLogo(raster, { removeWhite, whiteLevel, tint }) : null
  }, [kind, text, raster, removeWhite, whiteLevel, tint])
  const warped = useMemo(
    () => (source ? warpCanvas(source, width, height, { curve, wrap, tilt }) : null),
    [source, width, height, curve, wrap, tilt],
  )

  return (
    <Shape
      id={layer.id}
      x={layer.x}
      y={layer.y}
      width={width}
      height={height}
      offsetX={width / 2}
      offsetY={height / 2}
      rotation={layer.rotation}
      opacity={layer.opacity}
      globalCompositeOperation={layer.blend}
      visible={layer.visible}
      fill="#000"
      draggable
      sceneFunc={(context, shape) => {
        if (!warped) return
        const w = shape.width()
        const h = shape.height()
        context.drawImage(warped, 0, -h * WARP_PAD, w, h * (1 + 2 * WARP_PAD))
      }}
      hitFunc={(context, shape) => {
        context.beginPath()
        context.rect(0, 0, shape.width(), shape.height())
        context.closePath()
        context.fillStrokeShape(shape)
      }}
      onMouseDown={() => onSelect(layer.id)}
      onTouchStart={() => onSelect(layer.id)}
      onMouseEnter={(event) => setCursor(event, 'move')}
      onMouseLeave={(event) => setCursor(event, '')}
      onDragEnd={(event) => onChange(layer.id, { x: event.target.x(), y: event.target.y() })}
      onTransformEnd={(event) => {
        const node = event.target
        const next = {
          x: node.x(),
          y: node.y(),
          width: Math.max(MIN_SIZE, node.width() * Math.abs(node.scaleX())),
          height: Math.max(MIN_SIZE, node.height() * Math.abs(node.scaleY())),
          rotation: node.rotation(),
        }
        node.scaleX(1)
        node.scaleY(1)
        onChange(layer.id, next)
      }}
    />
  )
}

function PrintAreaGuides({ surface, scale, guides }) {
  const line = { stroke: '#9aa1ad', strokeWidth: 1 / scale, dash: [6 / scale, 6 / scale] }
  const label = { fontSize: 11 / scale, fill: '#6b7280', y: 6 / scale }
  return (
    <Layer listening={false}>
      <Rect width={surface.width} height={surface.height} fill="#f3f4f6" />
      <Line points={[surface.width / 2, 0, surface.width / 2, surface.height]} {...line} />
      <Text text="Front" x={surface.width / 2 + 6 / scale} {...label} />
      {guides.map((guide) => (
        <Line key={`line-${guide.label}`} points={[surface.width * guide.at, 0, surface.width * guide.at, surface.height]} {...line} stroke="#c4c8cf" />
      ))}
      {guides.map((guide) => (
        <Text key={`text-${guide.label}`} text={guide.label} x={surface.width * guide.at + 6 / scale} {...label} />
      ))}
    </Layer>
  )
}

/**
 * The editing surface. Layer positions are in surface pixels; the stage is scaled
 * to fit. Exports run at full surface size, so the saved image keeps its quality.
 */
export function MockupCanvas({
  ref,
  mode,
  surface,
  baseImage,
  layers,
  rasters,
  selectedId,
  guides = [],
  onSelect,
  onChange,
  onDesignChange,
}) {
  const containerRef = useRef(null)
  const designRef = useRef(null)
  const transformerRef = useRef(null)
  const [box, setBox] = useState({ width: 0, maxHeight: 0 })
  const [accent] = useState(() => themeColor('--color-primary', '#4f46e5'))

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setBox({
        width: entry.contentRect.width,
        maxHeight: Math.max(200, window.innerHeight * (mode === '3d' ? 0.24 : 0.6)),
      })
    })
    observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [mode])

  const scale = box.width ? Math.min(box.width / surface.width, box.maxHeight / surface.height) : 0

  useImperativeHandle(ref, () => ({
    /** The whole design (photo + layers in photo mode) at surface resolution. */
    exportCanvas() {
      if (!designRef.current || !scale) throw new Error('The editor is still loading. Try again in a moment.')
      return exportLayer(designRef.current, surface, scale)
    },
  }), [surface, scale])

  // Keep the resize/rotate handles on the selected layer.
  useEffect(() => {
    const transformer = transformerRef.current
    if (!transformer) return
    const node = selectedId ? transformer.getStage()?.findOne(`#${selectedId}`) : null
    transformer.nodes(node && node.visible() ? [node] : [])
    transformer.forceUpdate()
    transformer.getLayer()?.batchDraw()
  }, [selectedId, layers, scale])

  // 3D mode: hand the flat print area to the 3D view whenever it changes.
  useEffect(() => {
    if (!onDesignChange || !scale) return
    const frame = requestAnimationFrame(() => {
      if (designRef.current) onDesignChange(exportLayer(designRef.current, surface, scale))
    })
    return () => cancelAnimationFrame(frame)
  }, [layers, rasters, surface, scale, onDesignChange])

  function deselect(event) {
    if (event.target === event.target.getStage()) onSelect(null)
  }

  return (
    <div
      ref={containerRef}
      className={`mockup-canvas mockup-canvas--${mode}`}
      tabIndex={0}
      role="application"
      aria-label="Mockup canvas. Select a layer, then use the arrow keys to move it."
    >
      {scale > 0 && (
        <Stage
          width={Math.floor(surface.width * scale)}
          height={Math.floor(surface.height * scale)}
          scaleX={scale}
          scaleY={scale}
          onMouseDown={deselect}
          onTouchStart={deselect}
        >
          {mode === '3d' && <PrintAreaGuides surface={surface} scale={scale} guides={guides} />}
          <Layer ref={designRef}>
            {mode === 'photo' && (baseImage
              ? <KonvaImage image={baseImage} width={surface.width} height={surface.height} listening={false} />
              : <Rect width={surface.width} height={surface.height} fill="#f3f4f6" listening={false} />)}
            {layers.map((layer) => (
              <DesignShape key={layer.id} layer={layer} raster={rasters[layer.id]} onSelect={onSelect} onChange={onChange} />
            ))}
          </Layer>
          <Layer>
            <Transformer
              ref={transformerRef}
              rotationSnaps={ROTATION_SNAPS}
              anchorSize={10}
              anchorCornerRadius={3}
              anchorStroke={accent}
              borderStroke={accent}
              borderDash={[4, 3]}
              keepRatio
              flipEnabled={false}
              boundBoxFunc={(previous, next) => (
                Math.abs(next.width) < MIN_SIZE * scale || Math.abs(next.height) < MIN_SIZE * scale ? previous : next
              )}
            />
          </Layer>
        </Stage>
      )}
    </div>
  )
}
