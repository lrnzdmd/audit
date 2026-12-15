import { Eye, PenLine } from 'lucide-react'
import { Fragment, type ReactNode, useState } from 'react'
import { cn } from '@/lib/utils'
import { Textarea } from './textarea'

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

function stripControlAndWhitespace(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code > 0x20 && code !== 0x7f) out += value[i]
  }
  return out
}

/**
 * Allow only absolute http:, https:, and mailto: URLs.
 * Rejects javascript:, data:, vbscript:, file:, entity-obfuscated or control-char
 * schemes, and relative paths that could trigger unintended same-origin actions.
 */
export function sanitizeHref(raw: string): string | null {
  const compact = stripControlAndWhitespace(raw)
  if (!compact) return null
  try {
    const parsed = new URL(compact)
    if (!SAFE_PROTOCOLS.has(parsed.protocol)) return null
    return parsed.toString()
  } catch {
    return null
  }
}

const INLINE_TOKEN_RE =
  /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|!?\[[^\]\n]+\]\((?:\([^)\n]*\)|[^()\n])+\))/g

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(INLINE_TOKEN_RE)
  return parts.filter(Boolean).map((token, idx) => {
    const key = `${keyPrefix}-${idx}`

    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      return (
        <code
          key={key}
          className="rounded-md border border-white/[0.08] bg-white/[0.05] px-1.5 py-0.5 font-mono text-[0.85em] text-aurora-3"
        >
          {token.slice(1, -1)}
        </code>
      )
    }

    if (token.startsWith('**') && token.endsWith('**') && token.length >= 4) {
      return (
        <strong key={key} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>
      )
    }

    if (token.startsWith('*') && token.endsWith('*') && token.length >= 2) {
      return (
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      )
    }

    // Markdown image syntax `![alt](url)` is intentionally rendered as inert
    // text (never an <img>) so external tracking beacons / CSRF GETs cannot fire.
    if (token.startsWith('![')) {
      return <Fragment key={key}>{token}</Fragment>
    }

    if (token.startsWith('[')) {
      const match = /^\[([^\]\n]+)\]\(((?:\([^)\n]*\)|[^()\n])+)\)$/.exec(token)
      if (match) {
        const label = match[1] ?? ''
        const safeUrl = sanitizeHref(match[2] ?? '')
        if (safeUrl) {
          return (
            <a
              key={key}
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-aurora-3 underline decoration-aurora-3/40 underline-offset-4 transition-colors hover:text-foreground"
            >
              {label}
            </a>
          )
        }
        // Unsafe scheme (e.g. javascript:, data:): degrade harmlessly to plain text.
        return <Fragment key={key}>{label}</Fragment>
      }
    }

    return <Fragment key={key}>{token}</Fragment>
  })
}

type Block =
  | { kind: 'code'; lang: string; content: string }
  | { kind: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'hr' }
  | { kind: 'paragraph'; text: string }

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()

    if (!trimmed) {
      i += 1
      continue
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim()
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '')
        i += 1
      }
      if (i < lines.length) i += 1
      blocks.push({ kind: 'code', lang, content: codeLines.join('\n') })
      continue
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push({ kind: 'hr' })
      i += 1
      continue
    }

    // Heading
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const level = (headingMatch[1]?.length ?? 1) as 1 | 2 | 3 | 4
      blocks.push({ kind: 'heading', level, text: headingMatch[2] ?? '' })
      i += 1
      continue
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = []
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''))
        i += 1
      }
      blocks.push({ kind: 'quote', lines: quoteLines })
      continue
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^[-*]\s+/, ''))
        i += 1
      }
      blocks.push({ kind: 'ul', items })
      continue
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^\d+\.\s+/, ''))
        i += 1
      }
      blocks.push({ kind: 'ol', items })
      continue
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = []
    while (i < lines.length) {
      const current = lines[i] ?? ''
      const curTrim = current.trim()
      if (
        !curTrim ||
        curTrim.startsWith('```') ||
        curTrim.startsWith('>') ||
        /^(#{1,4})\s+/.test(curTrim) ||
        /^[-*]\s+/.test(curTrim) ||
        /^\d+\.\s+/.test(curTrim) ||
        /^(-{3,}|\*{3,})$/.test(curTrim)
      ) {
        break
      }
      paraLines.push(curTrim)
      i += 1
    }
    blocks.push({ kind: 'paragraph', text: paraLines.join(' ') })
  }

  return blocks
}

