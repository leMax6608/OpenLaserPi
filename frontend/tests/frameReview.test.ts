import { describe, it, expect } from 'vitest'
import type { Run } from '../src/api/types'
import { traceFrame, type Checked } from '../src/features/preparation'
import { frameStep } from '../src/features/useFrameReview'

const trace = { instance: 'server', reference: 'frame', epoch: 7, hash: 'program', recheck: true }
const machine = {
  state: 'idle',
  epoch: 9,
  completedFrame: 'frame',
  job: null,
  connected: true,
  fault: null,
}
const context = {
  instance: 'server',
  online: true,
  ready: true,
  machine,
  job: { state: 'queued' as const, hash: 'program' },
}
const running = { frameRef: 'frame', kind: 'frame' } as Run

describe('Single-use outline follow-up', () => {
  it('passes only the non-authorizing reference to the next view', () => {
    const checked = {
      instance: 'server',
      epoch: 7,
      frameRef: 'frame',
      canRecheck: true,
      approval: 'private',
    } as Checked
    expect(traceFrame(checked, 'program')).toEqual(trace)
    expect(traceFrame({ ...checked, frameRef: undefined }, 'program')).toBeUndefined()
    expect(traceFrame({ ...checked, canRecheck: undefined }, 'program')?.recheck).toBe(false)
  })
  it('waits for the correct job and a verified idle receipt, including frames faster than live updates', () => {
    expect(frameStep(trace, { ...context, job: undefined })).toBe('waiting')
    expect(frameStep(trace, { ...context, machine: { ...machine, epoch: 7 } })).toBe('waiting')
    expect(
      frameStep(trace, {
        ...context,
        ready: false,
        machine: { ...machine, job: running, state: 'running' },
      }),
    ).toBe('running')
    expect(frameStep(trace, context)).toBe('inspect')
    expect(frameStep({ ...trace, recheck: false }, context)).toBe('manual')
  })
  it('drops attempts after a new boot, another file, lost session, disconnect or other action', () => {
    for (const override of [
      { instance: 'new' },
      { online: false },
      { ready: false },
      { job: { ...context.job, hash: 'other' } },
    ]) {
      expect(frameStep(trace, { ...context, ...override })).toBe('discard')
    }
    for (const change of [
      { completedFrame: null },
      { completedFrame: 'different' },
      { connected: false },
      { fault: 'alarm' },
      { state: 'unknown' },
      { state: 'aborting' },
      { job: { ...running, kind: 'job' } },
      { job: { ...running, frameRef: 'other' } },
    ]) {
      expect(frameStep(trace, { ...context, machine: { ...machine, ...change } })).toBe('discard')
    }
  })
})
