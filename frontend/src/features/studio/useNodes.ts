import { useState } from 'react'
import { useLang } from '../../locales'
import { useApp } from '../../components/context'
import { id, type Design, type Shape, type Point } from './model'
import {
  asPath,
  contour,
  firstNode,
  nodeAction,
  moveNode,
  updateNode,
  detach,
  type Cursor,
  type NodeEdit,
  type PointAction,
} from './nodes'

export function useNodes(
  project: Design,
  selected: Shape[],
  change: (p: Design) => boolean,
  select: (keys: string[]) => void,
  available: boolean,
) {
  const { t } = useLang()
  const { notify, canOperate } = useApp()
  const [picked, pick] = useState<Cursor & { id: string }>()
  const shape =
    canOperate &&
    available &&
    selected.length === 1 &&
    selected[0].kind === 'path' &&
    selected[0].id === picked?.id &&
    project.layers.some((l) => l.id === selected[0].layer && l.visible)
      ? selected[0]
      : undefined
  const active = shape && picked ? contour(shape, picked) : undefined
  const cursor: Cursor = active ? { path: active.k, index: active.index } : firstNode
  const exit = () => pick(undefined)
  function apply(edit?: NodeEdit) {
    if (!edit || !shape) {
      notify(t('nodesInvalid'), true)
      return
    }
    const { shape: next, cursor } = edit
    if (change({ ...project, objects: project.objects.map((o) => (o === shape ? next : o)) }))
      pick({ id: shape.id, ...cursor })
  }
  function enter(o: Shape) {
    const path = asPath(o)
    if (!path || !canOperate) return
    if (
      path !== o &&
      !change({ ...project, objects: project.objects.map((item) => (item === o ? path : item)) })
    )
      return
    select([o.id])
    pick({ id: o.id, ...firstNode })
  }
  function seek(target: Cursor) {
    if (shape) pick({ id: shape.id, ...target })
  }
  function extract() {
    if (!shape) return
    const split = detach(shape, cursor, id())
    if (
      split &&
      change({ ...project, objects: project.objects.flatMap((o) => (o === shape ? split : [o])) })
    ) {
      select([split[1].id])
      pick({ id: split[1].id, ...firstNode })
    }
  }
  function move(at: Point, atCursor = cursor) {
    if (shape) apply(moveNode(shape, atCursor, at))
  }
  function local(at: Point) {
    if (shape) apply(updateNode(shape, cursor, at))
  }
  function perform(action: PointAction) {
    if (shape) apply(nodeAction(shape, cursor, action))
  }
  return { shape, active, cursor, enter, seek, perform, move, local, extract, exit }
}
export type NodeTool = ReturnType<typeof useNodes>
