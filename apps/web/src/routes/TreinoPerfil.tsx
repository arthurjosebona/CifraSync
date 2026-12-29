import { clearTraining, saveTrainingProfile } from '@cifrasync/sync';
import { FileDown, FileUp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';

import { Page } from '../components/Page';
import { InputFields, noteName } from '../components/singing/parts';
import { ReminderCard } from '../components/training/Reminder';
import { Card, LinkButton } from '../components/training/ui';
import { useTraining } from '../components/training/useTraining';
import { Button, Field, Input, Select } from '../components/ui';
import { db } from '../lib/data';
import { useSingingPrefs } from '../lib/singing-prefs';
import { CONTENT, PARAMS } from '../lib/training/content';
import { TrainingFileError } from '../lib/training/data';
import { hoarseFor } from '../lib/training/health';
import { importTraining, saveTrainingFile } from '../lib/training/files';
import { tonicName } from '../lib/training/tone';

const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MIN_DAYS = PARAMS.diasMinimosPorSemana;

export default function TreinoPerfil() {
  const training = useTraining();
  const [prefs, setPrefs] = useSingingPrefs();
  const [message, setMessage] = useState<string | null>(null);
  if (!training) return null;
  const { profile, voice, home, sessions, today } = training;
  const act = (f: () => Promise<string | null>) => {
    setMessage(null);
    f().then(setMessage, (e: unknown) =>
      setMessage(e instanceof TrainingFileError ? e.message : 'Não deu certo. Tente de novo.'),
    );
  };
  const doctor = profile && hoarseFor(sessions, null, today, profile.clearedOn) > 15;
  return (
    <Page
      title="Perfil do treino"
      actions={
        <Link to="/canto" className="flex min-h-11 items-center text-sm text-accent underline">
          Voltar ao Canto
        </Link>
      }
    >
      <div className="flex flex-col gap-4">
        {profile && (
          <>
            <Card title="Minha voz">
              {voice ? (
                <p>
                  De {noteName(voice.low)} a {noteName(voice.chest)} na voz de peito
                  {voice.head !== undefined && `, até ${noteName(voice.head)} na voz leve`}
                  {voice.break !== undefined && `. Quebra perto de ${noteName(voice.break)}`}.
                </p>
              ) : (
                <p>Sem medidas ainda.</p>
              )}
              <p>
                Tom de casa: <strong>{tonicName(home)}</strong>
              </p>
              <div className="flex flex-wrap gap-2">
                <LinkButton to="/canto/treino/medidas/extensao">Refazer extensão</LinkButton>
                <LinkButton to="/canto/treino/medidas/quebra">Refazer quebra</LinkButton>
                <LinkButton to="/canto/treino/medidas/tom">Mudar o tom de casa</LinkButton>
                <LinkButton to="/canto/treino/medidas/teste">Repetir o teste das 44</LinkButton>
                <LinkButton to="/canto/treino/medidas/condicoes">Quando o erro aparece</LinkButton>
              </div>
            </Card>
            {doctor && (
              <Card title="Rouquidão longa">
                <p>O treino volta depois da liberação de um profissional.</p>
                <Button
                  className="self-start"
                  onClick={() => {
                    if (confirm('Um médico ou fonoaudiólogo liberou você para cantar?'))
                      void saveTrainingProfile(db, { clearedOn: today });
                  }}
                >
                  Fui liberado
                </Button>
              </Card>
            )}
            <ReminderCard days={profile.days} />
            <Card title="Rotina">
              <fieldset>
                <legend className="mb-2 text-sm">
                  Dias de treino, no mínimo {MIN_DAYS} por semana
                </legend>
                <div className="flex flex-wrap gap-2">
                  {DAYS.map((d, i) => {
                    const on = profile.days.includes(i);
                    return (
                      <Button
                        key={d}
                        aria-pressed={on}
                        variant={on ? 'primary' : 'secondary'}
                        disabled={on && profile.days.length <= MIN_DAYS}
                        onClick={() =>
                          void saveTrainingProfile(db, {
                            days: on ? profile.days.filter((x) => x !== i) : [...profile.days, i],
                          })
                        }
                      >
                        {d}
                      </Button>
                    );
                  })}
                </div>
              </fieldset>
              <Field label="Frase aguda da checagem">
                <Input
                  defaultValue={profile.phrase}
                  maxLength={120}
                  onBlur={(e) =>
                    void saveTrainingProfile(db, { phrase: e.currentTarget.value.trim() })
                  }
                />
              </Field>
              <Field label="Frase do fim do treino">
                <Input
                  key={profile.closingPhrase ?? ''}
                  defaultValue={profile.closingPhrase ?? ''}
                  maxLength={120}
                  onBlur={(e) =>
                    void saveTrainingProfile(db, { closingPhrase: e.currentTarget.value.trim() })
                  }
                />
              </Field>
              <Field label="Instrumento">
                <Select
                  value={profile.instrument ?? 'outro'}
                  onChange={(e) =>
                    void saveTrainingProfile(db, {
                      instrument: e.target.value as 'acordeon' | 'violao' | 'outro',
                    })
                  }
                >
                  <option value="acordeon">Acordeon</option>
                  <option value="violao">Violão</option>
                  <option value="outro">Outro ou nenhum</option>
                </Select>
              </Field>
              <Field label="Aquecimento">
                <Select
                  value={profile.warmup}
                  onChange={(e) => void saveTrainingProfile(db, { warmup: e.target.value })}
                >
                  {CONTENT.aquecimentos.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nome}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex flex-wrap gap-3">
                <InputFields prefs={prefs} setPrefs={setPrefs} inputs={[]} />
              </div>
              {profile.hiddenVideos.length > 0 && (
                <Button
                  className="self-start"
                  onClick={() => void saveTrainingProfile(db, { hiddenVideos: [] })}
                >
                  Mostrar de novo os vídeos que não ajudaram
                </Button>
              )}
            </Card>
          </>
        )}
        <Card title="Meus dados">
          <p className="text-sm text-muted">
            Com a conta ligada, medidas, testes, sessões e o treino de escuta vão para os seus
            outros aparelhos, inclusive a checagem de saúde. Só você vê: nem o grupo nem o parceiro
            recebem. As gravações ficam só neste aparelho e não entram no arquivo exportado.
          </p>
          {message && <p role="status">{message}</p>}
          <div className="flex flex-wrap gap-2">
            {profile && (
              <Button onClick={() => act(() => saveTrainingFile().then(() => null))}>
                <FileDown className="size-4" aria-hidden />
                Exportar
              </Button>
            )}
            <Button
              onClick={() =>
                act(() => importTraining().then((n) => (n === null ? null : 'Dados importados.')))
              }
            >
              <FileUp className="size-4" aria-hidden />
              Importar
            </Button>
            {profile && (
              <Button
                variant="danger"
                onClick={() => {
                  if (
                    confirm(
                      'Apagar todos os dados do treino, com medidas, histórico e as gravações do treino feitas neste aparelho? Eles somem também da conta e dos seus outros aparelhos. Não dá para desfazer.',
                    )
                  )
                    act(() => clearTraining(db).then(() => 'Dados do treino apagados.'));
                }}
              >
                <Trash2 className="size-4" aria-hidden />
                Apagar meus dados de treino
              </Button>
            )}
          </div>
        </Card>
      </div>
    </Page>
  );
}
