import { memo, type ReactNode } from 'react';
import { Compass } from 'lucide-react';

interface CoachMarkdownProps {
  text: string;
  onSelectRun3D?: (activityId: string) => void;
}

function renderInline(
  line: string,
  onSelectRun3D?: (activityId: string) => void
): ReactNode[] {
  // Match [Run: i12345], `code`, **bold**, or *italic*
  const tokenRe = /(\[Run:\s*(i[a-zA-Z0-9]+)\]|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  const out: ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIdx) {
      out.push(line.slice(lastIdx, match.index));
    }
    const tok = match[0];
    if (match[2]) {
      const runId = match[2];
      out.push(
        <button
          key={`run-${keyIdx++}`}
          type="button"
          className="coach-run-chip"
          onClick={() => onSelectRun3D?.(runId)}
          title={`Open ${runId} in 3D God's Eye view`}
        >
          <Compass size={11} />
          <span>{runId}</span>
        </button>
      );
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      out.push(
        <code key={`code-${keyIdx++}`} className="coach-inline-code">
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      out.push(<strong key={`b-${keyIdx++}`}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      out.push(<em key={`em-${keyIdx++}`}>{tok.slice(1, -1)}</em>);
    }
    lastIdx = match.index + tok.length;
  }
  if (lastIdx < line.length) {
    out.push(line.slice(lastIdx));
  }
  return out;
}

export const CoachMarkdown = memo(function CoachMarkdown({ text, onSelectRun3D }: CoachMarkdownProps) {
  const lines = (text || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const startI = i;
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing fence
      blocks.push(
        <pre key={`pre-${blocks.length}`} className="coach-code-block">
          {lang && <span className="coach-code-lang">{lang}</span>}
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
    } else if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|/.test(lines[i + 1])
    ) {
      // Markdown table
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(parseRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={`tbl-${blocks.length}`} className="coach-table-wrap" tabIndex={0} role="region" aria-label="Coach data table">
          <table className="coach-table">
            <thead>
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi}>{renderInline(h, onSelectRun3D)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {headers.map((_, ci) => (
                    <td key={ci}>{renderInline(r[ci] || '', onSelectRun3D)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    } else {
      const hMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        const headingText = hMatch[2].trim();
        if (headingText) {
          const content = renderInline(headingText, onSelectRun3D);
          const cls = level <= 2 ? 'coach-h2' : 'coach-h3';
          blocks.push(
            <div key={`h-${blocks.length}`} className={cls}>
              {content}
            </div>
          );
        }
        i++;
      } else if (/^\s*[-*]\s+/.test(line)) {
        // Bullet list
        const items: string[] = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
          i++;
        }
        blocks.push(
          <ul key={`ul-${blocks.length}`} className="coach-list">
            {items.map((it, idx) => (
              <li key={idx}>{renderInline(it, onSelectRun3D)}</li>
            ))}
          </ul>
        );
      } else if (/^\s*\d+\.\s+/.test(line)) {
        // Ordered list
        const items: string[] = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
          i++;
        }
        blocks.push(
          <ol key={`ol-${blocks.length}`} className="coach-list">
            {items.map((it, idx) => (
              <li key={idx}>{renderInline(it, onSelectRun3D)}</li>
            ))}
          </ol>
        );
      } else if (line.trim() === '') {
        i++;
      } else {
        // Paragraph
        const paraLines: string[] = [];
        while (
          i < lines.length &&
          lines[i].trim() !== '' &&
          !lines[i].trim().startsWith('```') &&
          !/^#{1,6}\s+/.test(lines[i]) &&
          !/^\s*[-*]\s+/.test(lines[i]) &&
          !/^\s*\d+\.\s+/.test(lines[i])
        ) {
          paraLines.push(lines[i]);
          i++;
        }
        if (paraLines.length === 0) {
          paraLines.push(lines[i]);
          i++;
        }
        blocks.push(
          <p key={`p-${blocks.length}`} className="coach-para">
            {renderInline(paraLines.join(' '), onSelectRun3D)}
          </p>
        );
      }
    }

    if (i <= startI) {
      i = startI + 1;
    }
  }

  return <div className="coach-markdown">{blocks}</div>;
});
