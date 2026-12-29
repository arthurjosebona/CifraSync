import { addListeningEvent } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router';

import { Page } from '../components/Page';
import { Card } from '../components/training/ui';
import { useEarPrefs, useListening } from '../components/training/useListening';
import { useToday, useTraining } from '../components/training/useTraining';
import { Button, Field, Select, Textarea } from '../components/ui';
import { db } from '../lib/data';
import type { EarGroup, EarModuleId } from '../lib/training/content';
import { addDays, dayLabel } from '../lib/training/days';
import {
  describeLevel,
  distanceText,
  EAR,
  EAR_GROUPS,
  earModule,
  REGIONS,
  unlocked,
  type EarState,
  type Region,
} from '../lib/training/ear';
import { earPlayer } from '../lib/training/ear-audio';
import {
  earTestDue,
  readEarText,
  suggestFromVoice,
  type EarPrefs,
} from '../lib/training/ear-progress';
import { savedEarTest } from '../lib/training/ear-test';

const FET = 'https://play.google.com/store/apps/details?id=com.kaizen9.fet.android';
const RUN = '/canto/escuta/treino';

export default function Escuta() {
  const listening = useListening();
  const training = useTraining();
  const today = useToday();
  const [prefs, setPrefs] = useEarPrefs();
  const half = useLiveQuery(() => savedEarTest(db, today), [today]);
  if (!listening) return null;
  const { state } = listening;
  const hint = training && suggestFromVoice(training.sessions, training.today);
  const start = 'inline-flex items-center justify-center rounded-lg px-4 text-center font-medium';
  const soft = `${start} min-h-14 border border-border bg-surface text-sm hover:bg-surface-2`;
  // o toque daqui libera o som da tela seguinte
  const unlock = () => void earPlayer.unlock();
  return (
    <Page
      title="Treino de escuta"
      actions={
        <Link to="/canto" className="flex min-h-11 items-center text-sm text-accent underline">
          Voltar ao Canto
        </Link>
      }
    >
      <div className="flex flex-col gap-4">
        <Card>
          <p>
            Aprenda a ouvir o que a voz fez. Só com fone, sem cantar. A dificuldade se ajusta ao seu
            acerto.
          </p>
          <Link
            to={`${RUN}?modo=sessao`}
            onClick={unlock}
            className={`${start} min-h-14 bg-accent text-base text-accent-contrast hover:opacity-90`}
          >
            Treinar agora, uns 6 minutos
          </Link>
          <div className="grid grid-cols-2 gap-2">
            <Link to={`${RUN}?modo=teste`} onClick={unlock} className={soft}>
              {half ? 'Continuar a medida' : 'Medir meu ouvido'}
            </Link>
            <Link to={`${RUN}?modo=ouvir`} onClick={unlock} className={soft}>
              Só ouvir, sem tocar na tela
            </Link>
          </div>
          {state.testes.length > 0 && earTestDue(state, today) && (
            <p className="text-sm text-muted">
              A última medida tem mais de uma semana. Repita com o mesmo fone.
            </p>
          )}
        </Card>

        {hint && (
          <Card title="Pelo que o canto mostrou">
            <p>{hint.why}</p>
            <Link to={`${RUN}?modo=livre&modulo=${hint.id}`} onClick={unlock} className={soft}>
              Treinar “{earModule(hint.id).nome}”
            </Link>
          </Card>
        )}

        <Modules state={state} onOpen={unlock} />
        <Progress state={state} today={today} />
        <Sound prefs={prefs} setPrefs={setPrefs} />
        <Help />
        <Transfer state={state} prefs={prefs} setPrefs={setPrefs} today={today} />
      </div>
    </Page>
  );
}

