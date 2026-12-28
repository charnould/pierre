import sanitizeHtml, { defaults as sanitizeDefaults } from 'sanitize-html'

const REPORT_SANITIZE: sanitizeHtml.IOptions = {
  allowedTags: [
    ...sanitizeDefaults.allowedTags,
    'img',
    'svg',
    'g',
    'path',
    'circle',
    'rect',
    'line',
    'polyline',
    'polygon',
    'ellipse',
    'text',
    'tspan',
    'defs',
    'clipPath',
    'linearGradient',
    'radialGradient',
    'stop',
    'use',
    'symbol',
    'title',
    'desc',
    'filter',
    'marker',
    'pattern',
    'mask'
  ],
  allowedAttributes: {
    ...sanitizeDefaults.allowedAttributes,
    '*': ['class', 'id', 'align', 'role', 'aria-*', 'data-*'],
    a: ['href', 'name', 'target', 'rel']
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowProtocolRelative: false
}

export function sanitizeReportHtml(html: string): string {
  return sanitizeHtml(html, REPORT_SANITIZE)
}

export function extractReportArticle(html: string): string {
  const sanitized = sanitizeReportHtml(html.trim())
  const match = /<article\b[^>]*\bclass="[^"]*\breport\b[^"]*"[^>]*>[\s\S]*<\/article>/i.exec(
    sanitized
  )
  return match ? match[0] : sanitized
}

export function floatingCloseButtonScript(
  id: string,
  fontFamily = 'system-ui, sans-serif'
): string {
  return `
    if (!document.getElementById(${JSON.stringify(id)})) {
      var btn = document.createElement('button');
      btn.id = ${JSON.stringify(id)};
      btn.textContent = '\\u2715  Fermer';
      btn.onclick = function(){ window.close(); };
      Object.assign(btn.style, {
        position: 'fixed', top: '14px', right: '18px', zIndex: '2147483647',
        padding: '6px 14px', background: '#18181b', color: '#fff', border: 'none',
        borderRadius: '8px', fontSize: '13px', fontFamily: ${JSON.stringify(fontFamily)},
        fontWeight: '500', cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,0.25)', lineHeight: '1.4'
      });
      document.body.appendChild(btn);
    }`
}

export function buildReportInjectScript(
  html: string,
  options?: { nativeWindowControls?: boolean }
): string {
  const article = extractReportArticle(html)
  const chromeScript = options?.nativeWindowControls
    ? `
    var bar = document.createElement('div');
    bar.id = '__report_titlebar__';
    Object.assign(bar.style, {
      position: 'fixed', top: '0', left: '0', right: '0', height: '32px',
      zIndex: '2147483647', background: '#ffffff', WebkitAppRegion: 'drag'
    });
    document.body.appendChild(bar);
    document.body.style.paddingTop = '32px';`
    : floatingCloseButtonScript('__report_close__', '"Geist Sans", system-ui, sans-serif')

  return `(function(){
    if (!document.body) return false;
${chromeScript}
    var root = document.getElementById('report-root');
    if (!root) return false;
    root.innerHTML = ${JSON.stringify(article)};
    if (typeof window.__reportMountCharts === 'function') window.__reportMountCharts();
    return true;
  })()`
}
