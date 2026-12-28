// @vitest-environment jsdom
import { act, createElement } from 'react'
import { expect, it, vi } from 'vitest'
import { defaultState } from '../../src/main/store'
import { addProject } from '../../src/main/spaces'
import { newOrchestrator } from '../../src/shared/orchestrator/state'
import * as order from '../../src/shared/sidebar-order'
import { Sidebar } from '../../src/renderer/src/components/Sidebar'
import { apply, useMoly } from '../../src/renderer/src/store'
import { mockMoly, render, stubResizeObserver, stubScrollIntoView } from '../fixtures/dom'
import { orchestratorTask } from '../fixtures/orchestrator'
import { sessionOf, taskOf } from '../fixtures/session'

const initial = useMoly.getState()

function View() {
  const state = useMoly((store) => store.state)
  return createElement(Sidebar, { state })
}

for (const [count, mode] of [
  [1, 'expanded'],
  [10, 'expanded'],
  [100, 'expanded'],
  [100, 'folded'],
  [100, 'selected'],
  [100, 'history']
]) {
  it(
    count + ' tasks ' + mode,
    () => {
      mockMoly({ openSession: async () => {} })
      stubResizeObserver()
      stubScrollIntoView()
      const state = defaultState()
      const space = state.spaces[0].id
      const projectId = addProject(state, '/repo', space).id
      state.tasks = Array.from({ length: count }, (_, i) => taskOf('t' + i, { projectId }))
      state.sessions = Array.from({ length: count * 10 }, (_, i) =>
        sessionOf('s' + i, {
          taskId: state.tasks[Math.floor(i / 10)].id,
          sidebarOrder: (i * 337) % (count * 10),
          archivedAt: mode === 'history' && i % 10 === 8 ? '2026-12-01' : null,
          supersededBy: mode === 'history' && i % 10 === 9 ? 's' + (i - 9) : null
        })
      )
      if (mode === 'history') state.settings.expandedPreviousSessions = state.tasks.map((t) => t.id)
      const led = mode === 'folded' || mode === 'selected'
      const orchestrator = newOrchestrator(projectId, [])
      orchestrator.tasks = state.tasks.map(({ id }) =>
        orchestratorTask({ id: 'led-' + id, molyTaskId: id, step: 'building' })
      )
      useMoly.setState(
        {
          ...initial,
          state,
          emptySpaceId: space,
          selectedSessionId: mode === 'selected' ? 's0' : null,
          orchestrators: led ? { [projectId]: orchestrator } : {}
        },
        true
      )

      const sort = vi.spyOn(order, 'sidebarItems')
      const filter = vi.spyOn(state.sessions, 'filter')
      const map = vi.spyOn(state.sessions, 'map')
      const { container } = render(createElement(View))
      const sorts = sort.mock.calls
        .map(([items]) => items)
        .filter((items) => items.length && 'taskId' in items[0])
      const metrics = {
        tasks: count,
        mode,
        sessions: state.sessions.length,
        workspaceSorts: sorts.filter((items) => items === state.sessions).length,
        sessionSorts: sorts.length,
        entriesSorted: sorts.reduce((sum, items) => sum + items.length, 0),
        workspaceFilters: filter.mock.calls.length,
        workspaceMaps: map.mock.calls.length
      }
      vi.restoreAllMocks()
      const ids = () =>
        [...container.querySelectorAll('[data-sidebar-id]')].map((row) => row.dataset.sidebarId)
      const rows = ids()
      expect(rows.filter((id) => /^t\d+$/.test(id))).toHaveLength(count)
      const visible = mode === 'folded' ? 0 : mode === 'selected' ? 1 : count
      const expected = state.tasks.slice(0, visible).flatMap((task) => {
        const group = state.sessions.filter((s) => s.taskId === task.id)
        const live = group
          .filter((s) => !s.archivedAt && !s.supersededBy)
          .sort((a, b) => a.sidebarOrder - b.sidebarOrder)
        const history = group.filter((s) => s.archivedAt || s.supersededBy)
        return [...live, ...history].map((s) => s.id)
      })
      expect(rows.filter((id) => /^s\d+$/.test(id))).toEqual(expected)
      const samples = []
      for (let i = 0; i < 16; i++) {
        const event = {
          type: 'session-patch',
          sessionId: 's0',
          patch: { cost: { reported: i, day: '2026-12-01', todayUsd: i } }
        }
        const start = performance.now()
        act(() => apply(event))
        const elapsed = performance.now() - start
        if (i >= 4) samples.push(Number(elapsed.toFixed(3)))
      }
      expect(useMoly.getState().state.sessions[0].cost.reported).toBe(15)
      expect(ids()).toEqual(rows)
      console.log(
        'SIDEBAR53 ' +
          JSON.stringify({
            revision: process.env.REVISION,
            ...metrics,
            displayed: expected.length,
            samplesMs: samples
          })
      )
    },
    180000
  )
}
