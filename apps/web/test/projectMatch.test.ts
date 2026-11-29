import { describe, expect, it } from 'vitest'
import { atQuery, matchProjects, stripAt } from '../src/myday/projectMatch'

const PROJECTS = [
  { id: 'a', title: 'Fridge 3' },
  { id: 'b', title: 'TWPA characterisation' },
  { id: 'c', title: 'Group meeting' },
  { id: 'd', title: 'Fridge 2 decommission' },
]

describe('atQuery', () => {
  it('finds the @ being typed at the caret', () => {
    expect(atQuery('Message X @fri', 14)).toEqual({ start: 10, query: 'fri' })
    expect(atQuery('@', 1)).toEqual({ start: 0, query: '' })
    expect(atQuery('@fridge 3', 9)).toEqual({ start: 0, query: 'fridge 3' })
  })

  it('ignores an @ inside a word, before a space, or behind the caret', () => {
    expect(atQuery('mail a@b.com', 12)).toBeNull()
    expect(atQuery('see @ lunch', 11)).toBeNull()
    expect(atQuery('no at here', 10)).toBeNull()
    expect(atQuery('@fri then', 2)).toEqual({ start: 0, query: 'f' })
  })
})

describe('matchProjects', () => {
  it('ranks prefix, then word prefix, then letters in order, ties in tree order', () => {
    expect(matchProjects(PROJECTS, 'fr').map((p) => p.id)).toEqual(['a', 'd'])
    expect(matchProjects(PROJECTS, 'meet').map((p) => p.id)).toEqual(['c'])
    expect(matchProjects(PROJECTS, 'twc').map((p) => p.id)).toEqual(['b'])
    expect(matchProjects(PROJECTS, 'f3').map((p) => p.id)).toEqual(['a'])
    expect(matchProjects(PROJECTS, 'zz')).toEqual([])
  })

  it('lists every project for a bare @, up to the limit', () => {
    expect(matchProjects(PROJECTS, '').map((p) => p.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(matchProjects(PROJECTS, '', 2)).toHaveLength(2)
  })
})

describe('stripAt', () => {
  it('removes the @ text and one doubled space', () => {
    expect(stripAt('Message X @fri', 10, 14)).toEqual({ text: 'Message X ', caret: 10 })
    expect(stripAt('@fri Message X', 0, 4)).toEqual({ text: ' Message X', caret: 0 })
    expect(stripAt('Ask @fri about it', 4, 8)).toEqual({ text: 'Ask about it', caret: 4 })
  })
})
