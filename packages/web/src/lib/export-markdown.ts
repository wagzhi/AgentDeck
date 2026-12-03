export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportArtifactAsMarkdown(fileName: string, markdown: string): void {
  const safeName = fileName.endsWith('.md') ? fileName : `${fileName}.md`;
  downloadTextFile(safeName, markdown, 'text/markdown;charset=utf-8');
}

export function exportArtifactAsStandaloneHtml(
  title: string,
  fileName: string,
  renderedSafeHtml: string
): void {
  const baseName = fileName.replace(/\.md$/i, '');
  const escapedTitle = title
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const doc = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapedTitle} — AgentDeck Export</title>
  <style>
    :root { color-scheme: dark; }
    body {
      margin: 0;
      padding: 32px 20px 64px;
      background: #0d1117;
      color: #e6edf3;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.65;
    }
    main { max-width: 900px; margin: 0 auto; }
    h1, h2, h3, h4 { color: #f0f6fc; border-bottom: 1px solid #21262d; padding-bottom: 0.3em; }
    a { color: #58a6ff; }
    pre {
      background: #161b22;
      border: 1px solid #30363d;
      border-radius: 8px;
      padding: 14px;
      overflow-x: auto;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.9em;
    }
    :not(pre) > code {
      background: rgba(110, 118, 129, 0.25);
      padding: 2px 6px;
      border-radius: 4px;
    }
    table { border-collapse: collapse; width: 100%; margin: 16px 0; }
    th, td { border: 1px solid #30363d; padding: 8px 12px; text-align: left; }
    th { background: #161b22; }
    blockquote {
      margin: 12px 0;
      padding: 8px 16px;
      border-left: 3px solid #388bfd;
      background: rgba(56, 139, 253, 0.08);
    }
  </style>
</head>
<body>
  <main>${renderedSafeHtml}</main>
</body>
</html>`;

  downloadTextFile(`${baseName}.html`, doc, 'text/html;charset=utf-8');
}
