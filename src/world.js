import { renderProgram } from './forceFireArt.js'
import { halfX as edgeX, halfZ as edgeZ } from './frontier.js'
import { buildWorks } from './worksView.js'
import * as T from 'three'
import { signature, sightRange } from './field.js'
import { buildTerrain } from './terrain.js'
import { buildModels } from './models.js'
const rand = Math.random,
  V = T.Vector3,
  tau = Math.PI * 2
export const clamp = (a, b, c) => Math.min(c, Math.max(b, a)),
  dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
export const live = (u) => u.n > 0 && !u.disabled && !u.wreck
export function canvas(w, h = w) {
  const el = document.createElement('canvas')
  el.width = w
  el.height = h
  return el.getContext('2d')
}
function cloud() {
  const c = canvas(192)
  for (let i = 0; i < 240; i++) {
    const a = rand() * tau,
      r = Math.pow(rand(), 0.65) * 62,
      x = 96 + Math.cos(a) * r,
      y = 96 + Math.sin(a) * r,
      s = 7 + rand() * 27,
      g = c.createRadialGradient(x, y, 0, x, y, s)
    g.addColorStop(0, '#ffffff36')
    g.addColorStop(0.58, '#ffffff1c')
    g.addColorStop(1, '#ffffff00')
    c.fillStyle = g
    c.fillRect(x - s, y - s, s * 2, s * 2)
  }
  return new T.CanvasTexture(c.canvas)
}
// A screen-space veil projected back onto the ground. A translucent plane on
// the ground leaks roofs, tall vehicles and smoke above unexplored territory.
// This last pass is opaque outside sight and keeps its grid anchored in metres.
const maskW = 129,
  maskH = 97
