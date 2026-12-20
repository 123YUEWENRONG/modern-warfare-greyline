// Offline soundscape. All samples, including the delay field, are synthesized locally.
// The audio clock and random sequence are independent of the deterministic simulation.
const PCM_RATE = 24000,
  TAU = Math.PI * 2
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
function noiseSource(seed) {
  return () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 2147483648 - 1
  }
}

function kit(sound) {
  const bank = Object.create(null)
  let index = 1,
    random
  // Each instrument is a cached lazy buffer. Prepare them one by one in idle
  // frames before the first gesture without starting an AudioContext.
  function sample(key, duration, volume, make, stereo = false) {
    const seed = Math.imul(index++, 617943)
    let buf
    Object.defineProperty(bank, key, {
      enumerable: true,
      get() {
        if (!buf) {
          random = noiseSource(seed)
          buf = synth(key, duration, volume, make, stereo)
        }
        return buf
      },
    })
  }
  function synth(key, duration, volume, make, stereo) {
    const ctx = sound.ctx
    // Web Audio requires native-rate impulse responses on ConvolverNode.
    const RATE = key === 'echo' ? ctx.sampleRate : key === 'wind' || key === 'strings' ? 12000 : PCM_RATE
    const n = Math.ceil(duration * RATE)
    const channels = stereo ? 2 : 1
    const out = ctx
      ? ctx.createBuffer(channels, n, RATE)
      : new AudioBuffer({ numberOfChannels: channels, length: n, sampleRate: RATE })
    let peak = 0.000001
    for (let c = 0; c < out.numberOfChannels; ++c) {
      const a = out.getChannelData(c)
      // Damped noise in a frequency range, plus pitched components with curved decay.
      const grit = (offset, amp, decay, low, high, attack = 0.0004, hold = 0) => {
        const k1 = 1 - Math.exp((-TAU * low) / RATE)
        const k2 = 1 - Math.exp((-TAU * high) / RATE)
        let lo = 0,
          hi = 0,
          env = amp
        const damp = Math.exp(-1 / (decay * RATE))
        for (let i = Math.round(offset * RATE), j = 0; i < n && j < (hold + 9 * decay) * RATE; ++i, ++j) {
          const w = random()
          hi += k2 * (w - hi)
          lo += k1 * (hi - lo)
          a[i] += (hi - lo) * env * Math.min(1, j / (attack * RATE))
          if (j > hold * RATE) env *= damp
        }
      }
      const ring = (offset, amp, decay, hz, bend = 0, attack = 0.001, hold = 0, slide = 0.04) => {
        let phase = 0,
          env = amp
        const damp = Math.exp(-1 / (decay * RATE))
        const sweep = Math.exp(-1 / (slide * RATE))
        for (let i = Math.round(offset * RATE), j = 0; i < n && j < (hold + 9 * decay) * RATE; ++i, ++j) {
          a[i] += Math.sin(phase) * env * Math.min(1, j / (attack * RATE))
          phase += (TAU * (hz + bend)) / RATE
          bend *= sweep
          if (j > hold * RATE) env *= damp
        }
      }
      make(grit, ring, a, c, RATE)
      for (let i = 0; i < n; ++i) {
        a[i] *= Math.min(1, (n - i - 1) / 200)
        peak = Math.max(peak, Math.abs(a[i]))
      }
    }
    for (let c = 0; c < out.numberOfChannels; ++c) {
      const a = out.getChannelData(c)
      for (let i = 0; i < n; ++i) a[i] *= volume / peak
    }
    return out
  }

  // Short opposing reflections from buildings, followed by diffuse open-air decay.
  sample(
    'echo',
    0.93,
    0.8,
    (g, r, a, ch, RATE) => {
      g(0.071, 0.67, 0.149, 110, 2800, 0.027)
      g(0.17, 0.33, 0.22, 220, 900, 0.06)
      for (const [t, level] of [
        [0.044, 1],
        [0.078, 0.7],
        [0.119, 0.55],
        [0.217, 0.37],
      ])
        a[Math.floor((t + random() * 0.006 + ch * 0.003) * RATE)] += level
    },
    true,
  )
  sample(
    'wind',
    11,
    0.42,
    (g, r, a, ch, RATE) => {
      let hiss = 0,
        bass = 0,
        air = 0,
        low = 0
      for (let i = 0; i < a.length; ++i) {
        const t = i / RATE
        const w = random()
        bass += 0.069 * (w - bass)
        low += 0.028 * (bass - low)
        air += 0.37 * (w - air)
        hiss += 0.24 * (air - hiss)
        const gust = 0.5 + 0.24 * Math.sin((t * TAU) / 11 + 0.15 * ch) + 0.13 * Math.cos((t * TAU * 3) / 11)
        a[i] = ((bass - low) * 2.5 + (air - hiss) * (0.14 + gust * 0.65)) * (0.5 + 0.52 * gust)
      }
      // Overlap the end of the buffer at the beginning for a seamless loop.
      const len = RATE * 1.5
      for (let i = 0; i < len; ++i) {
        const k = i / len
        a[i] = a[i] * Math.sqrt(k) + a[a.length - len + i] * Math.sqrt(1 - k)
      }
    },
    true,
  )
  // Distinct cracks, mechanisms, pressure waves and scattered debris.
  for (let j = 0; j < 3; ++j) {
    sample('shot' + j, 0.66, 0.95, (g, r) => {
      g(0, 0.93, 0.008, 990, 9600, 0.0001)
      g(0.001, 1.9, 0.022, 350, 2250 + j * 730)
      g(0.004, 1.76, 0.054, 85, 560)
      r(0.001, 0.69, 0.024, 102 + j * 15, 195, 0.0005, 0, 0.009)
      r(0.003, 0.22, 0.035, 340 - j * 51, 510, 0.0004, 0, 0.002)
      g(0.029, 0.55, 0.065, 165, 1320, 0.016)
      g(0.07, 0.22, 0.018, 1100, 5500)
      g(0.105 + 0.02 * j, 0.23, 0.08, 92, 1190)
      g(0.216, 0.125, 0.09, 82, 630)
    })
  }
  sample('heavy', 1.14, 0.98, (g, r) => {
    g(0, 0.65, 0.023, 800, 9500, 0.00015)
    r(0.002, 0.8, 0.052, 72, 215, 0.0005, 0, 0.014)
    g(0.004, 2.8, 0.083, 102, 890)
    g(0.012, 2.7, 0.16, 45, 214, 0.012)
    g(0.065, 0.78, 0.12, 265, 1420)
    g(0.192, 0.48, 0.19, 105, 741)
  })
  sample('explosion', 2.73, 0.99, (g, r) => {
    g(0.001, 1.5, 0.027, 1360, 9400)
    g(0.003, 2.9, 0.071, 200, 1800)
    r(0.008, 1.16, 0.138, 39, 119, 0.002, 0, 0.049)
    r(0.029, 0.64, 0.24, 61, 135, 0.012)
    g(0.016, 5, 0.21, 70, 414)
    g(0.092, 4.2, 0.53, 36, 174, 0.077)
    g(0.111, 1.9, 0.23, 105, 970, 0.047)
    g(0.261, 1.2, 0.19, 40, 480, 0.015)
    for (let i = 1; i < 21; ++i) {
      const t = 0.19 + (1 + random()) * 0.54
      g(t, 0.13 / t, 0.017, 410 + random() * 265, 3200)
    }
  })
  sample('mortar', 1.27, 0.91, (g, r) => {
    g(0.001, 0.86, 0.043, 100, 2400)
    g(0.003, 1.82, 0.107, 96, 467)
    r(0.005, 0.48, 0.064, 142, 190)
    r(0.037, 0.19, 0.13, 84, 28)
    g(0.04, 0.31, 0.22, 730, 2550, 0.05)
    r(0.046, 0.036, 0.29, 302, 716, 0.066, 0, 0.29)
  })
  sample('smoke', 2.46, 0.66, (g, r) => {
    g(0, 1.35, 0.017, 300, 4800)
    r(0.005, 0.28, 0.042, 145, 257)
    g(0.04, 0.34, 0.73, 580, 4600, 0.15, 0.51)
    g(0.06, 0.76, 0.49, 250, 920, 0.13)
  })
  sample('hit', 0.35, 0.68, (g, r) => {
    g(0, 1.74, 0.009, 460, 8600, 0.0002)
    g(0.003, 2, 0.018, 134, 1036)
    r(0.011, 0.076, 0.046, 1291, 1840)
    g(0.032, 0.26, 0.027, 600, 3800)
  })
  sample('repair', 0.67, 0.47, (g, r) => {
    for (const t of [0, 0.138, 0.33]) {
      g(t, 0.35, 0.023, 1300, 7700)
      for (const f of [727, 1847, 2610, 3770]) r(t, 0.055, 0.063, f)
    }
  })
  sample('fpv', 1.63, 0.61, (g, r) => {
    for (let i = 1; i < 7; ++i) {
      for (const rotor of [1, 1.022, 0.994])
        r(0, 0.6 / (i + 0.2), 0.114, 157 * i * rotor, 105 * i, 0.63, 0.96, 1.04)
    }
    g(0.03, 1.16, 0.17, 310, 2170, 0.89, 0.98)
  })
  // Restrained, near-field equipment sounds. Each cue plays once when
  // equipment is picked up, so interrupted work never implies completion.
  sample('clip', 0.51, 0.64, (g, r) => {
    g(0.001, 0.86, 0.017, 850, 5100)
    r(0.003, 0.18, 0.026, 621, -125)
    g(0.058, 0.34, 0.063, 1230, 5850, 0.014)
    g(0.221, 1.1, 0.026, 294, 4700)
    r(0.223, 0.24, 0.042, 315, 183)
    g(0.245, 0.6, 0.006, 1950, 7300)
  })
  sample('bolt', 0.49, 0.65, (g, r) => {
    for (const t of [0.001, 0.115, 0.194]) {
      g(t, 0.82, 0.015, 920, 8150)
      g(t + 0.01, 0.6, 0.029, 370, 2670)
      r(t, 0.15, 0.018, 1540, 435)
    }
  })
  sample('canvas', 0.79, 0.58, (g, r) => {
    g(0.01, 0.42, 0.061, 460, 5950, 0.09, 0.1)
    g(0.27, 0.59, 0.096, 590, 4900, 0.082, 0.067)
    r(0.232, 0.11, 0.052, 73, 99, 0.004)
    g(0.25, 0.67, 0.059, 94, 450)
  })
  sample('boots', 0.89, 0.59, (g, r) => {
    for (const t of [0.001, 0.214, 0.397, 0.57]) {
      r(t, 0.15, 0.041, 64, 78, 0.002)
      g(t, 0.63, 0.047, 65, 823, 0.003)
      g(t + 0.021, 0.27, 0.051, 860, 4100, 0.008)
    }
  })
  sample('probe', 0.52, 0.49, (g, r) => {
    for (const t of [0.012, 0.29]) {
      g(t, 0.19, 0.017, 1400, 5200)
      r(t, 0.17, 0.014, 1330, 0, 0.002, 0.035)
      r(t, 0.025, 0.012, 2660)
    }
  })
  sample('click', 0.086, 0.54, (g, r) => {
    g(0, 0.5, 0.007, 1050, 5100, 0.0002)
    r(0, 0.3, 0.009, 413, 352, 0.0002)
  })
  sample('order', 0.39, 0.61, (g, r) => {
    g(0, 0.4, 0.033, 690, 4310, 0.001, 0.041)
    r(0.018, 0.18, 0.015, 921, 0, 0.003, 0.041)
    r(0.108, 0.16, 0.017, 1379, 0, 0.003, 0.036)
    g(0.165, 0.5, 0.025, 580, 3126)
  })
  sample('alert', 0.57, 0.54, (g, r) => {
    for (const t of [0.01, 0.195]) {
      r(t, 0.45, 0.03, 792, 0, 0.006, 0.073)
      r(t, 0.12, 0.04, 1584, 0, 0.006, 0.067)
      g(t, 0.07, 0.03, 480, 2600, 0.004, 0.06)
    }
  })
  // A muted plucked note and a bowed harmonic cluster. Playback rate changes key.
  sample('felt', 4.7, 0.67, (g, r) => {
    for (const [f, v, d] of [
      [1, 0.65, 1.35],
      [1.003, 0.43, 0.84],
      [2.005, 0.28, 0.56],
      [3.013, 0.18, 0.27],
      [5.039, 0.08, 0.18],
    ])
      r(0, v, d, 293.66 * f, 0.8 * f, 0.009)
    g(0, 0.13, 0.08, 92, 710, 0.012)
  })
  sample('strings', 8, 0.58, (g, r) => {
    for (const hz of [73.42, 73.18, 73.73, 146.74, 147.23, 220.27, 366.9, 440.73, 587.4])
      r(0, (73 / hz) ** 1.5, 1.41, hz, -0.4, 1.43 + 0.37 * random(), 3.42)
    g(0, 0.11, 1.7, 153, 722, 1.9, 3.3)
  })
  // Fabric rustle on a miss, a short wooden knock and padded thump on contact.
  sample('swing', 0.26, 0.57, (g) => {
    g(0, 0.66, 0.035, 310, 1630, 0.036, 0.048)
    g(0.016, 0.22, 0.045, 1320, 5400, 0.038)
  })
  sample('stock', 0.34, 0.78, (g, r) => {
    g(0, 0.61, 0.011, 708, 4160)
    g(0.003, 1.27, 0.044, 90, 590)
    r(0.002, 0.29, 0.026, 188, 188)
    r(0.006, 0.53, 0.039, 83, 83)
    g(0.035, 0.21, 0.053, 580, 2600, 0.015)
  })
  return bank
}

