import type { FindingSeverity } from './api'

export type CvssMetrics = {
  AV: 'N' | 'A' | 'L' | 'P'
  AC: 'L' | 'H'
  PR: 'N' | 'L' | 'H'
  UI: 'N' | 'R'
  S: 'U' | 'C'
  C: 'N' | 'L' | 'H'
  I: 'N' | 'L' | 'H'
  A: 'N' | 'L' | 'H'
}

export const DEFAULT_CVSS_METRICS: CvssMetrics = {
  AV: 'N',
  AC: 'L',
  PR: 'N',
  UI: 'N',
  S: 'U',
  C: 'H',
  I: 'L',
  A: 'N',
}

const VECTOR_RE =
  /^CVSS:3\.1\/AV:([NALP])\/AC:([LH])\/PR:([NLH])\/UI:([NR])\/S:([UC])\/C:([NLH])\/I:([NLH])\/A:([NLH])$/

const AV_W = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 } as const
const AC_W = { L: 0.77, H: 0.44 } as const
const PR_U = { N: 0.85, L: 0.62, H: 0.27 } as const
const PR_C = { N: 0.85, L: 0.68, H: 0.5 } as const
const UI_W = { N: 0.85, R: 0.62 } as const
const CIA_W = { N: 0, L: 0.22, H: 0.56 } as const

export function formatCvssVector(m: CvssMetrics): string {
  return `CVSS:3.1/AV:${m.AV}/AC:${m.AC}/PR:${m.PR}/UI:${m.UI}/S:${m.S}/C:${m.C}/I:${m.I}/A:${m.A}`
}

export function parseCvssVector(vector: string): CvssMetrics | null {
  const match = VECTOR_RE.exec(vector.trim())
  if (!match) return null
  return {
    AV: match[1] as CvssMetrics['AV'],
    AC: match[2] as CvssMetrics['AC'],
    PR: match[3] as CvssMetrics['PR'],
    UI: match[4] as CvssMetrics['UI'],
    S: match[5] as CvssMetrics['S'],
    C: match[6] as CvssMetrics['C'],
    I: match[7] as CvssMetrics['I'],
    A: match[8] as CvssMetrics['A'],
  }
}

function roundup(value: number): number {
  const intInput = Math.round(value * 100000)
  if (intInput % 10000 === 0) return intInput / 100000
  return (Math.floor(intInput / 10000) + 1) / 10
}

/** Client-side preview matching the backend's authoritative FIRST CVSS v3.1 calculation. */
export function previewCvssScore(vector: string): number | null {
  const m = parseCvssVector(vector)
  if (!m) return null
  const av = AV_W[m.AV]
  const ac = AC_W[m.AC]
  const pr = (m.S === 'C' ? PR_C : PR_U)[m.PR]
  const ui = UI_W[m.UI]
  const c = CIA_W[m.C]
  const i = CIA_W[m.I]
  const a = CIA_W[m.A]

  const iss = 1 - (1 - c) * (1 - i) * (1 - a)
  const impact =
    m.S === 'U' ? 6.42 * iss : 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15)
  if (impact <= 0) return 0

  const exploitability = 8.22 * av * ac * pr * ui
  const raw =
    m.S === 'U' ? Math.min(impact + exploitability, 10) : Math.min(1.08 * (impact + exploitability), 10)
  return roundup(raw)
}

export function severityFromScore(score: number): FindingSeverity {
  if (score >= 9.0) return 'critical'
  if (score >= 7.0) return 'high'
  if (score >= 4.0) return 'medium'
  if (score >= 0.1) return 'low'
  return 'info'
}
