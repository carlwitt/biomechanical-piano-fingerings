import type { MainModule, MjData } from '@mujoco/mujoco'
import { DOF } from './hand.ts'
import { anatomy } from './myohand.ts'
import { HZ, RATE, type HandMotion } from './motion.ts'

// Batch solves release the model immediately. Interactive workers own it until termination.
export function withMuscles<T>(mj: MainModule, xml: string, solve: (score: MuscleScorer) => T): T {
  const session = createMuscles(mj, xml)
  try {
    return solve(session.score)
  } finally {
    session.dispose()
  }
}

export function createMuscles(mj: MainModule, xml: string) {
  const model = mj.MjModel.from_xml_string(xml)
  let state: MjData | undefined
  try {
    if (model.nq !== anatomy.names.length || model.nu !== 39 ||
        anatomy.names.some((name, i) => mj.mj_id2name(model, mj.mjtObj.mjOBJ_JOINT.value, i) !== name))
      throw Error('MuJoCo hand coordinates do not match the motion model.')
    const data = state = new mj.MjData(model)
    const q: Float64Array = data.qpos, forces: Float64Array = data.actuator_force
    const maxForce = Float64Array.from(forces, (_, i) => model.actuator_gainprm[i * 10 + 2])
    const names = Array.from(forces, (_, i) =>
      mj.mj_id2name(model, mj.mjtObj.mjOBJ_ACTUATOR.value, i).replace(/_r$/, ''))

    const score: MuscleScorer = (motions, frames) => {
      let samples = 0, sum = 0
      let peak = { side: motions[0].side, muscle: names[0], frame: 0, forceN: 0 }
      for (const motion of motions) {
        const path = motion.frames!
        for (let frame = 0; frame < frames; frame += HZ / RATE) {
          // Both hands use the same local angles. Wrist translation, external
          // heading and mirroring do not change muscle lengths. Activation
          // and velocity stay at zero for every prescribed pose.
          const offset = (frame - motion.firstFrame!) * DOF + 3
          q.set(path.subarray(offset, offset + model.nq))
          mj.mj_fwdPosition(model, data)
          mj.mj_fwdActuation(model, data)
          for (let j = 0; j < forces.length; j++) {
            const forceN = -forces[j]
            if (forceN > peak.forceN) peak = { side: motion.side, muscle: names[j], frame, forceN }
            sum += (forceN / maxForce[j]) ** 2
          }
          samples++
        }
      }
      // Bound the weight of an experimental posture cost. Use each muscle's
      // own reference force so that the large forearm muscles don't dominate.
      const rms = Math.sqrt(sum / samples)
      if (!Number.isFinite(rms)) throw Error('Invalid MuJoCo passive muscle force.')
      return { version: mj.mj_versionString(), count: model.nu, rate: RATE, samples, peak, rms,
        penalty: 3 * rms / (.1 + rms) }
    }
    return { score, dispose() { data.delete(); model.delete() } }
  } catch (error) {
    state?.delete()
    model.delete()
    throw error
  }
}

export type MuscleScorer = (motions: HandMotion[], frames: number) => {
  version: string
  count: number
  rate: number
  samples: number
  peak: { side: HandMotion['side']; muscle: string; frame: number; forceN: number }
  rms: number
  penalty: number
}
