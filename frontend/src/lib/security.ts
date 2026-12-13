// Pure security helpers: SSRF-safe URL validation, safe zip filename checks, and XSS-safe Markdown rendering

export interface UrlValidationResult {
  valid: boolean;
  reason?: string;
  normalized?: string;
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
    return true;
  }
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (isPrivateIpv4(mapped)) return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(lower) && isPrivateIpv4(lower)) {
    return true;
  }
  // Reject integer or hex IP notations like http://2130706433 or http://0x7f000001
  if (/^\d+$/.test(lower) || /^0x[0-9a-f]+$/i.test(lower)) {
    return true;
  }
  return false;
}

/** Validates user-supplied URLs before server-side fetching (mitigates SSRF). */
export function validateExternalUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'آدرس اینترنتی خالی است.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'فرمت آدرس اینترنتی معتبر نیست.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'فقط پروتکل‌های http و https مجاز هستند.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'استفاده از اطلاعات کاربری در آدرس مجاز نیست.' };
  }

  if (isBlockedHostname(parsed.hostname)) {
    return { valid: false, reason: 'دسترسی به آدرس‌های شبکه محلی و داخلی مجاز نیست.' };
  }

  return { valid: true, normalized: parsed.toString() };
}

/** Validates archive entry filenames to block Zip Slip path traversal. */
export function sanitizeArchiveFilename(entryName: string): string | null {
  if (!entryName || entryName.includes('\0')) return null;
  const normalized = entryName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || normalized.includes('..')) return null;
  const base = normalized.split('/').pop() ?? '';
  if (!base || base === '.' || base === '..') return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(base)) return null;
  return base;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInlineMarkdown(escapedLine: string): string {
  let out = escapedLine;
  // Inline code
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Bold
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  // Links [text](https://...) — only allow http/https URLs
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, href: string) => {
    const safeHref = href.replace(/"/g, '&quot;');
    return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  return out;
}

/**
 * Pure, dependency-free XSS-safe Markdown renderer.
 * Escapes ALL HTML before applying Markdown rules, blocking <script>, onerror, javascript: links.
 */
export function renderSafeMarkdown(markdown: string): string {
  if (!markdown || !markdown.trim()) return '';
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];
  let listType: 'ul' | 'ol' | null = null;

  const closeList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const rawLine of lines) {
    if (rawLine.trim().startsWith('```')) {
      closeList();
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLines = [];
      } else {
        html.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        inCodeBlock = false;
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(rawLine);
      continue;
    }

    const trimmed = rawLine.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    const escaped = escapeHtml(trimmed);

    const h3 = /^###\s+(.+)$/.exec(escaped);
    if (h3) {
      closeList();
      html.push(`<h3>${renderInlineMarkdown(h3[1])}</h3>`);
      continue;
    }
    const h2 = /^##\s+(.+)$/.exec(escaped);
    if (h2) {
      closeList();
      html.push(`<h2>${renderInlineMarkdown(h2[1])}</h2>`);
      continue;
    }
    const h1 = /^#\s+(.+)$/.exec(escaped);
    if (h1) {
      closeList();
      html.push(`<h1>${renderInlineMarkdown(h1[1])}</h1>`);
      continue;
    }

    const bq = /^&gt;\s*(.+)$/.exec(escaped);
    if (bq) {
      closeList();
      html.push(`<blockquote>${renderInlineMarkdown(bq[1])}</blockquote>`);
      continue;
    }

    const ul = /^[-*]\s+(.+)$/.exec(escaped);
    if (ul) {
      if (listType !== 'ul') {
        closeList();
        listType = 'ul';
        html.push('<ul>');
      }
      html.push(`<li>${renderInlineMarkdown(ul[1])}</li>`);
      continue;
    }

    const ol = /^\d+\.\s+(.+)$/.exec(escaped);
    if (ol) {
      if (listType !== 'ol') {
        closeList();
        listType = 'ol';
        html.push('<ol>');
      }
      html.push(`<li>${renderInlineMarkdown(ol[1])}</li>`);
      continue;
    }

    closeList();
    html.push(`<p>${renderInlineMarkdown(escaped)}</p>`);
  }

  if (inCodeBlock) {
    html.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  closeList();
  return html.join('\n');
}
