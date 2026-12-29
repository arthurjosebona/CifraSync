import type { Question } from '../../lib/training/ear';

const W = 320;
const H = 170;

/** Desenho das notas, da mais grave embaixo à mais aguda em cima. Sem pergunta, só as linhas. */
export function EarDrawing({ question }: { question: Question | null }) {
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="min-h-24 w-full flex-1 basis-0 overflow-visible"
      role="img"
      aria-label={question ? 'Desenho das notas' : 'O desenho aparece depois da resposta'}
    >
      {Array.from({ length: 6 }, (_, i) => (
        <path
          key={i}
          d={`M0 ${(H * (i + 0.5)) / 6}H${W}`}
          stroke="var(--border)"
          strokeWidth={question ? 1 : 1.5}
        />
      ))}
      {question ? (
        <Notes q={question} />
      ) : (
        <text
          x={W / 2}
          y={H / 2 + 5}
          textAnchor="middle"
          fontSize={14}
          fill="var(--muted)"
          stroke="var(--bg)"
          strokeWidth={8}
          paintOrder="stroke"
        >
          O desenho aparece depois da resposta
        </text>
      )}
    </svg>
  );
}

function Notes({ q }: { q: Question }) {
  const { line, model = [], curve = [], id } = q;
  const all = [...line, ...model, ...curve.map((p) => p[1])];
  const low = Math.min(...all);
  const range = Math.max(...all) - low;
  // diferença pequena continua parecendo pequena
  const slack = Math.max(0, 1 - range) / 2;
  const y = (m: number) => H - 26 - ((m - low + slack) / (range + 2 * slack)) * (H - 52);
  const pair = id === 'vozes';
  const columns = pair || id === 'junto' ? 2 : line.length;
  const x = (i: number) => (W * ((pair ? Number(i > 1) : i) + 0.5)) / columns;
  const path = (points: number[][]) => `M${points.map((p) => p.join(' ')).join('L')}`;
  const links = pair
    ? [
        [0, 2],
        [1, 3],
      ]
    : id === 'junto' || curve.length
      ? []
      : line.slice(1).map((_, i) => [i, i + 1]);
  const flat = model.length === 1 ? model[0]! : null;
  const dashed = { stroke: 'var(--muted)', strokeWidth: 3, strokeDasharray: '2 8' } as const;
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {flat !== null && (
        <>
          <path
            d={path([
              [20, y(flat)],
              [W - 20, y(flat)],
            ])}
            {...dashed}
          />
          <text
            x={W - 20}
            y={y(flat) + (y(flat) > H / 2 ? 22 : -12)}
            textAnchor="end"
            fontSize={13}
            fill="var(--muted)"
          >
            nota certa
          </text>
        </>
      )}
      {model.length > 1 && <path d={path(model.map((m, i) => [x(i), y(m)]))} {...dashed} />}
      {curve.length > 0 && (
        <path
          d={path(curve.map(([t, m]) => [20 + (t / curve.at(-1)![0]) * (W - 40), y(m)]))}
          stroke="var(--sing-line)"
          strokeWidth={8}
        />
      )}
      {links.map(([a, b]) => (
        <path
          key={a}
          d={path([
            [x(a!), y(line[a!]!)],
            [x(b!), y(line[b!]!)],
          ])}
          stroke="var(--sing-line)"
          strokeOpacity={0.5}
          strokeWidth={4}
        />
      ))}
      {!curve.length &&
        line.map((m, i) => {
          const wrong = q.mark === i || (id === 'salto' && i === 1 && m !== model[1]);
          return (
            <g key={i}>
              <circle
                cx={x(i)}
                cy={y(m)}
                r={11}
                fill={wrong ? 'var(--sing-near)' : 'var(--sing-line)'}
              />
              {q.mark === i && (
                <text
                  x={x(i)}
                  y={y(m) + (m > model[i]! ? -18 : 28)}
                  textAnchor="middle"
                  fontSize={14}
                  fontWeight={700}
                  stroke="var(--bg)"
                  strokeWidth={5}
                  paintOrder="stroke"
                  fill="var(--sing-near)"
                >
                  {m > model[i]! ? 'alta' : 'baixa'}
                </text>
              )}
            </g>
          );
        })}
    </g>
  );
}
