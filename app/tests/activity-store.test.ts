import { beforeEach, describe, expect, it } from 'bun:test'
import {
  ACTIVITY_TTL_MS,
  MAX_STEPS_PER_TURN,
  MAX_TURNS_PER_SESSION,
  clearAllActivityForTests,
  listActivity,
  recordActivity,
  sanitizeActivityStep,
} from '../src/lib/activity-store'

beforeEach(() => {
  clearAllActivityForTests()
})

describe('sanitizeActivityStep', () => {
  it('keeps only approved fields and drops extra data', () => {
    const clean = sanitizeActivityStep({
      kind: 'edit',
      label: 'Checkout',
      board: 'Checkout',
      durationMs: 4230.4,
      added: 14,
      removed: 3,
      at: '2026-01-01T10:00:00.000Z',
      command: 'cat /etc/passwd',
      content: 'secret file contents',
      filePath: '/etc/shadow',
    })
    expect(clean).toEqual({
      kind: 'edit',
      label: 'Checkout',
      board: 'Checkout',
      durationMs: 4230,
      added: 14,
      removed: 3,
      at: '2026-01-01T10:00:00.000Z',
    })
    expect(JSON.stringify(clean)).not.toContain('passwd')
    expect(JSON.stringify(clean)).not.toContain('secret')
    expect(JSON.stringify(clean)).not.toContain('shadow')
  })

  it('rejects unsafe labels, invalid kinds, and negative durations', () => {
    expect(sanitizeActivityStep({ kind: 'shell', label: 'Ran', durationMs: 10 })).toBeNull()
    expect(sanitizeActivityStep({ kind: 'read', label: '/etc/passwd', durationMs: 10 })).toBeNull()
    expect(sanitizeActivityStep({ kind: 'read', label: '../secrets.env', durationMs: 10 })).toBeNull()
    expect(sanitizeActivityStep({ kind: 'tool', label: 'Bearer abc123', durationMs: 10 })).toBeNull()
    expect(sanitizeActivityStep({ kind: 'check', label: 'line1\nline2', durationMs: 10 })).toBeNull()
    expect(sanitizeActivityStep({ kind: 'edit', label: 'Ok', durationMs: -5 })).toBeNull()
  })

  it('drops invalid board names while keeping valid steps', () => {
    const clean = sanitizeActivityStep({
      kind: 'edit',
      label: 'Updated file',
      board: '../evil',
      durationMs: 100,
    })
    expect(clean?.board).toBeUndefined()
    expect(clean?.label).toBe('Updated file')
  })
})

describe('recordActivity caps and TTL', () => {
  it('caps steps per turn at 40', () => {
    const now = Date.parse('2026-01-01T12:00:00.000Z')
    const steps = Array.from({ length: MAX_STEPS_PER_TURN + 15 }, (_, i) => ({
      kind: 'read',
      label: `Step ${i}`,
      durationMs: 100,
      at: new Date(now + i).toISOString(),
    }))
    const { snapshot } = recordActivity({ sessionId: 's1', turnId: 't1', steps, now, persist: false })
    const turn = snapshot.s1?.[0]
    expect(turn?.steps.length).toBe(MAX_STEPS_PER_TURN)
    expect(turn?.steps[0]?.label).toBe('Step 15')
  })

  it('caps turns per session at 50', () => {
    const now = Date.parse('2026-01-01T12:00:00.000Z')
    for (let i = 0; i < MAX_TURNS_PER_SESSION + 5; i++) {
      recordActivity({
        sessionId: 's1',
        turnId: `t${i}`,
        steps: [{ kind: 'check', label: 'Ran check', durationMs: 50 }],
        now: now + i,
        persist: false,
      })
    }
    const snap = listActivity(now + 100, false)
    expect(snap.s1?.length).toBe(MAX_TURNS_PER_SESSION)
    expect(snap.s1?.[0]?.turnId).toBe('t5')
  })

  it('prunes turns older than 24 hours', () => {
    const now = Date.parse('2026-01-02T12:00:00.000Z')
    recordActivity({
      sessionId: 's1',
      turnId: 'old',
      steps: [{ kind: 'check', label: 'Ran check', durationMs: 50 }],
      now: now - ACTIVITY_TTL_MS - 1000,
      persist: false,
    })
    recordActivity({
      sessionId: 's1',
      turnId: 'fresh',
      steps: [{ kind: 'check', label: 'Ran check', durationMs: 50 }],
      now,
      persist: false,
    })
    const snap = listActivity(now, false)
    expect(snap.s1?.map((t) => t.turnId)).toEqual(['fresh'])
  })
})