function veil(mask) {
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      mask: { value: mask },
      origin: { value: new T.Vector2() },
      across: { value: new T.Vector2() },
      up: { value: new T.Vector2() },
    },
    vertexShader: `
      uniform vec2 origin, across, up;
      varying vec2 metres;
      void main() {
        metres=origin + uv.x*across + uv.y*up;
        gl_Position = vec4(position.xy,0.0,1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D mask;
      varying vec2 metres;
      float hash(vec2 p) {
        vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
        q+=dot(q,q.yzx+19.19);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
                   mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);
      }
      void main() {
        vec2 coord=vec2(.5)+metres/vec2(${2 * maskW}.0,${2 * maskH}.0);
        float light=texture2D(mask, coord).r;
        vec2 g=abs(fract(metres*.1+.5)-.5)/max(fwidth(metres*.1),vec2(.001));
        if (light>.995) discard;
        float n=.55*noise(metres*.054)+.3*noise(metres*.17)+.15*noise(metres*.49);
        float grid=1.-smoothstep(.15,.85,min(g.x,g.y));
        float cross=1.-smoothstep(.6,2.,max(g.x,g.y));
        vec3 base=mix(vec3(.061,.101,.12),vec3(.175,.24,.257),n);
        base+=vec3(.048,.069,.074)*(grid*.42+cross);
        float alpha=1.-smoothstep(.04,.99,light*(.64+n*.78));
        gl_FragColor=vec4(base,alpha);
      }
    `,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), material)
  mesh.frustumCulled = false
  mesh.renderOrder = 10000
  return mesh
}
export class World {
  constructor(el, s, sound, opt) {
    this.s = s
    this.sound = sound
    this.opt = opt
    this.quality = opt.quality
    let scene = (this.scene = new T.Scene()),
      camera = (this.camera = new T.OrthographicCamera(-40, 40, 24, -24, 1, 720))
    let renderer = (this.renderer = new T.WebGLRenderer({
      canvas: el,
      antialias: opt.quality !== 0,
      powerPreference: 'high-performance',
    }))
    renderer.shadowMap.enabled = opt.quality !== 0
    renderer.shadowMap.type = T.PCFShadowMap
    renderer.setClearColor(0x55696d)
    const weather = s.weather || { wet: s.stage === 2 ? 1 : 0, snow: 0, windX: 0, windZ: 0 }
    const snow = weather.snow > 0.45,
      rain = !snow && weather.wet > 0.4
    const sun = new T.DirectionalLight(snow ? 0xeff7ff : 0xffead0, rain ? 1.78 : snow ? 2.04 : 2.22)
    sun.position.set(-63, 97.5, -42)
    sun.castShadow = true
    sun.shadow.mapSize.setScalar(opt.quality === 2 ? 4096 : 2048)
    Object.assign(sun.shadow.camera, { left: -151, right: 151, top: 138, bottom: -138, near: 0.1, far: 341 })
    sun.shadow.bias = -0.0002
    sun.shadow.normalBias = 0.035
    sun.shadow.radius = 2
    scene.add(new T.HemisphereLight(0xdaf2ff, snow ? 0xd7e5ec : 0xaeaaa1, snow ? 2.08 : 1.57), sun)
    scene.fog = new T.Fog(0x809694, s.stage === 2 ? 300 : 310, 430)
    this.resetCamera(true)
    if (rain || snow) {
      const stride = snow ? 3 : 6
      const positions = new Float32Array(stride * [710, 1280, 1870][opt.quality])
      for (let i = 0; i < positions.length; i += stride) {
        const x = rand() * 278 - 139,
          z = rand() * 192 - 96,
          y = rand() * 14
        positions.set([x, y, z], i)
        if (rain) positions.set([x - weather.windX * 0.4, y + 0.56, z - weather.windZ * 0.4], i + 3)
      }
      const geom = new T.BufferGeometry()
      geom.setAttribute('position', new T.BufferAttribute(positions, 3).setUsage(T.DynamicDrawUsage))
      const mesh = snow
        ? new T.Points(
            geom,
            new T.PointsMaterial({
              color: 0xf4fcff,
              size: 1.75,
              sizeAttenuation: false,
              opacity: 0.64,
              transparent: true,
              depthWrite: false,
            }),
          )
        : new T.LineSegments(
            geom,
            new T.LineBasicMaterial({ color: 0xcadbe0, opacity: 0.23, transparent: true, depthWrite: false }),
          )
      scene.add(mesh)
      this.precip = { mesh, weather, stride, snow }
    }
    this.terrain = buildTerrain(scene, s.map, opt.quality)
    this.works = buildWorks(scene, opt.quality)
    this.models = buildModels(scene, opt.quality)
    this.particles = []
    this.smokeTex = cloud()
    this.flashGeo = new T.SphereGeometry(1, 8, 6)
    this.beamGeo = new T.BoxGeometry(1, 1, 1)
    this.mask = new Uint8Array(maskW * maskH)
    this.tmp = new Uint8Array(maskW * maskH)
    const tex = (this.fogTex = new T.DataTexture(this.mask, maskW, maskH, T.RedFormat))
    tex.minFilter = tex.magFilter = T.LinearFilter
    this.fogPlane = veil(tex)
    scene.add(this.fogPlane)
    this.visibility = new Set()
    this.known = []
    this.fog = true
    this.shade = true
    this.refreshFog()
    this.resize()
    this.updateCamera()
  }
  // Only current, confirmed contacts can produce models, hit targets or
  // billboards. Last-known positions and aerial estimates remain AI input.
  refreshContacts() {
    const s = this.s
    this.lastVis = s.tick
    this.near = s.units.filter((u) => u.side === 0 && live(u))
    this.eyes = this.near
      .filter((u) => !u.transit)
      .map((u) => ({
        u,
        range: sightRange(s, u),
      }))
    const confirmed = s.intel[0].filter((i) => s.t - i.time <= 0.51 && i.confidence > 0.06)
    this.visibility.clear()
    for (const u of [...s.units, ...s.casualties]) {
      if (u.evacuated || (u.side === 0 && u.towedBy == null && u.carrierId == null)) continue
      const current = live(u) && !u.disabled
      if (current && !confirmed.some((i) => i.id === u.id)) continue
      const factor = signature(u)
      if (this.inSight(u, factor, current ? u.id : null)) this.visibility.add(u.id)
    }
    this.known = confirmed.filter((i) => this.visibility.has(i.id))
  }
  clearRay(u, p, ignoreSmoke = false) {
    const nav = this.s.nav
    return nav.los(u, p, ignoreSmoke) || (u.peeking && u.peekOrigin && nav.los(u.peekOrigin, p, ignoreSmoke))
  }
  inSight(p, factor = 1, seenId = null, ignoreSmoke = false) {
    for (const { u, range } of this.eyes) {
      if (seenId != null && !u.seen.includes(seenId)) continue
      if (
        seenId != null &&
        u.members?.some(
          (m) =>
            m.hp > 0 &&
            (p.x - m.x) ** 2 + (p.z - m.z) ** 2 <= (range * factor) ** 2 &&
            this.s.nav.los(m, p, ignoreSmoke),
        )
      )
        return true
      if ((p.x - u.x) ** 2 + (p.z - u.z) ** 2 <= (range * factor) ** 2 && this.clearRay(u, p, ignoreSmoke))
        return true
    }
    return false
  }
  visible = (u) =>
    !!u &&
    !u.staging &&
    (!this.fog ||
      (u.side === 0 &&
        (u.towedBy == null || this.near.some((a) => a.id === u.towedBy)) &&
        (u.carrierId == null || this.near.some((a) => a.id === u.carrierId))) ||
      this.visibility.has(u.id))
  refreshFog() {
    this.refreshContacts()
    this.frameId = null
    this.refreshMask()
  }
  refreshMask() {
    this.lastMask = this.s.t
    this.fogPlane.visible = this.fog && this.shade
    if (!this.fogPlane.visible) return
    const field = this.mask,
      tmp = this.tmp,
      X = maskW >> 1,
      Z = maskH >> 1
    field.fill(0)
    // Paint the visual veil on a two-metre grid. Contact checks above
    // use continuous coordinates. Fade the last few metres of each line of
    // sight and feather the boundary where a building cuts across it.
    const pos = { x: 0, z: 0 }
    for (const { u, range: r } of this.eyes) {
      const r2 = r * r,
        lo = Math.max(1 - X, Math.ceil((u.x - r) / 2)),
        hi = Math.min(X - 1, Math.floor((u.x + r) / 2))
      for (
        let z = Math.max(1 - Z, Math.ceil((u.z - r) / 2));
        z <= Math.min(Z - 1, Math.floor((u.z + r) / 2));
        z++
      ) {
        const dz = (2 * z - u.z) ** 2,
          offset = (Z + z) * maskW + X
        pos.z = 2 * z
        for (let x = lo; x <= hi; x++) {
          const i = offset + x,
            q = (2 * x - u.x) ** 2 + dz
          if (field[i] === 255 || q > r2) continue
          const a = Math.min(255, Math.ceil((1 - q / r2) * 695))
          if (field[i] >= a) continue
          pos.x = 2 * x
          if (q < 64 || this.clearRay(u, pos)) field[i] = a
        }
      }
    }
    // Keep the footprint of a confirmed contact clear as well, e.g. a
    // large vehicle seen at a greater range than a prone rifleman.
    for (const u of this.s.units) {
      if (!this.visibility.has(u.id)) continue
      const cx = X + Math.round(u.x / 2),
        cz = Z + Math.round(u.z / 2)
      for (let j = -3; j <= 3; j++)
        for (let i = -3; i <= 3; i++) {
          const k = (cz + j) * maskW + cx + i
          field[k] = Math.max(field[k], Math.min(255, 410 - 48 * (i * i + j * j)))
        }
    }
    // Two separable 3-tap filters keep GPU sampling to one texture
    // lookup. Zero borders are deliberately left untouched.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 2; i < field.length - 2; i++)
        tmp[i] = (field[i - 1] + 2 * field[i] + field[i + 1] + 2) >> 2
      for (let i = 2 * maskW; i < field.length - 2 * maskW; i++)
        field[i] = (tmp[i - maskW] + 2 * tmp[i] + tmp[i + maskW] + 2) >> 2
    }
    this.fogTex.needsUpdate = true
  }
  resetCamera(opening = false) {
    const base = this.s.bases[0]
    this.angle = 0.435
    this.pitch = 0.703
    this.moveTo = null
    this.opening = opening
    this.focus = { x: base.x + (innerWidth < innerHeight ? 7 : 16), z: base.z }
    this.zoom = 88
  }
  resize() {
    this.frameId = null
    let w = (this.w = innerWidth),
      h = (this.h = innerHeight)
    this.renderer.setPixelRatio(
      Math.min([Math.min(w, h) < 520 ? 1.1 : 0.8, 1.2, 1.75][this.opt.quality], devicePixelRatio),
    )
    this.renderer.setSize(w, h, false)
  }
  updateCamera() {
    let c = this.camera,
      a = this.angle,
      p = this.pitch,
      f = this.focus
    f.x = clamp(f.x, -edgeX, edgeX)
    f.z = clamp(f.z, -edgeZ, edgeZ)
    c.position.set(
      f.x + Math.sin(a) * Math.cos(p) * 330,
      Math.sin(p) * 330,
      f.z + Math.cos(a) * Math.cos(p) * 330,
    )
    c.lookAt(f.x, 0, f.z)
    const ratio = this.w / this.h,
      width = this.zoom * clamp(ratio / 1.35, 0.47, 1) * Math.max(1, ratio / 2)
    Object.assign(c, {
      left: -width / 2,
      right: width / 2,
      top: (width * this.h) / this.w / 2,
      bottom: (-width * this.h) / this.w / 2,
    })
    this.ppm = this.w / width
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
    const a0 = this.point(0, this.h),
      a1 = this.point(this.w, this.h),
      a2 = this.point(0, 0)
    const uniforms = this.fogPlane.material.uniforms
    uniforms.origin.value.set(a0.x, a0.z)
    uniforms.across.value.set(a1.x - a0.x, a1.z - a0.z)
    uniforms.up.value.set(a2.x - a0.x, a2.z - a0.z)
  }
  project(u, y = 0) {
    let v = new V(u.x, y, u.z).project(this.camera)
    return { x: ((v.x + 1) * this.w) / 2, y: ((1 - v.y) * this.h) / 2 }
  }
  point(x, y) {
    let v = new V((2 * x) / this.w - 1, 1 - (2 * y) / this.h, 0).unproject(this.camera),
      d = this.camera.getWorldDirection(new V())
    v.addScaledVector(d, -v.y / d.y)
    return { x: v.x, z: v.z }
  }
  pan(dx, dy) {
    this.opening = false
    let a = this.point(0, 0),
      b = this.point(dx, dy)
    this.focus.x += b.x - a.x
    this.focus.z += b.z - a.z
    this.moveTo = null
  }
  wheel(d, x, y) {
    this.opening = false
    this.moveTo = null
    let before = this.point(x, y)
    this.zoom = clamp(this.zoom * d, 10, this.w < this.h ? 520 : 340)
    this.updateCamera()
    let after = this.point(x, y)
    this.focus.x += before.x - after.x
    this.focus.z += before.z - after.z
  }
  puff(x, y, z, size, color, opacity, life, rise = 1, drift = 0.65) {
    const m = new T.SpriteMaterial({
      map: this.smokeTex,
      color,
      rotation: rand() * tau,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
    let obj = new T.Sprite(m)
    obj.position.set(x, y, z)
    obj.scale.setScalar(size)
    this.spawn(obj, life, (o, t, dt) => {
      o.material.opacity = opacity * Math.min(1, t * 9) * (1 - t * t)
      o.material.rotation += 0.13 * dt
      o.scale.setScalar(size * (0.55 + t * 0.95))
      o.position.x += (drift * 0.45 + (this.s.weather?.windX || 0)) * dt
      o.position.z += (this.s.weather?.windZ || 0) * dt
      o.position.y += rise * dt
    })
  }
  spawn(obj, life, update) {
    this.scene.add(obj)
    this.particles.push({ obj, life, update, age: 0, cue: this.cue })
  }
  flash(x, y, z, r, life, col = 0xffb657) {
    let o = new T.Mesh(
      this.flashGeo,
      new T.MeshBasicMaterial({
        color: col,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    o.position.set(x, y, z)
    this.spawn(o, life, (o, t) => {
      o.scale.setScalar(Math.max(0.001, r * (1 - t)))
      o.material.opacity = 1 - t
    })
  }
  fx(e) {
    let { x, z, tx, tz, side, type: k } = e,
      v = this.project(e)
    const shooter =
      side === 1 &&
      (e.fromId != null
        ? this.s.units.find((u) => u.id === e.fromId)
        : ['shot', 'heavy', 'mortar', 'fpv', 'hit'].includes(k)
          ? this.s.units
              .filter((u) => u.side === 1 && dist(u, e) < 1.6)
              .sort((a, b) => dist(a, e) - dist(b, e))[0]
          : null)
    this.cue = shooter || (side === 1 || k === 'explosion' ? e : null)
    if (e.program && e.flight) {
      if (!this.fog || !this.cue || this.visibleCue(this.cue))
        this.sound.event(e, clamp((v.x / this.w) * 2 - 1, -1, 1), dist(this.focus, e))
      renderProgram(this, e)
      return
    }
    if (this.fog && this.cue && !this.visibleCue(this.cue)) return
    if (k === 'act') {
      // The action cue belongs to friendly equipment. Enemy action noises
      // are represented by fallible clues, never a true-position audio ping.
      if (!side) this.sound.event(e, clamp((v.x / this.w) * 2 - 1, -1, 1), dist(this.focus, e))
      return
    }
    this.sound.event(e, clamp((v.x / this.w) * 2 - 1, -1, 1), dist(this.focus, e))
    if (k === 'melee') {
      if (!e.hit) return
      const p = { x: x + (tx - x) * 0.7, z: z + (tz - z) * 0.7 }
      if (!this.fog || this.inSight(p)) this.puff(p.x, 1.19, p.z, 0.48, 0xbdac91, 0.62, 0.28, 0.1)
    } else if (k === 'explosion' || k === 'hit' || k === 'repair') {
      let big = k === 'explosion',
        r = big ? 2.2 : 0.3
      this.flash(x, 0.45, z, r, 0.26, k === 'repair' ? 0x76c9fb : 0xff9632)
      if (big) this.flash(x, 1.1, z, 1.2, 0.14, 0xfff0b9)
      for (let i = big ? 15 : 2; i--; ) {
        let vx = (rand() - 0.5) * r * 7,
          vz = (rand() - 0.5) * r * 7,
          vy = (1 + rand() * 6) * Math.sqrt(r)
        let o = new T.Mesh(this.beamGeo, new T.MeshBasicMaterial({ color: i % 2 ? 0xffba47 : 0x332d28 }))
        o.position.set(x, 0.47, z)
        o.scale.set(0.05, 0.1, 0.05)
        this.spawn(o, big ? 1 : 0.32, (o, t, dt) => {
          o.position.x += vx * dt
          o.position.z += vz * dt
          o.position.y += vy * dt
          vy -= 17 * dt
          o.rotation.x += dt * 8
        })
      }
      if (k !== 'repair')
        for (let i = big ? 8 : 1; i--; )
          this.puff(
            x + (rand() - 0.5) * r,
            0.4,
            z + (rand() - 0.5) * r,
            r * (2 + rand() * 1.6),
            i % 2 ? 0x393432 : 0x9e9282,
            0.86,
            big ? 3 + rand() * 2 : 0.7,
            rand() * 1.4,
          )
    } else if (['shot', 'heavy', 'fpv', 'mortar'].includes(k)) {
      let heavy = k === 'heavy',
        sky = k === 'fpv' || k === 'mortar'
      const a = new V(x, heavy ? 2 : 1.24, z),
        b = new V(tx, 0.92, tz)
      if (!sky) {
        this.flash(x, a.y, z, heavy ? 0.68 : 0.27, 0.13)
        this.puff(x, a.y, z, heavy ? 1.9 : 0.85, 0xbbb9ac, 0.62, 0.6, 0.42)
      }
      const o = new T.Mesh(
        this.beamGeo,
        new T.MeshBasicMaterial({ color: k === 'fpv' ? 0x131615 : side === 0 ? 0xff8176 : 0x87ccff }),
      )
      o.position.copy(a)
      o.lookAt(b)
      o.scale.setScalar(k === 'fpv' ? 0.43 : heavy ? 0.09 : 0.046)
      o.scale.z = sky ? 0.42 : heavy ? 2.4 : 1.35
      if (k === 'fpv') {
        o.scale.set(0.7, 0.14, 0.5)
        for (let n of [-1, 1]) {
          let blade = new T.Mesh(this.beamGeo, o.material)
          blade.scale.set(0.36, 0.15, 2)
          blade.position.set(n * 0.48, 0.4, 0)
          o.add(blade)
        }
      }
      this.spawn(o, sky ? (k === 'fpv' ? 2.9 : 3.7) : 0.16, (o, t) => {
        o.position.lerpVectors(a, b, t)
        if (sky) o.position.y += Math.sin(Math.PI * t) * (k === 'fpv' ? 5 : 20)
      })
      this.particles.at(-1).flight = true
    }
  }
  visibleCue(cue) {
    if (cue.id != null) return this.visible(cue)
    if (cue.r || cue.type === 'smoke') return this.inSight(cue, 1, null, true)
    if (['shot', 'heavy', 'mortar', 'fpv'].includes(cue.type)) return false
    return this.inSight(cue)
  }
  draw(dt, wall, keys, anim = dt) {
    let s = this.s
    if (keys) {
      if (keys.KeyA || keys.KeyS || keys.KeyD || keys.KeyW)
        this.pan((+!!keys.KeyD - !!keys.KeyA) * wall * 550, (+!!keys.KeyS - !!keys.KeyW) * wall * 550)
      this.angle += wall * (+!!keys.KeyE - !!keys.KeyQ) * 1.35
    }
    if (this.moveTo || keys?.KeyE || keys?.KeyQ) this.opening = false
    if (this.opening) {
      // Follow the leading formation, regardless of which objective the
      // player chose. Any camera input hands control back immediately.
      const line = s.units.filter(
        (u) => !u.side && live(u) && ['rifle', 'apc', 'scout', 'reserve'].includes(u.role),
      )
      const front = Math.max(...line.map((u) => u.x)),
        tip = line.filter((u) => u.x > front - 18)
      if (tip.length) {
        const k = this.frameId == null ? 1 : 1 - Math.exp(-wall * 1.75)
        const toward = (axis) => tip.reduce((sum, u) => sum + u[axis], 0) / tip.length
        this.focus.x += k * (toward('x') + (this.w < this.h ? 2 : 6) - this.focus.x)
        this.focus.z += k * (toward('z') - this.focus.z)
      }
      this.zoom = 88 - 16 * clamp((s.t - 2) / 20, 0, 1)
    }
    if (this.moveTo)
      for (const k of ['x', 'z']) this.focus[k] += (this.moveTo[k] - this.focus[k]) * Math.min(1, wall * 7)
    let frameId = [
      s.tick,
      this.fog,
      this.shade,
      this.pitch,
      this.focus.x.toFixed(3),
      this.focus.z.toFixed(3),
      this.zoom,
      this.angle,
    ].join('|')
    if (!anim && this.frameId === frameId) return
    this.frameId = frameId
    this.updateCamera()
    if (this.precip && anim) {
      const { mesh, weather, stride, snow } = this.precip
      const attr = mesh.geometry.attributes.position,
        a = attr.array
      for (let i = 0; i < a.length; i += stride) {
        const gust = snow ? Math.sin(i * 0.735 + s.t * 1.5) * 0.34 : 0
        const x = a[i] + anim * (weather.windX * (snow ? 2 : 7) + gust)
        const z = a[i + 2] + anim * (weather.windZ * (snow ? 2 : 7) + gust * 0.42)
        a[i] = ((x + 417) % 278) - 139
        a[i + 1] = (a[i + 1] + 56 - anim * (snow ? 1.42 + 0.05 * (i % 13) : 11)) % 14
        a[i + 2] = ((z + 288) % 192) - 96
        if (!snow) {
          a[i + 3] = a[i] - weather.windX * 0.4
          a[i + 4] = a[i + 1] + 0.56
          a[i + 5] = a[i + 2] - weather.windZ * 0.4
        }
      }
      attr.needsUpdate = true
    }
    if (this.lastVis !== s.tick) this.refreshContacts()
    if (this.fogPlane.visible !== (this.fog && this.shade) || s.t - this.lastMask >= 0.39) this.refreshMask()
    const focusSpot = this.terrain.lens.value
    if (this.followPerson) {
      const p = this.followPerson
      focusSpot.set(p.x, 0.88, p.z).applyMatrix4(this.camera.matrixWorldInverse).negate()
    } else focusSpot.z = -1
    this.terrain.sync(s.craters, s.t)
    this.models.sync(
      s,
      anim,
      (u) => {
        if (u.transit || !this.visible(u)) return false
        const p = this.project(u, 1)
        const margin = 6 * this.ppm
        return p.x >= -margin && p.y >= -margin && p.x <= this.w + margin && p.y <= this.h + margin
      },
      (u, p) => !this.fog || this.inSight(p, 1, u.id),
    )
    this.works.sync(s, (p) => !this.fog || this.inSight(p))
    for (const e of s.effects.splice(0)) if (this.particles.length < 440) this.fx(e)
    if (this.lastSmoke === undefined || s.t - this.lastSmoke > 0.23) {
      let start = this.lastSmoke === undefined
      this.lastSmoke = s.t
      for (const u of s.units)
        if ((u.wreck || u.disabled) && this.visible(u))
          for (let n = start ? 9 : 1; n--; ) {
            this.cue = u
            let h = n * 0.48
            this.puff(
              u.x + (rand() - 0.5) + h * 0.57,
              0.93 + h,
              u.z + rand() - 0.5,
              (u.wreck ? 3.1 : 1.65) + h * 0.35,
              u.wreck ? 0x292b29 : 0x8b908e,
              u.wreck ? 0.86 : 0.67,
              4.7,
              1.37,
              0.75,
            )
            if (start) this.particles.at(-1).age = h * 0.65
            if (u.wreck)
              this.flash(u.x + rand() - 0.5, 0.93 + rand() * 0.65, u.z + rand() - 0.5, 0.6, 0.52, 0xff7517)
          }
      for (const u of s.smokes) {
        this.cue = u
        if (this.fog && !this.visibleCue(u)) continue
        for (let i = 3; i--; )
          this.puff(
            u.x + (rand() - 0.5) * u.r,
            1 + rand(),
            u.z + (rand() - 0.5) * u.r,
            u.r * 1.65,
            0xbfcbc6,
            0.89,
            3.4,
            0.7,
            0.5,
          )
      }
    }
    this.cue = null
    for (let i = this.particles.length - 1; i >= 0; i--) {
      let p = this.particles[i]
      p.age += dt
      if (p.strike?.failed || p.age > p.life || (this.fog && p.cue && !this.visibleCue(p.cue))) {
        this.scene.remove(p.obj)
        if (p.strike) p.obj.userData.release()
        else p.obj.material.dispose()
        this.particles.splice(i, 1)
      } else {
        p.update(p.obj, p.age / p.life, dt)
        if (p.flight) p.obj.visible = p.age >= 0 && (!this.fog || this.inSight(p.obj.position, 1.2))
      }
    }
    // final pass
    this.renderer.render(this.scene, this.camera)
  }
  dispose() {
    this.terrain.dispose()
    this.works.dispose()
    this.models.dispose()
    this.scene.traverse((o) => {
      o.geometry?.dispose()
      if (o.material?.dispose) o.material.dispose()
      o.shadow?.dispose()
    })
    this.fogTex.dispose()
    this.smokeTex.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