const actionClips = {
  reload: 'clip',
  switchAmmo: 'clip',
  jam: 'bolt',
  barrel: 'bolt',
  smoke: 'clip',
  repair: 'repair',
  disarm: 'probe',
  inspect: 'canvas',
  treat: 'canvas',
  setup: 'order',
  relocate: 'order',
  tow: 'repair',
  camo: 'canvas',
  stretcher: 'canvas',
  bound: 'boots',
  evade: 'boots',
}
const limits = {
  shot: 0.058,
  heavy: 0.103,
  hit: 0.085,
  explosion: 0.101,
  smoke: 0.35,
  repair: 0.55,
  mortar: 0.24,
  fpv: 0.58,
}
const levels = {
  shot: 0.48,
  heavy: 0.82,
  hit: 0.25,
  explosion: 1.24,
  smoke: 0.34,
  repair: 0.38,
  mortar: 0.69,
  fpv: 0.39,
}

export class Sound {
  constructor() {
    this.volume = 0.65
    this.mode = 'menu'
    this.rand = noiseSource(999123)
    this.last = Object.create(null)
    this.voices = new Set()
    this.bank = kit(this)
    if (globalThis.requestIdleCallback && globalThis.AudioBuffer) {
      const keys = Object.keys(this.bank).filter((k) => k !== 'echo')
      const prepare = () => {
        if (!this.bank || !keys.length || this.ctx) return
        try {
          void this.bank[keys.shift()]
        } catch {
          return
        }
        requestIdleCallback(prepare)
      }
      requestIdleCallback(prepare)
    }
  }
  unlock() {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext
    if (!Audio) return
    if (!this.ctx) {
      try {
        const a = (this.ctx = new Audio({ latencyHint: 'interactive' }))
        const master = (this.master = a.createGain())
        const limiter = a.createDynamicsCompressor()
        limiter.threshold.value = -12
        limiter.knee.value = 9
        limiter.ratio.value = 5
        limiter.attack.value = 0.003
        limiter.release.value = 0.195
        limiter.connect(master).connect(a.destination)
        master.gain.value = this.volume
        if (!this.bank) this.bank = kit(this)
        this.bus = {}
        for (const key of ['world', 'weather', 'score', 'ui']) {
          const b = (this.bus[key] = a.createGain())
          b.gain.value = key === 'ui' ? 1 : 0
          b.connect(limiter)
        }
        const echo = a.createConvolver(),
          wet = a.createGain()
        echo.buffer = this.bank.echo
        wet.gain.value = 0.34
        this.bus.world.connect(echo).connect(wet).connect(limiter)
        this.bus.score.connect(echo)
        const wind = a.createBufferSource()
        wind.buffer = this.bank.wind
        wind.loop = true
        wind.loopEnd = 9.5
        wind.connect(this.bus.weather)
        wind.start()
        this.scene(this.mode)
        this.timer = setInterval(() => this._ambient(), 340)
        this.onHide = () => {
          if (document.hidden) a.suspend().catch(() => {})
          else a.resume().catch(() => {})
        }
        document.addEventListener('visibilitychange', this.onHide)
      } catch {
        this.dispose()
        return
      }
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {})
  }
  setVolume(v) {
    this.volume = clamp(Number(v) || 0, 0, 1)
    if (this.ctx) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.022)
  }
  scene(key) {
    this.mode = key
    if (!this.ctx) return
    const t = this.ctx.currentTime
    const active = key === 'battle',
      quiet = key === 'paused'
    this.bus.world.gain.setTargetAtTime(active ? 1 : 0, t, active ? 0.08 : 0.032)
    this.bus.weather.gain.setTargetAtTime(active ? 0.29 : quiet ? 0.082 : 0.18, t, 0.25)
    this.bus.score.gain.setTargetAtTime(active || quiet ? 0 : 0.65, t, 0.38)
    this.beat = 0
    this.nextMusic = t + 0.05
    this.nextRumble = t + 2.8
  }
  _ambient() {
    if (!this.ctx || this.ctx.state !== 'running' || !this.volume) return
    const t = this.ctx.currentTime
    if (this.mode === 'battle' && t >= this.nextRumble) {
      this._play('explosion', 'world', 0.135, this.rand() * 0.86, 0.76, 0, 353)
      this.nextRumble = t + 11 + this.rand() * 5.1
    }
    if (this.mode === 'menu' || this.mode === 'report') {
      if (t + 0.39 < this.nextMusic) return
      const wait = Math.max(0, this.nextMusic - t)
      const b = this.beat++ % 16
      if (b % 4 === 0) {
        const root = [0, -4, -2, -5][b / 4]
        this._play('strings', 'score', 0.35, -0.18, 2 ** (root / 12), wait)
        this._play('strings', 'score', 0.14, 0.45, 2 ** ((root + 7) / 12), wait + 0.45)
      }
      const pitch = [7, null, 2, 3, 0, null, 7, 3, 2, null, -2, null, -5, 2, 0, null][b]
      if (pitch !== null)
        this._play(
          'felt',
          'score',
          0.15 + this.rand() * 0.04,
          this.rand() * 0.42,
          2 ** (pitch / 12),
          wait + 0.03,
        )
      this.nextMusic = t + wait + 1.46
    }
  }
  _play(key, bus, gain, pan = 0, rate = 1, delay = 0, cutoff = 18000) {
    const a = this.ctx
    if (!a || !this.volume || !this.bank[key] || (bus === 'world' && this.voices.size > 32)) return
    const src = a.createBufferSource(),
      amp = a.createGain()
    src.buffer = this.bank[key]
    src.playbackRate.value = rate
    amp.gain.value = gain
    src.connect(amp)
    let out = amp
    if (cutoff < 11000) {
      const lp = a.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = cutoff
      lp.Q.value = -0.9
      out = out.connect(lp)
    }
    if (pan && a.createStereoPanner) {
      const p = a.createStereoPanner()
      p.pan.value = clamp(pan, -1, 1)
      out = out.connect(p)
    }
    out.connect(this.bus[bus])
    this.voices.add(src)
    src.onended = () => {
      this.voices.delete(src)
      src.disconnect()
      out.disconnect()
    }
    src.start(a.currentTime + delay)
  }
  ui(key) {
    if (!this.ctx) return
    if (key === 'click' || key === 'order' || key === 'alert') {
      const t = this.ctx.currentTime
      if (t - this.last[key] < (key === 'alert' ? 0.98 : 0.041)) return
      this.last[key] = t
      this._play(key, 'ui', key === 'click' ? 0.24 : 0.23, 0, 1 + 0.026 * this.rand())
    } else if (key === 'start') {
      this._play('order', 'ui', 0.27, 0, 0.84)
      this._play('heavy', 'ui', 0.28, 0, 0.55, 0.09, 460)
    } else if (key === 'win' || key === 'lose') {
      const notes = key === 'win' ? [-5, 0, 7, 12] : [0, -2, -5, -12]
      notes.forEach((n, i) => this._play('felt', 'ui', 0.14, -0.25 + i * 0.16, 2 ** (n / 12), i * 0.28))
    }
  }
  event(fx, pan = 0, distance = 0) {
    if (!this.ctx || this.mode !== 'battle' || !this.volume) return
    const t = this.ctx.currentTime,
      k = fx.type
    if (k === 'melee') {
      if (distance >= 38 || t - this.last.melee < 0.09) return
      this.last.melee = t
      const gain = (fx.hit ? 0.5 : 0.24) * (1 - distance / 38)
      this._play(
        fx.hit ? 'stock' : 'swing',
        'world',
        gain,
        pan,
        1 + this.rand() * 0.09,
        0,
        7600 / (1 + 0.05 * distance),
      )
      return
    }
    if (k === 'act') {
      const clip = actionClips[fx.action]
      if (
        !clip ||
        fx.side !== 0 ||
        distance > 43 ||
        t - this.last['gear-' + clip] < 0.51 ||
        t - this.last.gear < 0.19
      )
        return
      this.last.gear = t
      this.last['gear-' + clip] = t
      const gain = (clip === 'boots' ? 0.17 : 0.33) * (1 - distance / 46)
      this._play(clip, 'world', gain, pan, 0.97 + 0.063 * this.rand(), 0.01, 9100 / (1 + 0.035 * distance))
      return
    }
    if (!limits[k] || t - this.last[k] < limits[k]) return
    this.last[k] = t
    const d = clamp(distance, 0, 140)
    const level = (levels[k] * (1 + 0.095 * this.rand())) / (1 + 0.025 * d)
    const cutoff = 12600 / (1 + 0.033 * d)
    const rate = 1 + this.rand() * 0.112
    const delay = d * 0.00135 + 0.009 * (1 + this.rand())
    const clip = k === 'shot' ? 'shot' + Math.floor((1 + this.rand()) * 1.5) : k
    this._play(clip, 'world', level, pan, rate, delay, cutoff)
    if (k === 'shot' || k === 'heavy') {
      const count = fx.burst === 'long' ? 5 : fx.burst === 'short' ? 3 : 1
      for (let j = 1; j < count; j++) {
        const repeat = k === 'heavy' ? 'shot1' : clip
        const amp = (k === 'heavy' ? 0.45 : 0.74) * level * (1 - 0.035 * j)
        this._play(
          repeat,
          'world',
          amp,
          pan,
          rate * (1 + 0.041 * this.rand()),
          delay + j * 0.083 + 0.005 * this.rand(),
          cutoff,
        )
      }
    }
  }
  dispose() {
    if (this.onHide) document.removeEventListener('visibilitychange', this.onHide)
    clearInterval(this.timer)
    if (this.ctx) this.ctx.close().catch(() => {})
    this.ctx = this.bank = this.bus = this.master = null
    this.voices.clear()
  }
}
