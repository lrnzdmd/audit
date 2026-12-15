import { describe, expect, it } from 'vitest'
import { safeRedirect } from './api'

describe('safeRedirect', () => {
  it('accepts same-origin absolute paths', () => {
    expect(safeRedirect('/')).toBe('/')
    expect(safeRedirect('/projects/42?severity=high#findings')).toBe(
      '/projects/42?severity=high#findings',
    )
  })

  it('rejects external URLs, protocol-relative paths, and non-strings', () => {
    expect(safeRedirect('https://evil.example')).toBeUndefined()
    expect(safeRedirect('//evil.example/phish')).toBeUndefined()
    expect(safeRedirect('/\\evil.example')).toBeUndefined()
    expect(safeRedirect('javascript:alert(1)')).toBeUndefined()
    expect(safeRedirect('relative/path')).toBeUndefined()
    expect(safeRedirect(null)).toBeUndefined()
    expect(safeRedirect(123)).toBeUndefined()
  })
})
