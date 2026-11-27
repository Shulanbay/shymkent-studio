import { cardClass } from '@/components/admin/ui';

/** Simple data table of the analytics reports (scrolls sideways inside its own box on phones). */
export function ReportTable({ caption, head, rows, empty, note }: { caption: string; head: string[]; rows: React.ReactNode[][]; empty: string; note?: string }) {
  return (
    <section className={`${cardClass} min-w-0 overflow-x-auto`} aria-label={caption}>
      <h2 className="mb-1 text-lg font-bold">{caption}</h2>
      {note && <p className="mb-3 text-xs text-text-secondary">{note}</p>}
      {rows.length === 0 ? (
        <p className="py-4 text-sm text-text-secondary">{empty}</p>
      ) : (
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-border-light text-left text-xs text-text-secondary">
              {head.map((h, i) => (
                <th key={`${h}-${i}`} scope="col" className="py-2 pr-3 align-bottom font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-border-light last:border-0 align-top">
                {r.map((c, j) => (
                  <td key={j} className={`py-2 pr-3 ${j > 0 ? 'tabular-nums' : 'break-words'}`}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
