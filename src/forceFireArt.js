// The renderer consumes readonly flight records. Models share the world's
// unit box and own only their palette. The physics clock never reads this file.
import * as T from 'three'
import { travelPoint } from './forceFire.js'

const mix = (a, b, t) => a + (b - a) * t
const clamp = (t) => Math.max(0, Math.min(1, t))
const amber = 0xffd588
const charcoal = 0x222c2d
const olive = 0x64714d

function parts(world) {
  const root = new T.Group(),
    materials = new Map()
  root.userData.release = () => materials.forEach((m) => m.dispose())
  function box(parent, color, x, y, z, w, h, d) {
    if (!materials.has(color))
      materials.set(
        color,
        [amber, 0xf8f7eb].includes(color)
          ? new T.MeshBasicMaterial({ color })
          : new T.MeshLambertMaterial({ color }),
      )
    const m = new T.Mesh(world.beamGeo, materials.get(color))
    m.scale.set(w, h, d)
    m.position.set(x, y, z)
    parent.add(m)
    return m
  }
  return { root, box }
}

function airframe(group, color) {
  const { root, box } = group
  const glass = 0x284150
  box(root, olive, 0, 0, 0, 1.54, 1.28, 3.7)
  box(root, glass, 0, 0.11, 1.66, 1.26, 1.03, 1.25).rotation.x = -0.32
  box(root, olive, 0, -0.37, 1.94, 1.05, 0.46, 1.18)
  box(root, charcoal, 0, -0.63, 2.35, 0.45, 0.39, 0.43)
  box(root, olive, 0, 0.25, -3.12, 0.4, 0.45, 3.52).rotation.x = 0.16
  box(root, olive, 0, 1.07, -4.56, 0.18, 1.46, 0.49).rotation.x = -0.33
  box(root, olive, 0, 0.63, -4.24, 2, 0.12, 0.43)
  const tail = box(root, charcoal, 0.21, 1.2, -4.54, 0.09, 0.11, 1.44)
  for (const n of [-1, 1]) {
    box(root, olive, n * 0.72, 0.57, -0.53, 0.49, 0.49, 1.65)
    box(root, charcoal, n * 0.72, 0.57, -1.41, 0.4, 0.38, 0.22)
    box(root, olive, n * 1.42, -0.26, 0.13, 1.65, 0.12, 0.69).rotation.z = n * -0.09
    box(root, charcoal, n * 1.94, -0.46, 0.24, 0.37, 0.34, 1.43)
    box(root, color, n * 0.79, 0, 0.15, 0.08, 0.42, 0.73)
    box(root, charcoal, n * 0.83, -0.96, -0.02, 0.13, 0.11, 3.62)
    for (const z of [0.72, -0.8])
      box(root, charcoal, n * 0.68, -0.75, z, 0.12, 0.57, 0.13).rotation.z = n * 0.46
  }
  box(root, charcoal, 0, 0.89, 0, 0.23, 0.86, 0.23)
  const blades = new T.Group()
  blades.position.y = 1.28
  root.add(blades)
  for (let i = 0; i < 4; i++) {
    const blade = new T.Group()
    blade.rotation.y = (i * Math.PI) / 2
    blades.add(blade)
    box(blade, charcoal, 0, 0, 2.01, 0.21, 0.065, 4.26)
    box(blade, 0xf8f7eb, 0, 0, 4.08, 0.22, 0.08, 0.15)
  }
  return (t) => {
    blades.rotation.y = t * 29
    tail.rotation.x = t * 42
  }
}
function crawler({ root, box }, color) {
  box(root, olive, 0, 0, 0, 0.92, 0.36, 1.16)
  for (const n of [-1, 1]) {
    box(root, charcoal, n * 0.5, -0.02, 0, 0.22, 0.4, 1.33)
    for (let i = -2; i <= 2; i++) box(root, 0x6b6b5f, n * 0.62, -0.03, i * 0.24, 0.025, 0.17, 0.18)
  }
  box(root, color, 0, 0.23, 0, 0.64, 0.14, 0.84)
  box(root, charcoal, 0.2, 0.46, -0.4, 0.045, 0.74, 0.045)
  box(root, amber, 0, 0.2, 0.55, 0.28, 0.14, 0.11)
}
function projectile({ root, box }, color) {
  box(root, charcoal, 0, 0, 0, 0.16, 0.16, 0.95)
  box(root, color, 0, 0, 0.29, 0.175, 0.175, 0.2)
  box(root, amber, 0, 0, -0.74, 0.13, 0.13, 0.66)
  box(root, 0xf8f7eb, 0, 0, -1.85, 0.04, 0.04, 1.66)
}
function attach(world, flight, delay, duration, paint, tick) {
  const group = parts(world),
    animate = paint(group)
  // Visibility is checked at the moving object's position, never obtained
  // from the unseen launcher. A cancellation also removes the pending round.
  world.cue = null
  world.spawn(group.root, duration, (o, t) => {
    if (flight.failed || t < 0) return
    tick(o, t)
    animate?.(t * duration)
  })
  const particle = world.particles.at(-1)
  particle.age = -delay
  particle.flight = true
  particle.strike = flight
}
export function renderProgram(world, e) {
  const { flight: f, program } = e
  const delay = f.start - e.t,
    color = e.side ? 0x64adfa : 0xec5643
  const angle = Math.atan2(e.tx - e.x, e.tz - e.z)
  if (program === 'rover') {
    attach(
      world,
      f,
      delay,
      f.duration,
      (g) => crawler(g, color),
      (o, t) => {
        const pos = travelPoint(f.path, t),
          next = travelPoint(f.path, t + 0.012)
        o.position.set(pos.x, 0.27 + 0.018 * Math.sin(53 * t), pos.z)
        o.rotation.y = Math.atan2(next.x - pos.x, next.z - pos.z)
      },
    )
    return
  }
  const helicopter = program === 'rotor'
  const turn = helicopter ? 0.81 : 0
  const x = mix(e.x, e.tx, turn),
    z = mix(e.z, e.tz, turn)
  const departure = helicopter ? f.duration * 0.68 : 0
  if (helicopter) {
    const duration = f.duration + 2.2
    attach(
      world,
      f,
      delay,
      duration,
      (g) => airframe(g, color),
      (o, t) => {
        const elapsed = t * duration
        const inbound = clamp(elapsed / departure),
          away = clamp((elapsed - f.duration) / 2.2)
        const turn = Math.PI * clamp((elapsed - departure) / (f.duration - departure))
        const side = Math.sin(turn) * 2.3
        o.position.set(
          mix(e.x, x, inbound - away) + side * Math.cos(angle),
          6 + Math.sin((inbound * Math.PI) / 2) * 2.5 + 0.21 * Math.sin(elapsed * 3),
          mix(e.z, z, inbound - away) - side * Math.sin(angle),
        )
        o.rotation.set(0.12 * (1 - away), angle + turn, -0.27 * Math.sin(turn), 'YXZ')
      },
    )
  }
  const arc = helicopter ? 0.2 : program === 'longGun' ? 22 : 12,
    h = helicopter ? 8.5 : 1.3
  const distance = Math.hypot(e.tx - x, e.tz - z)
  attach(
    world,
    f,
    delay + departure,
    f.duration - departure,
    (g) => projectile(g, color),
    (o, t) => {
      o.position.set(mix(x, e.tx, t), mix(h, 0.35, t) + 4 * t * (1 - t) * arc, mix(z, e.tz, t))
      o.rotation.set(-Math.atan2(0.35 - h + 4 * arc * (1 - 2 * t), distance), angle, 0, 'YXZ')
    },
  )
}
