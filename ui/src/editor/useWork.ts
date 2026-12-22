import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type Report, type Work } from '../api'
import type { Building } from '../model'
import { expand, since, whole, type Delta } from './delta.ts'

export type Action = 'publish' | 'submit' | 'take' | 'discard' | 'rollback' | 'revert'

/** Plans come as differences from the published one, `draft.over`, which the browser keeps. */
type Answer = Omit<Work, 'draft' | 'current' | 'source'> & {
  draft: Omit<Work['draft'], 'plan'> & { plan: Delta }
  source?: Delta
}

/** The draft of one building: it is loaded, saves itself after every edit and is published from here. */
export function useWork(id: string) {
  const endpoint = 'api/work/' + encodeURIComponent(id)
  const [work, setWork] = useState<Work>()
  const [building, setBuilding] = useState<Building>()
  const [error, setError] = useState('')
  const [isSaving, setSaving] = useState(false)
  /** The version of the draft that waits for a review. */
  const [submitted, setSubmitted] = useState(0)
  /** Grows when the server replaces the draft: the history of edits starts over. */
  const [epoch, setEpoch] = useState(0)
  const busy = useRef(false)
  const isDirty = !!work && work.draft.plan !== building
  const isStale = !!work && work.draft.base !== work.revision

  const read = useCallback(async () => {
    const answer = await api<Answer>(endpoint)
    const current = whole(await api<Building>(`${endpoint}/plan/${answer.draft.over}`))
    const plan = expand(current, answer.draft.plan)
    const source = answer.source && expand(current, answer.source)
    setWork({ ...answer, current, source, draft: { ...answer.draft, plan } })
    setBuilding(plan)
    setEpoch((n) => n + 1)
    setError('')
  }, [endpoint])
  useEffect(() => {
    read().catch((e: Error) => setError(e.message))
  }, [read])

  async function save() {
    if (!building || !work || busy.current) return
    busy.current = true
    setSaving(true)
    try {
      const draft = { ...work.draft, plan: building }
      const saved = await api<{ version: number; report: Report }>(endpoint, {
        action: 'save',
        draft: { ...draft, plan: since(work.current, building) },
      })
      setWork({ ...work, draft: { ...draft, version: saved.version }, report: saved.report })
      setError('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }
  const latest = useRef(save)
  useEffect(() => {
    latest.current = save
  })
  useEffect(() => {
    if (!isDirty) return
    const stop = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', stop)
    return () => window.removeEventListener('beforeunload', stop)
  }, [isDirty])
  useEffect(() => {
    if (!isDirty || error || isStale || isSaving) return
    const timer = window.setTimeout(() => void latest.current(), 800)
    return () => window.clearTimeout(timer)
  }, [building, isDirty, error, isStale, isSaving])

  /** Everything besides saving. True when the server agreed. */
  async function act(action: Action, { to = 0, request = '', note = '' } = {}) {
    if (!work || busy.current) return false
    busy.current = true
    setSaving(true)
    try {
      await api(endpoint, {
        action,
        to,
        request,
        base: work.draft.base,
        version: work.draft.version,
        note: note.trim() || 'Изменение плана',
        confirm: true,
      })
      if (action === 'submit') setSubmitted(work.draft.version)
      else await read()
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  return {
    work,
    building,
    setBuilding,
    error,
    dismiss: () => setError(''),
    isSaving,
    isDirty,
    isStale,
    epoch,
    /** This very draft has already gone to a moderator. */
    isSubmitted: !!work && submitted > 0 && submitted === work.draft.version,
    save,
    act,
  }
}
export type Draft = ReturnType<typeof useWork>