function Modules({ state, onOpen }: { state: EarState; onOpen: () => void }) {
  const free = unlocked(state);
  const status = (id: EarModuleId) => {
    const m = state.mods[id];
    return m.n ? describeLevel(id, m.i) : free.includes(id) ? 'Começar' : 'Mais adiante';
  };
  return (
    <Card title="Treinar uma coisa só">
      <p className="text-sm text-muted">
        O treino do dia escolhe por você. Aqui você abre o que quiser.
      </p>
      {(Object.keys(EAR_GROUPS) as EarGroup[]).map((g) => (
        <section key={g}>
          <h3 className="mb-1 font-medium">{EAR_GROUPS[g]}</h3>
          <ul className="divide-y divide-border">
            {EAR.modulos
              .filter((m) => m.grupo === g)
              .map((m) => (
                <li key={m.id}>
                  <Link
                    to={`${RUN}?modo=livre&modulo=${m.id}`}
                    onClick={onOpen}
                    className="flex min-h-14 flex-col gap-1 py-2 hover:bg-surface-2"
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-medium">{m.nome}</span>
                      <span className="shrink-0 text-right text-sm text-accent">
                        {status(m.id)}
                      </span>
                    </span>
                    <span className="text-sm text-muted">{m.treina}</span>
                    <span className="block h-1 rounded bg-surface-2" aria-hidden>
                      <span
                        className="block h-full rounded bg-accent"
                        style={{
                          width: state.mods[m.id].n
                            ? `${(100 * (state.mods[m.id].i + 1)) / m.niveis.length}%`
                            : 0,
                        }}
                      />
                    </span>
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </Card>
  );
}

function Progress({ state, today }: { state: EarState; today: string }) {
  const days = Array.from({ length: 14 }, (_, i) => state.dias[addDays(today, i - 13)]?.n ?? 0);
  const top = Math.max(30, ...days);
  const trained = days.filter(Boolean).length;
  return (
    <Card title="Seu progresso">
      <p>
        {trained
          ? `Você treinou em ${trained} dos últimos 14 dias.`
          : 'Nenhum treino nos últimos 14 dias. Comece medindo o ouvido: leva de 3 a 4 minutos.'}
      </p>
      <div
        className="flex h-16 items-end gap-1"
        role="img"
        aria-label={`Perguntas por dia, nos últimos 14 dias: ${days.join(', ')}`}
      >
        {days.map((n, i) => (
          <span
            key={i}
            className={`min-h-1 flex-1 rounded-t ${n ? 'bg-accent' : 'bg-surface-2'}`}
            style={{ height: `${(100 * n) / top}%` }}
          />
        ))}
      </div>
      {state.testes.length > 0 && (
        <div>
          <h3 className="font-medium">Menor distância em que você percebe a direção</h3>
          <ul className="divide-y divide-border text-sm">
            {state.testes
              .slice(-6)
              .reverse()
              .map((t, i) => (
                <li key={i} className="flex justify-between gap-3 py-2">
                  <span>{dayLabel(t.data)}</span>
                  <strong>{distanceText(t.cents)}</strong>
                </li>
              ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function Sound({ prefs, setPrefs }: { prefs: EarPrefs; setPrefs: (p: Partial<EarPrefs>) => void }) {
  return (
    <Card title="Som">
      <Field label="Região das notas">
        <Select
          value={prefs.region}
          onChange={(e) => setPrefs({ region: e.target.value as Region })}
        >
          {Object.entries(REGIONS).map(([id, r]) => (
            <option key={id} value={id}>
              {r.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Timbre">
        <Select
          value={prefs.timbre}
          onChange={(e) => setPrefs({ timbre: e.target.value as EarPrefs['timbre'] })}
        >
          <option value="varia">Vai variando</option>
          <option value="piano">Piano</option>
          <option value="flauta">Flauta</option>
          <option value="voz">Voz</option>
        </Select>
      </Field>
      <Field label="Volume">
        <input
          type="range"
          min={10}
          max={100}
          value={prefs.volume}
          onChange={(e) => setPrefs({ volume: Number(e.target.value) })}
          onPointerUp={(e) =>
            earPlayer.play(
              [{ m: REGIONS[prefs.region].center, t: 0, d: 0.6 }],
              'piano',
              Number(e.currentTarget.value),
            )
          }
          className="h-11 w-full accent-(--accent)"
        />
      </Field>
    </Card>
  );
}

function Help() {
  const item = 'cursor-pointer font-medium min-h-11 flex items-center';
  const list = 'flex list-disc flex-col gap-2 pb-3 pl-5 text-sm';
  return (
    <Card title="Como usar">
      <div className="divide-y divide-border">
        <details open>
          <summary className={item}>Quanto e quando</summary>
          <ul className={list}>
            <li>
              Um treino por dia, de 5 a 8 minutos. Vários dias curtos valem mais que um longo.
            </li>
            <li>Meça o ouvido hoje e repita uma vez por semana, com o mesmo fone.</li>
            <li>Volume baixo e confortável. Se cansar, pare.</li>
            <li>
              Para reconhecer os graus do tom, use o{' '}
              <a href={FET} target="_blank" rel="noreferrer" className="text-accent underline">
                Functional Ear Trainer
              </a>
              . Aqui não repetimos isso.
            </li>
          </ul>
        </details>
        <details>
          <summary className={item}>Como responder</summary>
          <ul className={list}>
            <li>Ouça até o fim, lembre do som em silêncio e só então responda.</li>
            <li>
              Na dúvida, responda mesmo assim. O treino mantém você acertando perto de 7 em cada 10.
            </li>
            <li>Quando errar, ouça de novo olhando o desenho e procure o que escapou.</li>
          </ul>
        </details>
        <details>
          <summary className={item}>O que isso muda no seu canto</summary>
          <p className="pb-3 text-sm">
            Ajuda a perceber que saiu alto ou baixo e para que lado corrigir. Sozinho, não garante
            cantar afinado: em um estudo, treinar só o ouvido melhorou a percepção e não o canto.
          </p>
        </details>
      </div>
    </Card>
  );
}

function Transfer({
  state,
  prefs,
  setPrefs,
  today,
}: {
  state: EarState;
  prefs: EarPrefs;
  setPrefs: (p: Partial<EarPrefs>) => void;
  today: string;
}) {
  const [text, setText] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const copy = async () => {
    const mine = JSON.stringify({
      ...state,
      cfg: { reg: prefs.region, tim: prefs.timbre, vol: prefs.volume },
    });
    try {
      await navigator.clipboard.writeText(mine);
      setMessage('Copiado.');
    } catch {
      setText(mine);
      setMessage('Selecione o texto e copie.');
    }
  };
  const paste = async () => {
    const read = readEarText(text);
    if (!read) return setMessage('Este texto não é um progresso válido. Nada mudou.');
    try {
      await addListeningEvent(db, today, { t: 'progresso', estado: read.state });
    } catch {
      return setMessage('Não deu para guardar. Veja se há espaço no aparelho.');
    }
    if (read.prefs) setPrefs(read.prefs);
    setText('');
    setMessage('Progresso somado ao que já havia aqui.');
  };
  return (
    <Card title="Levar o progresso">
      <p className="text-sm text-muted">
        Com a conta ligada, o progresso já vai para os seus aparelhos, e só você vê. Se você usava a
        página avulsa do treino de ouvido, copie o texto de lá e cole aqui.
      </p>
      <Textarea
        aria-label="Texto do progresso"
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => void copy()}>Copiar o meu</Button>
        <Button disabled={!text.trim()} onClick={() => void paste()}>
          Usar o que colei
        </Button>
      </div>
      {message && <p role="status">{message}</p>}
    </Card>
  );
}
