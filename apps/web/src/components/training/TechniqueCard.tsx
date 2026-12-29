import { saveTrainingProfile, type TrainingProfile } from '@cifrasync/sync';
import { ExternalLink, Play, X } from 'lucide-react';
import { useState } from 'react';

import { db } from '../../lib/data';
import { getVideo, type Technique, type Video } from '../../lib/training/content';
import { clock } from '../../lib/training/text';
import { youtubeId } from '../../lib/training/youtube';
import { Button, Input } from '../ui';
import { LinkButton, Steps } from './ui';

const LANGUAGE: Record<string, string> = { pt: 'português', en: 'inglês' };
const isEnglish = (v: Video) => /^(en|ingl)/i.test(v.idioma);

/** Ficha da técnica. O texto basta sozinho; o vídeo só carrega depois do toque. */
export function TechniqueCard({
  technique: t,
  profile,
  practice,
}: {
  technique: Technique;
  profile: TrainingProfile | undefined;
  /** Exercício para praticar agora, quando dá. */
  practice?: string | undefined;
}) {
  const hidden = profile?.hiddenVideos ?? [];
  const links = profile?.links ?? [];
  const videos = t.videos.flatMap((id) => getVideo(id) ?? []).filter((v) => !hidden.includes(v.id));
  const own = links.filter((l) => l.technique === t.id);
  return (
    <div className="flex flex-col gap-3">
      <p>{t.paraQue}</p>
      <Steps items={t.passos} />
      <p>
        <strong>Certo:</strong> {t.certo}
      </p>
      <p>
        <strong>Erro comum:</strong> {t.erro}
      </p>
      <p>
        <strong>Leve para o canto:</strong> {t.aplicar}
      </p>
      <p className="text-sm text-muted">O que se sabe: {t.base}</p>
      {practice && (
        <div>
          <LinkButton to={`/canto/treino/extra/praticar?item=${practice}`} primary>
            Praticar agora
          </LinkButton>
        </div>
      )}
      {videos.map((v) => (
        <VideoCard
          key={v.id}
          video={v}
          onHide={() => void saveTrainingProfile(db, { hiddenVideos: [...hidden, v.id] })}
        />
      ))}
      {own.map((l) => (
        <OwnLink
          key={l.url}
          url={l.url}
          title={l.title}
          onRemove={() => void saveTrainingProfile(db, { links: links.filter((x) => x !== l) })}
        />
      ))}
      <AddLink
        onAdd={(url, title) =>
          void saveTrainingProfile(db, { links: [...links, { technique: t.id, url, title }] })
        }
      />
    </div>
  );
}

function VideoCard({ video: v, onHide }: { video: Video; onHide: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <div>
        <strong>{v.titulo}</strong>
        <p className="text-muted">
          {v.canal} · {clock(v.duracao)} · {LANGUAGE[v.idioma] ?? v.idioma}
        </p>
      </div>
      <p>O que ver: {v.veja}</p>
      {v.ressalva && <p className="text-muted">Atenção: {v.ressalva}</p>}
      {isEnglish(v) && (
        <p className="text-muted">
          Para entender: ligue as legendas e, na engrenagem do vídeo, escolha traduzir para
          português.
        </p>
      )}
      {open && <Embed id={v.id} start={v.inicio} title={v.titulo} />}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setOpen(!open)}>
          {open ? <X className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
          {open ? 'Fechar o vídeo' : 'Ver aqui'}
        </Button>
        <OpenLink url={`https://www.youtube.com/watch?v=${v.id}&t=${v.inicio}s`} />
        <Button variant="ghost" onClick={onHide}>
          Não ajudou
        </Button>
      </div>
    </div>
  );
}

const OpenLink = ({ url }: { url: string }) => (
  <a
    href={url}
    target="_blank"
    rel="noreferrer"
    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-4 font-medium hover:bg-surface-2"
  >
    <ExternalLink className="size-4" aria-hidden />
    Abrir no YouTube
  </a>
);

const Embed = ({ id, start, title }: { id: string; start: number; title: string }) => (
  <iframe
    className="aspect-video w-full rounded-lg border-0"
    src={`https://www.youtube-nocookie.com/embed/${id}?start=${start}`}
    title={title}
    allow="encrypted-media; fullscreen; picture-in-picture"
    referrerPolicy="strict-origin-when-cross-origin"
    allowFullScreen
  />
);

function OwnLink({ url, title, onRemove }: { url: string; title: string; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const id = youtubeId(url)!;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <strong>{title || 'Meu vídeo'}</strong>
      {open && <Embed id={id} start={0} title={title || 'Meu vídeo'} />}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setOpen(!open)}>{open ? 'Fechar o vídeo' : 'Ver aqui'}</Button>
        <OpenLink url={`https://www.youtube.com/watch?v=${id}`} />
        <Button variant="ghost" onClick={onRemove}>
          Tirar
        </Button>
      </div>
    </div>
  );
}

function AddLink({ onAdd }: { onAdd: (url: string, title: string) => void }) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [bad, setBad] = useState(false);
  return (
    <details className="text-sm">
      <summary className="min-h-11 cursor-pointer py-2.5">Adicionar um vídeo meu</summary>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!youtubeId(url)) return setBad(true);
          onAdd(url.trim(), title.trim());
          setUrl('');
          setTitle('');
          setBad(false);
        }}
      >
        <Input
          aria-label="Link do YouTube"
          placeholder="Link do YouTube"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <Input
          aria-label="Nome do vídeo"
          placeholder="Nome, se quiser"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        {bad && (
          <p role="alert" className="text-danger">
            Não reconheci este link do YouTube.
          </p>
        )}
        <Button type="submit" className="self-start">
          Guardar
        </Button>
      </form>
    </details>
  );
}
