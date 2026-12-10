import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { Button } from '../common/Button'
import { PRODUCT_COLORS, SHAPES } from './mockupModel'

const SNAPSHOT_SIZE = 1600

function latheMesh(points, material) {
  const profile = points.map(([x, y]) => new THREE.Vector2(x, y))
  return new THREE.Mesh(new THREE.LatheGeometry(profile, 128), material)
}

function configureTexture(texture, renderer) {
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy()
  return texture
}

function emptyTexture(renderer) {
  const canvas = document.createElement('canvas')
  canvas.width = 4
  canvas.height = 4
  return configureTexture(new THREE.CanvasTexture(canvas), renderer)
}

/** Soft round shadow under the product. */
function contactShadow() {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const context = canvas.getContext('2d')
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(0,0,0,0.34)')
  gradient.addColorStop(1, 'rgba(0,0,0,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 128, 128)
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.8, 3.8),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = 0.002
  return mesh
}

/** Product body plus a printable sleeve that carries the design texture. */
function buildProduct(shapeId, color, texture) {
  const group = new THREE.Group()
  const metal = PRODUCT_COLORS.find((item) => item.value === color)?.metal
  const body = metal
    ? new THREE.MeshStandardMaterial({ color, metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide })
    : new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.7, clearcoatRoughness: 0.18, side: THREE.DoubleSide })
  const trim = new THREE.MeshStandardMaterial({ color: '#26262a', roughness: 0.45, metalness: 0.25 })

  if (shapeId === 'mug') {
    group.add(latheMesh([[0, 0], [0.95, 0], [1, 0.05], [1, 2.2], [0.93, 2.2], [0.93, 0.16], [0, 0.16]], body))
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.1, 24, 64, Math.PI), body)
    handle.rotation.z = -Math.PI / 2
    handle.position.set(0.97, 1.1, 0)
    group.add(handle)
  } else if (shapeId === 'tumbler') {
    group.add(latheMesh([[0, 0], [0.78, 0], [0.8, 0.05], [0.98, 3.2], [0, 3.2]], body))
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.2, 96), trim)
    lid.position.y = 3.3
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.98, 0.07, 96), trim)
    top.position.y = 3.435
    group.add(lid, top)
  } else {
    group.add(latheMesh([[0, 0], [0.8, 0], [0.85, 0.06], [0.85, 2.45], [0.82, 2.62], [0.7, 2.82], [0.5, 2.98], [0.42, 3.06], [0.42, 3.3], [0, 3.3]], body))
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.46, 0.45, 64),
      metal ? trim : new THREE.MeshStandardMaterial({ color: '#c7cacf', metalness: 0.9, roughness: 0.3 }),
    )
    cap.position.y = 3.525
    group.add(cap)
  }

  // The sleeve starts at -180° so the middle of the print area faces the camera.
  const { band } = SHAPES[shapeId]
  const print = new THREE.Mesh(
    new THREE.CylinderGeometry(band.radiusTop, band.radiusBottom, band.top - band.bottom, 160, 1, true, -Math.PI, Math.PI * 2),
    new THREE.MeshStandardMaterial({
      map: texture,
      transparent: true,
      roughness: 0.5,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  )
  print.name = 'print'
  print.position.y = (band.top + band.bottom) / 2
  group.add(print)
  return group
}

function disposeGroup(group) {
  group.traverse((object) => {
    if (!object.isMesh) return
    object.geometry.dispose()
    object.material.dispose() // The shared design texture is disposed separately.
  })
}

function frameCamera({ camera, controls }, shapeId) {
  const height = SHAPES[shapeId].height
  const distance = height * 2.1 + 3.2
  controls.target.set(0, height / 2, 0)
  camera.position.set(0, height * 0.95, distance)
  controls.minDistance = distance * 0.45
  controls.maxDistance = distance * 1.8
  controls.update()
}

/** Turnable 3D product with the flat print-area design wrapped around it. */
export default function Mockup3DView({ ref, shape, color, design }) {
  const mountRef = useRef(null)
  const three = useRef(null)
  const [failed, setFailed] = useState(false)
  const [spinning, setSpinning] = useState(false)

  useEffect(() => {
    const mount = mountRef.current
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    } catch {
      Promise.resolve().then(() => setFailed(true))
      return undefined
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.outputColorSpace = THREE.SRGBColorSpace
    mount.append(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#f4f5f7')
    const pmrem = new THREE.PMREMGenerator(renderer)
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = environment
    const light = new THREE.DirectionalLight('#ffffff', 1.1)
    light.position.set(3, 6, 5)
    const shadow = contactShadow()
    scene.add(light, shadow)

    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    controls.enableDamping = true
    controls.minPolarAngle = 0.25
    controls.maxPolarAngle = Math.PI / 2 - 0.04
    controls.autoRotateSpeed = 2.4

    three.current = { renderer, scene, camera, controls, texture: emptyTexture(renderer), product: null }

    const resize = () => {
      const { clientWidth: width, clientHeight: height } = mount
      if (!width || !height) return
      renderer.setSize(width, height)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(mount)
    resize()
    renderer.setAnimationLoop(() => {
      controls.update()
      renderer.render(scene, camera)
    })

    return () => {
      observer.disconnect()
      renderer.setAnimationLoop(null)
      controls.dispose()
      if (three.current.product) disposeGroup(three.current.product)
      three.current.texture.dispose()
      shadow.geometry.dispose()
      shadow.material.map.dispose()
      shadow.material.dispose()
      environment.dispose()
      pmrem.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
      three.current = null
    }
  }, [])

  useEffect(() => {
    const state = three.current
    if (!state) return
    if (state.product) {
      state.scene.remove(state.product)
      disposeGroup(state.product)
    }
    state.product = buildProduct(shape, color, state.texture)
    state.scene.add(state.product)
  }, [shape, color])

  useEffect(() => {
    if (three.current) frameCamera(three.current, shape)
  }, [shape])

  useEffect(() => {
    const state = three.current
    if (!state || !design) return
    const current = state.texture.image
    if (current.width === design.width && current.height === design.height) {
      state.texture.image = design
      state.texture.needsUpdate = true
      return
    }
    const next = configureTexture(new THREE.CanvasTexture(design), state.renderer)
    const print = state.product?.getObjectByName('print')
    if (print) {
      print.material.map = next
      print.material.needsUpdate = true
    }
    state.texture.dispose()
    state.texture = next
  }, [design])

  useEffect(() => {
    if (three.current) three.current.controls.autoRotate = spinning
  }, [spinning])

  useImperativeHandle(ref, () => ({
    /** A square product shot of the current view, or null when 3D is unavailable. */
    async snapshot() {
      const state = three.current
      if (!state) return null
      const { renderer, scene, camera } = state
      const size = renderer.getSize(new THREE.Vector2())
      const ratio = renderer.getPixelRatio()
      renderer.setPixelRatio(1)
      renderer.setSize(SNAPSHOT_SIZE, SNAPSHOT_SIZE, false)
      camera.aspect = 1
      camera.updateProjectionMatrix()
      renderer.render(scene, camera)
      // toBlob copies the pixels now, so the view can be restored straight away.
      const blob = new Promise((resolve) => renderer.domElement.toBlob(resolve, 'image/png'))
      renderer.setPixelRatio(ratio)
      renderer.setSize(size.x, size.y, false)
      camera.aspect = size.x / size.y
      camera.updateProjectionMatrix()
      return blob
    },
  }), [])

  if (failed) {
    return (
      <div className="mockup-3d mockup-3d--failed" role="status">
        <p>3D preview needs WebGL, which is turned off in this browser. You can still design the print area below, and saving will keep the flat design.</p>
      </div>
    )
  }

  return (
    <div className="mockup-3d">
      <div
        ref={mountRef}
        className="mockup-3d-stage"
        role="img"
        aria-label={`3D preview of the ${SHAPES[shape].label.toLowerCase()}. Drag to turn it, scroll to zoom.`}
      />
      <div className="mockup-3d-controls">
        <Button size="sm" variant="secondary" aria-pressed={spinning} onClick={() => setSpinning((value) => !value)}>
          {spinning ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
          {spinning ? 'Stop turning' : 'Turn'}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => three.current && frameCamera(three.current, shape)}>
          <RotateCcw size={14} aria-hidden="true" />Reset view
        </Button>
      </div>
      <p className="mockup-3d-hint" aria-hidden="true">Drag to turn · Scroll to zoom</p>
    </div>
  )
}