/**
 * Safe Markdown renderer: builds React elements directly from parsed blocks so
 * raw HTML (<script>, <img onerror>, <svg onload>, <iframe>) is never parsed as
 * DOM markup and links are restricted to http/https/mailto.
 */
export function SafeMarkdown({
  content,
  emptyText = 'No details provided.',
  className,
}: {
  content?: string | null
  emptyText?: string
  className?: string
}) {
  const trimmed = content?.trim() ?? ''
  if (!trimmed) {
    return <p className="text-sm italic text-muted-foreground/75">{emptyText}</p>
  }

  const blocks = parseBlocks(trimmed)

  return (
    <div className={cn('space-y-3 text-sm leading-relaxed text-foreground/90', className)}>
      {blocks.map((block, index) => {
        const key = `b-${index}`
        switch (block.kind) {
          case 'heading': {
            const Tag =
              block.level === 1
                ? 'h3'
                : block.level === 2
                  ? 'h4'
                  : block.level === 3
                    ? 'h5'
                    : 'h6'
            const sizeClass =
              block.level <= 2
                ? 'text-base font-semibold tracking-tight text-foreground pt-1'
                : 'text-sm font-semibold text-foreground'
            return (
              <Tag key={key} className={sizeClass}>
                {renderInline(block.text, key)}
              </Tag>
            )
          }
          case 'code':
            return (
              <div
                key={key}
                className="overflow-hidden rounded-xl border border-white/[0.08] bg-black/35"
              >
                {block.lang && (
                  <div className="border-b border-white/[0.06] bg-white/[0.03] px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {block.lang}
                  </div>
                )}
                <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-foreground/90">
                  <code>{block.content}</code>
                </pre>
              </div>
            )
          case 'quote':
            return (
              <blockquote
                key={key}
                className="border-l-2 border-aurora-1/60 pl-3.5 text-muted-foreground italic"
              >
                {block.lines.map((line, lineIdx) => (
                  <p key={`${key}-q-${lineIdx}`}>{renderInline(line, `${key}-q-${lineIdx}`)}</p>
                ))}
              </blockquote>
            )
          case 'ul':
            return (
              <ul key={key} className="list-disc space-y-1.5 pl-5">
                {block.items.map((item, itemIdx) => (
                  <li key={`${key}-li-${itemIdx}`}>
                    {renderInline(item, `${key}-li-${itemIdx}`)}
                  </li>
                ))}
              </ul>
            )
          case 'ol':
            return (
              <ol key={key} className="list-decimal space-y-1.5 pl-5">
                {block.items.map((item, itemIdx) => (
                  <li key={`${key}-li-${itemIdx}`}>
                    {renderInline(item, `${key}-li-${itemIdx}`)}
                  </li>
                ))}
              </ol>
            )
          case 'hr':
            return <hr key={key} className="border-white/[0.08]" />
          case 'paragraph':
            return <p key={key}>{renderInline(block.text, key)}</p>
        }
      })}
    </div>
  )
}

export function MarkdownEditor({
  id,
  value,
  onChange,
  placeholder,
  minHeightClass = 'min-h-28',
  ariaInvalid,
  ariaDescribedBy,
}: {
  id: string
  value: string
  onChange: (next: string) => void
  placeholder?: string
  minHeightClass?: string
  ariaInvalid?: boolean
  ariaDescribedBy?: string
}) {
  const [tab, setTab] = useState<'write' | 'preview'>('write')

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1" role="tablist" aria-label="Markdown editor mode">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'write'}
          onClick={() => setTab('write')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
            tab === 'write'
              ? 'bg-white/[0.08] text-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <PenLine className="size-3" aria-hidden="true" />
          Write
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'preview'}
          onClick={() => setTab('preview')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
            tab === 'preview'
              ? 'bg-white/[0.08] text-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Eye className="size-3" aria-hidden="true" />
          Preview
        </button>
      </div>

      {tab === 'write' ? (
        <Textarea
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedBy}
          className={cn('font-mono text-xs', minHeightClass)}
        />
      ) : (
        <div
          className={cn(
            'rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5',
            minHeightClass,
          )}
        >
          <SafeMarkdown content={value} emptyText="Nothing to preview yet." />
        </div>
      )}
    </div>
  )
}
