import { Download, Globe, Monitor, Smartphone, Terminal, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import {
  detectDevice,
  fetchDownloads,
  RELEASES_PAGE,
  type Downloads,
  type Installer,
} from '../lib/downloads';

const primary =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-accent px-5 font-medium text-accent-contrast hover:opacity-90';
const secondary =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-border px-5 font-medium hover:bg-surface-2';

function FileLink({ file, label, main }: { file?: Installer; label: string; main?: boolean }) {
  if (!file) return <span className="text-sm text-muted">Indisponível nesta versão</span>;
  const mb = (file.size / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 });
  return (
    <a href={file.url} className={main ? primary : secondary}>
      <Download className="size-4" aria-hidden />
      {label}
      <span className="text-sm font-normal opacity-80">{mb} MB</span>
    </a>
  );
}

function Card({
  icon: Icon,
  title,
  mine,
  steps,
  children,
}: {
  icon: LucideIcon;
  title: string;
  mine: boolean;
  steps: string[];
  children: ReactNode;
}) {
  return (
    <section
      className={`rounded-xl border bg-surface p-5 ${mine ? 'order-first border-accent' : 'border-border'}`}
    >
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <Icon className="size-5 text-accent" aria-hidden />
        {title}
        {mine && <span className="text-sm font-normal text-muted">(este aparelho)</span>}
      </h2>
      <div className="flex flex-wrap gap-2">{children}</div>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-muted">
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    </section>
  );
}

/** Página pública para mandar à banda: só os downloads, sem precisar de conta nem do GitHub. */
export default function Baixar() {
  const [data, setData] = useState<Downloads | null>(null);
  const [failed, setFailed] = useState(false);
  const device = detectDevice(navigator.userAgent);

  useEffect(() => {
    fetchDownloads().then(setData, () => setFailed(true));
  }, []);

  const file = (f: Installer | undefined, label: string, main = false) =>
    data ? (
      <FileLink file={f} label={label} main={main} />
    ) : failed ? (
      <a href={RELEASES_PAGE} className={secondary}>
        Abrir a lista de arquivos
      </a>
    ) : (
      <span className="inline-flex min-h-12 items-center text-sm text-muted">Carregando…</span>
    );

  return (
    <div className="h-full overflow-y-auto">
      <title>Baixar o CifraSync</title>
      <main className="mx-auto max-w-2xl px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-10">
        <header className="mb-6 flex items-center gap-4">
          <img src="/icon.svg" alt="" className="size-14 rounded-xl" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Baixar o CifraSync</h1>
            <p className="text-sm text-muted">
              Cifras e repertórios da banda{data && ` · versão ${data.version}`}
            </p>
          </div>
        </header>

        {failed && (
          <p role="alert" className="mb-4 text-sm text-danger">
            Não foi possível carregar os links agora. Recarregue a página em alguns minutos.
          </p>
        )}

        <div className="flex flex-col gap-4">
          <Card
            icon={Smartphone}
            title="Android"
            mine={device === 'android'}
            steps={[
              'Baixe e abra o arquivo.',
              'Se o celular pedir, permita instalar apps desta fonte.',
              'Toque em Instalar.',
              'Depois disso, o app se atualiza sozinho. Só de vez em quando ele pede para baixar o arquivo de novo.',
            ]}
          >
            {file(data?.android, 'Baixar para Android', true)}
          </Card>
          <Card
            icon={Monitor}
            title="Windows"
            mine={device === 'windows'}
            steps={[
              'Baixe e abra o arquivo.',
              'Se aparecer “O Windows protegeu o computador”, clique em Mais informações e em Executar assim mesmo. O aviso aparece porque o instalador não tem certificado pago.',
            ]}
          >
            {file(data?.windows, 'Baixar para Windows', true)}
          </Card>
          <Card
            icon={Globe}
            title="iPhone, iPad e Mac"
            mine={device === 'ios'}
            steps={[
              'Abra o site no Safari.',
              'Toque em Compartilhar e em Adicionar à Tela de Início (no Mac, Adicionar ao Dock).',
            ]}
          >
            <Link to="/" className={primary}>
              Abrir no navegador
            </Link>
          </Card>
          <Card
            icon={Terminal}
            title="Linux"
            mine={device === 'linux'}
            steps={[
              'Ubuntu, Mint ou Debian: use o .deb.',
              'Outras distribuições: use o .AppImage e marque o arquivo como executável.',
            ]}
          >
            {file(data?.deb, '.deb', true)}
            {data && file(data.appImage, '.AppImage')}
          </Card>
        </div>

        <p className="mt-6 text-center text-sm text-muted">
          Não quer instalar?{' '}
          <Link to="/" className="text-accent underline">
            Use direto no navegador
          </Link>
          .
        </p>
      </main>
    </div>
  );
}
