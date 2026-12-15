import type {
  FindingCategory,
  FindingOrdering,
  FindingSeverity,
  FindingSource,
  FindingStatus,
} from './api'

export const FINDING_SEVERITIES: FindingSeverity[] = ['critical', 'high', 'medium', 'low', 'info']

export const FINDING_STATUSES: FindingStatus[] = [
  'open',
  'in_progress',
  'fixed',
  'verified',
  'closed',
  'accepted_risk',
  'false_positive',
]

export const FINDING_SOURCES: FindingSource[] = [
  'manual',
  'pip_audit',
  'npm_audit',
  'bandit',
  'semgrep',
  'nuclei',
]

export const FINDING_CATEGORIES: FindingCategory[] = [
  'a01_broken_access_control',
  'a02_cryptographic_failures',
  'a03_injection',
  'a04_insecure_design',
  'a05_security_misconfiguration',
  'a06_vulnerable_components',
  'a07_auth_failures',
  'a08_integrity_failures',
  'a09_logging_failures',
  'a10_ssrf',
  'other',
]

export const FINDING_ORDERINGS: Array<{ value: FindingOrdering; label: string }> = [
  { value: '-created_at', label: 'Newest first' },
  { value: '-severity', label: 'Highest severity' },
  { value: '-cvss_score', label: 'Highest CVSS' },
  { value: '-updated_at', label: 'Recently updated' },
  { value: 'title', label: 'Title A–Z' },
]

export const SEVERITY_META: Record<
  FindingSeverity,
  { label: string; dotClass: string; badgeClass: string }
> = {
  critical: {
    label: 'Critical',
    dotClass: 'bg-severity-critical',
    badgeClass: 'border-severity-critical/35 bg-severity-critical/12 text-severity-critical',
  },
  high: {
    label: 'High',
    dotClass: 'bg-severity-high',
    badgeClass: 'border-severity-high/35 bg-severity-high/12 text-severity-high',
  },
  medium: {
    label: 'Medium',
    dotClass: 'bg-severity-medium',
    badgeClass: 'border-severity-medium/35 bg-severity-medium/12 text-severity-medium',
  },
  low: {
    label: 'Low',
    dotClass: 'bg-severity-low',
    badgeClass: 'border-severity-low/35 bg-severity-low/12 text-severity-low',
  },
  info: {
    label: 'Info',
    dotClass: 'bg-severity-info',
    badgeClass: 'border-severity-info/35 bg-severity-info/12 text-severity-info',
  },
}

export const STATUS_LABELS: Record<FindingStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  fixed: 'Fixed',
  verified: 'Verified',
  closed: 'Closed',
  accepted_risk: 'Accepted risk',
  false_positive: 'False positive',
}

export const SOURCE_LABELS: Record<FindingSource, string> = {
  manual: 'Manual',
  pip_audit: 'pip-audit',
  npm_audit: 'npm audit',
  bandit: 'Bandit',
  semgrep: 'Semgrep',
  nuclei: 'nuclei',
}

export const CATEGORY_LABELS: Record<FindingCategory, string> = {
  a01_broken_access_control: 'A01: Broken Access Control',
  a02_cryptographic_failures: 'A02: Cryptographic Failures',
  a03_injection: 'A03: Injection',
  a04_insecure_design: 'A04: Insecure Design',
  a05_security_misconfiguration: 'A05: Security Misconfiguration',
  a06_vulnerable_components: 'A06: Vulnerable Components',
  a07_auth_failures: 'A07: Auth Failures',
  a08_integrity_failures: 'A08: Integrity Failures',
  a09_logging_failures: 'A09: Logging Failures',
  a10_ssrf: 'A10: SSRF',
  other: 'Other',
}
