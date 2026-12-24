import {
  AmbientLight,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PCFShadowMap,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import type { Death } from '../app/death'
import type { ActorView, Frame, SelfView } from '../app/frame'
import type { Team } from '../core/config'
import type { GameEvent } from '../core/events'
import { eyeHeight } from '../core/movement'
import type { Vec3 } from '../core/vec'
import { clamp, lerp, lookDir } from '../core/vec'
import { leaderOf } from '../core/mode'
import type { ArenaMap } from '../core/map'
import { Crown } from './crown'
import { Effects } from './effects'
import { Jelly } from './jelly'
import { KillCam } from './killCam'
import { NameTags } from './nameTags'
import type { MapScene } from './mapScene'
import { mapScene } from './mapScene'
import { ResolutionGovernor } from './resolution'
import { ViewModel } from './viewmodel'

const BASE_FOV = 72
const SLIME_FOV = 84
const KILL_FOV = 62
const SUN = new Vector3(14, 26, 17)

interface JellyEntry {
  readonly jelly: Jelly
  readonly team: Team
}

/** Как снимать сцену: глазами игрока или облётом для меню. */
export type CameraMode = 'play' | 'orbit'

/** Весь мир на экране. Читает кадр и события, логику не трогает. */
export class GameView {
  readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(BASE_FOV, 1, 0.06, 420)
  private place: MapScene | null = null
  private readonly sun = new DirectionalLight('#ffffff', 1.45)
  private readonly hemi = new HemisphereLight('#ffffff', '#ffffff', 1.2)
  private readonly ambient = new AmbientLight('#ffffff', 0.82)
  private readonly fog = new Fog('#ffffff', 60, 170)
  private readonly crown = new Crown()
  private readonly effects = new Effects()
  private readonly gun = new ViewModel()
  private readonly tags = new NameTags()
  private readonly jellies = new Map<number, JellyEntry>()
  private readonly governor: ResolutionGovernor
  private readonly tmp = new Vector3()
  private readonly tmpQ = new Quaternion()
  private time = 0
  private eye = 1.45
  private dip = 0
  private dipVel = 0
  private shake = 0
  private deathCam = 0
  private killCam: { readonly death: Death; readonly cam: KillCam } | null = null
  /** Куда игрок смотрел перед тем, как его выбили. */
  private readonly lastLook = new Quaternion()

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.renderer.autoClear = false
    this.renderer.info.autoReset = false
    this.scene.fog = this.fog
    this.scene.add(this.effects.group, this.tags.group, this.crown.group, this.sun, this.hemi, this.ambient)
    this.setUpSun()
    this.governor = new ResolutionGovernor((ratio) => {
      this.renderer.setPixelRatio(ratio)
      this.resize()
    })
    this.resize()
    window.addEventListener('resize', this.resize)
  }

  private setUpSun(): void {
    const { sun } = this
    sun.position.copy(SUN)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 75
    sun.shadow.bias = -0.0006
    sun.shadow.normalBias = 0.035
  }

  /** Меняет арену, всё вокруг неё и свет, если матч идёт на другой карте. */
  private usePlace(map: ArenaMap): MapScene {
    if (this.place?.map === map) return this.place
    if (this.place) this.scene.remove(this.place.arena.mesh, this.place.around)
    const next = mapScene(map.id)
    this.place = next
    this.scene.add(next.arena.mesh, next.around)
    const { theme } = next
    this.scene.background = new Color(theme.skyLow)
    this.fog.color.set(theme.skyLow)
    this.sun.color.set(theme.sun)
    this.hemi.color.set(theme.hemiSky)
    this.hemi.groundColor.set(theme.hemiGround)
    this.ambient.color.set(theme.ambient)
    // Тени считаем ровно на размер арены: так они чётче.
    const cam = this.sun.shadow.camera
    cam.left = -map.halfX - 5
    cam.right = map.halfX + 5
    cam.top = map.halfZ + 9
    cam.bottom = -map.halfZ - 9
    cam.updateProjectionMatrix()
    return next
  }

  private readonly resize = (): void => {
    const w = window.innerWidth
    const h = window.innerHeight
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.gun.resize(w / h)
  }

  /** Прогоняет шейдеры заранее, чтобы первый выстрел не дёргал кадр. */
  warmUp(map: ArenaMap): void {
    this.usePlace(map)
    this.renderer.compile(this.scene, this.camera)
    this.renderer.compile(this.gun.scene, this.gun.camera)
  }

  render(frame: Frame, events: readonly GameEvent[], dt: number, mode: CameraMode, death: Death | null = null): void {
    this.time += dt
    const { arena } = this.usePlace(frame.map)
    this.syncJellies(frame, dt, mode)
    this.placeCamera(frame, dt, mode, death)
    for (const e of events) this.play(e, frame, mode)
    this.effects.update(dt, this.camera.position)
    arena.sync(frame.paint)
    const throne = frame.score.mode === 'throne' ? frame.map.throne : null
    arena.setThrone(throne, frame.score.holder)
    this.crown.update(throne, frame.score.holder, this.camera, this.time, dt)
    this.tags.update(mode === 'play' ? frame.actors : [], frame.self.team, this.camera, frame.map.solids, dt, death?.id)
    this.camera.updateMatrixWorld()
    arena.setSun(this.tmp.copy(SUN).normalize().transformDirection(this.camera.matrixWorldInverse))
    this.renderer.info.reset()
    this.renderer.clear()
    this.renderer.render(this.scene, this.camera)
    if (mode === 'play') {
      this.gun.update(frame.self, dt, this.time)
      this.renderer.clearDepth()
      this.renderer.render(this.gun.scene, this.gun.camera)
    }
    // Меню и пауза намеренно рисуются реже, по ним о видеокарте не судим.
    if (mode === 'play' && dt > 0) this.governor.tick()
  }

  private syncJellies(frame: Frame, dt: number, mode: CameraMode): void {
    const present = new Set(frame.actors.map((a) => a.id))
    const winner = frame.phase === 'ended' ? leaderOf(frame.score) : 0
    for (const [id, e] of this.jellies) {
      if (!present.has(id)) this.dropJelly(id, e)
    }
    for (const a of frame.actors) {
      const e = this.jellyFor(a)
      const hidden = !a.alive || (a.isSelf && mode === 'play')
      e.jelly.root.visible = !hidden
      if (!hidden) e.jelly.update({ ...a, ...a.pos, ally: mode === 'orbit' || a.team === frame.self.team, cheer: a.team === winner }, dt, this.time)
    }
  }

  private jellyFor(a: ActorView): JellyEntry {
    const hit = this.jellies.get(a.id)
    if (hit && hit.team === a.team) return hit
    if (hit) this.dropJelly(a.id, hit)
    const made = { jelly: new Jelly(a.team), team: a.team }
    this.jellies.set(a.id, made)
    this.scene.add(made.jelly.root)
    return made
  }

  private dropJelly(id: number, e: JellyEntry): void {
    this.scene.remove(e.jelly.root)
    e.jelly.dispose()
    this.jellies.delete(id)
  }

  private placeCamera(f: Frame, dt: number, mode: CameraMode, death: Death | null): void {
    const s = f.self
    if (mode === 'orbit') {
      const a = this.time * 0.07 + 0.6
      this.camera.position.set(Math.cos(a) * (f.map.halfX + 3), 13 + Math.sin(this.time * 0.11) * 2, Math.sin(a) * (f.map.halfZ + 4))
      this.camera.lookAt(0, 0.4, 0)
      this.setFov(52, dt)
      return
    }
    if (!s.alive && death) return this.placeKillCam(f, death, dt)
    if (!s.alive) {
      this.deathCam = Math.min(1, this.deathCam + dt * 1.6)
      const d = lookDir(s.yaw, 0)
      const k = this.deathCam
      this.camera.position.set(s.move.pos.x - d.x * 5 * k, s.move.pos.y + 1.4 + 4 * k, s.move.pos.z - d.z * 5 * k)
      this.camera.lookAt(s.move.pos.x, s.move.pos.y + 0.4, s.move.pos.z)
      return
    }
    this.deathCam = 0
    this.placeEye(s, dt)
  }

  /** Показываем того, кто выбил: сперва поворот к нему, потом полёт следом. */
  private placeKillCam(f: Frame, death: Death, dt: number): void {
    if (this.killCam?.death !== death) {
      this.killCam = { death, cam: new KillCam() }
      this.lastLook.copy(this.camera.quaternion)
    }
    const killer = f.actors.find((a) => a.id === death.id)
    const { eye, target, turn } = this.killCam.cam.update(f.map.solids, f.self.move.pos, killer, dt)
    this.camera.position.set(eye.x, eye.y, eye.z)
    this.camera.lookAt(target.x, target.y, target.z)
    if (turn < 1) this.camera.quaternion.slerpQuaternions(this.lastLook, this.tmpQ.copy(this.camera.quaternion), turn * turn * (3 - 2 * turn))
    this.setFov(KILL_FOV, dt)
  }

  private placeEye(s: SelfView, dt: number): void {
    this.eye = lerp(this.eye, eyeHeight(s.move.form), 1 - Math.exp(-dt * 20))
    this.dipVel += (-this.dip * 190 - this.dipVel * 18) * Math.min(dt, 0.033)
    this.dip = clamp(this.dip + this.dipVel * Math.min(dt, 0.033), -0.35, 0.2)
    this.shake = Math.max(0, this.shake - dt * 3.5)
    const jolt = this.shake * this.shake * 0.03
    const p = s.move.pos
    this.camera.position.set(p.x, p.y + this.eye + this.dip, p.z)
    this.camera.rotation.order = 'YXZ'
    this.camera.rotation.set(
      s.pitch + s.weapon.kickPitch + (Math.random() - 0.5) * jolt,
      s.yaw + s.weapon.kickYaw + (Math.random() - 0.5) * jolt,
      s.move.climb >= 0 ? Math.sin(this.time * 6) * 0.015 : 0,
    )
    this.setFov(s.move.form === 'slime' ? SLIME_FOV : BASE_FOV, dt)
  }

  private setFov(fov: number, dt: number): void {
    const next = lerp(this.camera.fov, fov, 1 - Math.exp(-dt * 12))
    if (Math.abs(next - this.camera.fov) < 0.01) return
    this.camera.fov = next
    this.camera.updateProjectionMatrix()
  }

  private play(e: GameEvent, frame: Frame, mode: CameraMode): void {
    if (e.k === 'shot') this.playShot(e, frame, mode)
    if (e.k === 'hit') {
      this.jellies.get(e.to)?.jelly.hurt()
      if (e.to === frame.self.id) this.shake = Math.min(1, this.shake + 0.45)
    }
    if (e.k === 'kill') this.playBurst(e, frame)
    if (e.k === 'move') this.playMove(e, frame)
  }

  private playShot(e: Extract<GameEvent, { k: 'shot' }>, frame: Frame, mode: CameraMode): void {
    const actor = frame.actors.find((a) => a.id === e.id)
    if (!actor) return
    const own = e.id === frame.self.id && mode === 'play'
    const from = own ? this.ownMuzzle(e.origin) : this.jellies.get(e.id)!.jelly.muzzle(e.weapon, this.tmp).clone()
    if (own) this.gun.shoot(e.weapon)
    else this.jellies.get(e.id)?.jelly.shoot()
    const width = e.weapon === 2 ? 0.05 : 0.028
    for (const end of e.ends) {
      const far = Math.hypot(end.point.x - from.x, end.point.y - from.y, end.point.z - from.z)
      this.effects.tracer(from, end.point, actor.team, width, clamp(far / 190, 0.05, 0.16) + (e.weapon === 2 ? 0.08 : 0))
      if (end.kind === 1) this.effects.splash(end.point, end.normal, actor.team, e.weapon === 1 ? 4 : 7, 3.4)
      if (end.kind === 2) this.effects.splash(end.point, { x: 0, y: 0.5, z: 0 }, actor.team, 9, 3.6, 0.065)
    }
    if (!own) this.effects.splash(from, { x: 0, y: 0.3, z: 0 }, actor.team, 3, 1.5, 0.04)
  }

  /** Дуло от первого лица: след начинается у оружия, а летит в прицел. */
  private ownMuzzle(origin: Vec3): Vector3 {
    this.camera.updateMatrixWorld()
    const out = new Vector3(0.17, -0.15, -0.95).applyMatrix4(this.camera.matrixWorld)
    return Number.isFinite(out.x) ? out : out.set(origin.x, origin.y, origin.z)
  }

  private playBurst(e: Extract<GameEvent, { k: 'kill' }>, frame: Frame): void {
    const victim = frame.actors.find((a) => a.id === e.to)
    const killer = frame.actors.find((a) => a.id === e.by)
    if (victim) this.effects.burst(victim.pos, killer?.team ?? victim.team, victim.team)
  }

  private playMove(e: Extract<GameEvent, { k: 'move' }>, frame: Frame): void {
    const a = frame.actors.find((x) => x.id === e.id)
    if (!a) return
    if (e.what === 'land' && a.isSelf) this.dipVel -= 2.2
    const wet = e.what === 'enter' || e.what === 'leave' || e.what === 'eject'
    if (wet && !a.isSelf) this.effects.splash(a.pos, { x: 0, y: 1, z: 0 }, a.team, e.what === 'eject' ? 16 : 7, 3.2)
  }

  get stats(): { readonly calls: number; readonly triangles: number; readonly ratio: number } {
    const i = this.renderer.info.render
    return { calls: i.calls, triangles: i.triangles, ratio: this.renderer.getPixelRatio() }
  }
}
