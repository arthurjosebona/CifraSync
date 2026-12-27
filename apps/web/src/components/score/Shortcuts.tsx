const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'Selecionar',
    keys: [
      ['Clique', 'o compasso inteiro'],
      ['Clique de novo', 'só a nota'],
      ['Clique na cifra', 'só a cifra'],
      ['Arrastar · Shift+clique', 'vários compassos ou notas'],
      ['Ctrl+clique', 'põe ou tira uma nota'],
      ['Shift+← →', 'estende a seleção'],
      ['Ctrl+A · Esc', 'tudo · nada'],
    ],
  },
  {
    title: 'Copiar e apagar',
    keys: [
      ['Ctrl+C · Ctrl+X · Ctrl+V', 'copiar, recortar e colar, com as cifras e o ritmo'],
      ['Ctrl+Shift+V', 'colar inserindo compassos novos'],
      ['Ctrl+D', 'repetir os compassos logo depois'],
      ['Delete', 'a cifra selecionada, ou as notas (viram pausa)'],
      ['Backspace', 'a nota, fechando o espaço'],
      ['Ctrl+Delete', 'as cifras do compasso, sem tocar nas notas'],
      ['Ctrl+Backspace', 'o compasso inteiro'],
    ],
  },
  {
    title: 'Cifras',
    keys: [
      ['2 cliques · K', 'digitar as cifras do compasso'],
      ['Espaço', 'separa uma cifra da outra'],
      ['D@3', 'põe no tempo 3'],
      ['Tab · Shift+Tab', 'próximo compasso · anterior'],
      ['← → · Alt+← →', 'outra cifra · muda a cifra de tempo'],
    ],
  },
  {
    title: 'Notas',
    keys: [
      ['A a G', 'nota'],
      ['1 a 6 · .', 'figura · ponto'],
      ['R', 'pausa'],
      ['↑ ↓ · Shift+↑ ↓', 'um grau · uma oitava'],
      ['# · - · =', 'sustenido · bemol · bequadro'],
      ['Espaço', 'ouvir'],
      ['Ctrl+Z · Ctrl+Y · Ctrl+S', 'desfazer · refazer · salvar'],
    ],
  },
];

export function Shortcuts() {
  return (
    <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2" role="region" aria-label="Atalhos">
      {GROUPS.map((g) => (
        <section key={g.title}>
          <h3 className="mb-1 text-sm font-semibold">{g.title}</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            {g.keys.map(([k, what]) => (
              <div key={k} className="contents">
                <dt className="font-mono text-xs leading-5">{k}</dt>
                <dd className="text-muted">{what}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
