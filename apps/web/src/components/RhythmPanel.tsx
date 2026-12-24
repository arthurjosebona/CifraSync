import {
  formatRhythmMarks,
  parseRhythmMarks,
  type ScoreMeasure,
  type TimeSig,
} from '@cifrasync/core';
import type { MixChannels } from '@cifrasync/shared';
import { deleteRhythmMix, saveRhythmMix } from '@cifrasync/sync';
import { ChevronRight, FileUp, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { db } from '../lib/data';
import { GM_KITS, GM_NAMES, voiceName } from '../lib/gm-names';
import { useMyGroups } from '../lib/groups';
import { BASIC_MIXES, channelOf, sameMix, tidyMix, type SongRhythmState } from '../lib/rhythm';
import type { ScorePrefs } from '../lib/score-prefs';
import { useAddSoundFont } from '../lib/soundfont';
import { useImportStyles } from '../lib/style-files';
import { RhythmMarksEditor } from './RhythmMarksEditor';
import { RhythmPicker } from './RhythmPicker';
import { Button, Field, IconButton, Input, Select } from './ui';

function Slider({
  label,
  value,
  disabled = false,
  onChange,
}: {
  label: string;
  value: number;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <input
      type="range"
      aria-label={label}
      min={0}
      max={2}
      step={0.05}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-11 min-w-24 flex-1 accent-(--accent) disabled:opacity-40"
    />
  );
}

/** Ritmo, mix e marcações da música, na tela da partitura. */
export function RhythmPanel({
  rhythm,
  prefs,
  setPrefs,
  inGroup,
  author,
  songTime,
  measure,
  playing,
  audioOn,
  onToggle,
  onUseInsteadOfAudio,
  onMark,
}: {
  rhythm: SongRhythmState;
  prefs: ScorePrefs;
  setPrefs: (p: Partial<ScorePrefs>) => void;
  inGroup: boolean;
  /** Quem mexeu por último no ritmo do grupo. */
  author: string | null;
  songTime: string;
  /** Compasso em que a música está. */
  measure: { index: number; data: ScoreMeasure; time: TimeSig };
  playing: boolean;
  /** O áudio da música está ligado: o ritmo espera. */
  audioOn: boolean;
  onToggle: () => void;
  onUseInsteadOfAudio: () => void;
  /** Ausente para quem não é dono da música. */
  onMark: ((rhythm: string | undefined, measure: number) => void) | undefined;
}) {
  const [tab, setTab] = useState<'mix' | 'compasso'>('mix');
  const [picking, setPicking] = useState(false);
  /** Troca sendo criada: o número do ritmo e o compasso, que não muda se a música andar. */
  const [adding, setAdding] = useState<{ slot: number; measure: typeof measure } | null>(null);
  const { row, mix } = rhythm;
  const missing = useImportStyles();
  const sounds = useAddSoundFont();

  if (rhythm.loading) return null;
  const picker = picking && (
    <RhythmPicker
      files={rhythm.files}
      current={rhythm.style ? rhythm.files.find((f) => f.id === row?.styleId)?.id : undefined}
      time={songTime}
      playing={playing}
      onToggle={onToggle}
      onPick={(f) => void rhythm.chooseStyle(f)}
      onClose={() => setPicking(false)}
    />
  );

  const markSlot = (slot: number | null, m = measure) => {
    const { slot: _old, ...rest } = parseRhythmMarks(m.data.rhythm);
    onMark?.(formatRhythmMarks(slot ? { ...rest, slot } : rest) || undefined, m.index);
  };
  const addPicker = adding && (
    <RhythmPicker
      files={rhythm.files}
      current={
        rhythm.slots.some((s) => s.slot === adding.slot) ? rhythm.fileIdOf(adding.slot) : undefined
      }
      time={`${adding.measure.time.num}/${adding.measure.time.den}`}
      playing={playing}
      onToggle={onToggle}
      onPick={(f) =>
        void rhythm.defineSlot(adding.slot, f).then(() => markSlot(adding.slot, adding.measure))
      }
      onClose={() => setAdding(null)}
    />
  );
  const freeSlot = rhythm.freeSlot;

  return (
    <div className="flex flex-col gap-3 text-sm">
      {picker}
      {addPicker}
      {(inGroup || rhythm.own) && (
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex rounded-lg border border-border p-0.5"
            role="group"
            aria-label="Qual usar"
          >
            {(['group', 'user'] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={rhythm.scope === s}
                disabled={s === 'user' && !row}
                onClick={() => void rhythm.switchTo(s === 'user')}
                className={`min-h-10 rounded-md px-3 disabled:opacity-40 ${rhythm.scope === s ? 'bg-accent text-accent-contrast' : 'text-muted'}`}
              >
                {s === 'group' ? 'Do grupo' : 'Só meu'}
              </button>
            ))}
          </div>
          <span className="min-w-40 flex-1 text-muted">
            {rhythm.scope === 'user'
              ? 'O que você mudar aqui vale só para você.'
              : row
                ? `Vale para todos do grupo.${author ? ` Última mudança: ${author}.` : ''}`
                : 'O grupo ainda não tem um ritmo para esta música.'}
          </span>
          {rhythm.scope === 'user' && inGroup && (
            <Button
              onClick={() => {
                if (
                  !rhythm.group ||
                  confirm('Trocar o ritmo e o mix do grupo pelos seus? Todos passam a usar estes.')
                )
                  void rhythm.sendToGroup();
              }}
            >
              Usar no grupo
            </Button>
          )}
        </div>
      )}

      {rhythm.slots.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Ritmos da música">
          {rhythm.slots.map((s) => (
            <button
              key={s.slot}
              type="button"
              aria-pressed={s.slot === rhythm.slot}
              onClick={() => rhythm.showSlot(s.slot)}
              className={`min-h-11 max-w-full truncate rounded-lg border px-3 ${s.slot === rhythm.slot ? 'border-accent bg-accent text-accent-contrast' : 'border-border hover:bg-surface-2'}`}
            >
              {s.slot}º {s.name ?? 'sem ritmo'}
              {s.missing && ' (falta o arquivo)'}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button className="min-w-0 flex-1" onClick={() => setPicking(true)}>
          <span className="min-w-0 flex-1 truncate text-left">
            {row ? row.styleName : 'Escolher ritmo'}
          </span>
          <ChevronRight className="size-4 shrink-0" aria-hidden />
        </Button>
        {row && rhythm.slot === 1 && (
          <IconButton
            label="Tirar o ritmo desta música"
            onClick={() => {
              if (
                confirm(
                  rhythm.scope === 'user' || !inGroup
                    ? 'Tirar o ritmo desta música?'
                    : 'Tirar o ritmo desta música para todos do grupo?',
                )
              )
                void rhythm.remove();
            }}
          >
            <Trash2 className="size-5" />
          </IconButton>
        )}
      </div>

      {rhythm.missing && row && (
        <div className="flex flex-wrap items-center gap-2" role="status">
          <p className="min-w-48 flex-1 text-danger">
            {missing.message ??
              `O arquivo do ritmo “${row.styleName}” não está neste aparelho. Adicione-o para ouvir o acompanhamento.`}
          </p>
          <Button onClick={() => void missing.addFiles()} disabled={missing.busy}>
            <FileUp className="size-4" aria-hidden />
            Adicionar arquivo
          </Button>
        </div>
      )}

      {rhythm.style && (
        <>
          {audioOn ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-48 flex-1 text-muted">
                O áudio desta música está ligado, por isso o ritmo não toca.
              </p>
              <Button variant="primary" onClick={onUseInsteadOfAudio}>
                Usar o ritmo no lugar
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <label className="flex min-h-11 w-36 shrink-0 items-center gap-3">
                <input
                  type="checkbox"
                  checked={prefs.backing}
                  onChange={(e) => setPrefs({ backing: e.target.checked })}
                  className="size-5 accent-(--accent)"
                />
                Tocar o ritmo
              </label>
              <Slider
                label="Volume do ritmo"
                value={prefs.backingVolume}
                disabled={!prefs.backing}
                onChange={(backingVolume) => setPrefs({ backingVolume })}
              />
            </div>
          )}
          <FineTune offset={rhythm.offset} />
          {!rhythm.font && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-48 flex-1 text-muted">
                {sounds.error ??
                  'Tocando com os sons simples do app. Com um arquivo SoundFont completo (.sf2), fica como no JJazzLab.'}
              </p>
              <Button onClick={() => void sounds.add()} disabled={sounds.busy}>
                <FileUp className="size-4" aria-hidden />
                {sounds.busy ? 'Abrindo…' : 'Adicionar sons'}
              </Button>
            </div>
          )}

          <div className="flex gap-1 border-b border-border" role="tablist">
            {(
              [
                ['mix', 'Mix'],
                ['compasso', `Compasso ${measure.index + 1}`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`min-h-11 border-b-2 px-3 ${tab === id ? 'border-accent font-medium' : 'border-transparent text-muted'}`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'mix' ? (
            <>
              <MixPresets key={row?.styleId} rhythm={rhythm} />
              <ul className="flex flex-col">
                {rhythm.channels.map((c) => {
                  const m = channelOf(mix, c.channel);
                  return (
                    <li key={c.channel} className="flex flex-wrap items-center gap-x-3">
                      <label className="flex min-h-11 w-28 shrink-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={m.on}
                          onChange={(e) =>
                            rhythm.changeChannel(c.channel, { on: e.target.checked })
                          }
                          className="size-5 shrink-0 accent-(--accent)"
                        />
                        {c.name}
                      </label>
                      <Slider
                        label={`Volume: ${c.name}`}
                        value={m.volume}
                        disabled={!m.on}
                        onChange={(volume) => rhythm.changeChannel(c.channel, { volume })}
                      />
                      <Select
                        className="w-48 max-sm:w-full"
                        aria-label={`Instrumento: ${c.name}`}
                        value={m.program ?? ''}
                        disabled={!m.on}
                        onChange={(e) =>
                          rhythm.changeChannel(c.channel, {
                            program: e.target.value === '' ? undefined : Number(e.target.value),
                          })
                        }
                      >
                        <option value="">{voiceName(c.voice)} (do ritmo)</option>
                        {c.voice.drum
                          ? GM_KITS.map((k) => (
                              <option key={k.program} value={k.program}>
                                {k.name}
                              </option>
                            ))
                          : GM_NAMES.map((name, i) => (
                              <option key={name} value={i}>
                                {name}
                              </option>
                            ))}
                      </Select>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <label className="flex items-center gap-2">
                  <span className="text-muted">Trecho principal</span>
                  <Select
                    className="w-20"
                    value={row?.part ?? 'A'}
                    onChange={(e) => void rhythm.setPart(e.target.value as 'A')}
                  >
                    {(['A', 'B', 'C', 'D'] as const)
                      .filter((p) => rhythm.style!.sections[`Main ${p}`])
                      .map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                  </Select>
                </label>
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={row?.autoFill ?? false}
                    onChange={(e) => void rhythm.setAutoFill(e.target.checked)}
                    className="size-5 accent-(--accent)"
                  />
                  Virada antes de cada seção
                </label>
              </div>
            </>
          ) : onMark ? (
            <>
              <p className="text-muted">
                Toque num compasso da partitura para marcá-lo. As marcações ficam na partitura e
                valem para todos que a têm.
              </p>
              <label className="flex flex-wrap items-center gap-2">
                <span className="text-muted">Ritmo daqui em diante</span>
                <Select
                  className="min-w-52 flex-1"
                  value={parseRhythmMarks(measure.data.rhythm).slot ?? ''}
                  onChange={(e) => {
                    if (e.target.value === 'new') {
                      if (freeSlot) setAdding({ slot: freeSlot, measure });
                    } else markSlot(Number(e.target.value) || null);
                  }}
                >
                  <option value="">Segue como está</option>
                  {rhythm.choices.map((c) => (
                    <option key={c.slot} value={c.slot}>
                      {c.slot}º ritmo: {c.name}
                    </option>
                  ))}
                  {freeSlot && <option value="new">Trocar para outro ritmo…</option>}
                </Select>
              </label>
              <RhythmMarksEditor
                key={measure.index}
                value={measure.data.rhythm}
                time={measure.time}
                style={rhythm.styleAtMeasure(measure.index)}
                onChange={(marks) => onMark(marks, measure.index)}
              />
            </>
          ) : (
            <p className="text-muted">
              As marcações dos compassos ficam na partitura: só quem é dono da música pode mudá-las.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Adianta ou atrasa o ritmo; vale na hora, com a música tocando. */
function FineTune({ offset }: { offset: SongRhythmState['offset'] }) {
  const { ms, standard } = offset;
  const text = (v: number) => (v ? `${Math.abs(v)} ms ${v < 0 ? 'antes' : 'depois'}` : 'no tempo');
  return (
    <div
      className="flex flex-wrap items-center gap-2"
      role="group"
      aria-label="Ajuste fino do ritmo"
    >
      <span className="text-muted">Ajuste fino:</span>
      <output className="min-w-24 font-medium">{text(ms)}</output>
      {[-20, -5, 5, 20].map((by) => (
        <Button key={by} onClick={() => offset.nudge(by)}>
          {by > 0 ? `+${by}` : `−${-by}`} ms
        </Button>
      ))}
      {ms !== standard && (
        <>
          <Button onClick={offset.saveAsStandard}>Salvar como padrão</Button>
          <Button onClick={offset.useStandard}>Voltar ao padrão ({text(standard)})</Button>
        </>
      )}
      <span className="w-full text-xs text-muted">
        Ritmo entrando depois? Use “−”. Entrando antes? Use “+”. Fica salvo nesta música, só neste
        aparelho. O padrão vale para os ritmos que você ainda não ajustou.
      </span>
    </div>
  );
}

/** Escolha do mix pronto e o que fazer com o que foi ajustado. */
function MixPresets({ rhythm }: { rhythm: SongRhythmState }) {
  const { row, mix, mixes } = rhythm;
  const groups = useMyGroups()?.active ?? [];
  /** Último mix pronto usado: é o que "Atualizar" troca. */
  const [base, setBase] = useState<string | null>(row?.mixId ?? null);
  const [naming, setNaming] = useState<{ name: string; groupId: string } | null>(null);
  if (!row) return null;

  const chosen = mixes.find((m) => m.id === row.mixId && sameMix(m.channels, mix));
  const basic = BASIC_MIXES.find((b) => sameMix(b.channels, mix));
  const changed = chosen ? undefined : mixes.find((m) => m.id === base);
  const value = chosen ? chosen.id : basic ? `basic:${basic.name}` : 'custom';
  const pick = (v: string) => {
    const ready = mixes.find((m) => m.id === v);
    const simple = BASIC_MIXES.find((b) => `basic:${b.name}` === v);
    setBase(ready?.id ?? null);
    if (ready) void rhythm.chooseMix({ id: ready.id, channels: ready.channels });
    else if (simple) void rhythm.chooseMix({ id: null, channels: simple.channels });
  };
  const store = async (channels: MixChannels) => {
    if (!naming?.name.trim()) return;
    const saved = await saveRhythmMix(db, {
      styleId: row.styleId,
      styleName: row.styleName,
      name: naming.name.trim().slice(0, 60),
      groupId: naming.groupId || null,
      channels: tidyMix(channels),
    });
    setBase(saved.id);
    setNaming(null);
    await rhythm.chooseMix({ id: saved.id, channels: saved.channels });
  };
  const groupName = (id: string | null) =>
    id ? (groups.find((g) => g.group.id === id)?.group.name ?? 'grupo') : 'só meu';

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          className="min-w-40 flex-1"
          aria-label="Mix"
          value={value}
          onChange={(e) => pick(e.target.value)}
        >
          {value === 'custom' && (
            <option value="custom">
              {changed ? `${changed.name} (alterado)` : 'Ajuste desta música'}
            </option>
          )}
          {mixes.length > 0 && (
            <optgroup label={`Mixes de ${row.styleName}`}>
              {mixes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({groupName(m.groupId)})
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Básicos">
            {BASIC_MIXES.map((b) => (
              <option key={b.name} value={`basic:${b.name}`}>
                {b.name}
              </option>
            ))}
          </optgroup>
        </Select>
        {changed && (
          <>
            <IconButton label={`Voltar ao mix ${changed.name}`} onClick={() => pick(changed.id)}>
              <RotateCcw className="size-5" />
            </IconButton>
            <Button
              title="As outras músicas que usam este mix também mudam"
              onClick={() => {
                const { id, styleId, styleName, name, groupId } = changed;
                const channels = tidyMix(mix);
                void saveRhythmMix(db, { id, styleId, styleName, name, groupId, channels }).then(
                  () => rhythm.chooseMix({ id, channels }),
                );
              }}
            >
              Atualizar “{changed.name}”
            </Button>
          </>
        )}
        {!naming && !chosen && (
          <Button onClick={() => setNaming({ name: '', groupId: groups[0]?.group.id ?? '' })}>
            Salvar mix
          </Button>
        )}
        {chosen && (
          <IconButton
            label={`Excluir o mix ${chosen.name}`}
            onClick={() => {
              const who = chosen.groupId ? ' para todos do grupo' : '';
              if (
                confirm(
                  `Excluir o mix “${chosen.name}”${who}? As músicas que o usam continuam tocando igual.`,
                )
              )
                void deleteRhythmMix(db, chosen.id);
            }}
          >
            <Trash2 className="size-5" />
          </IconButton>
        )}
      </div>
      {naming && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void store(mix);
          }}
        >
          <div className="min-w-40 flex-1">
            <Field label="Nome do mix">
              <Input
                autoFocus
                maxLength={60}
                placeholder="Só bateria"
                value={naming.name}
                onChange={(e) => setNaming({ ...naming, name: e.target.value })}
              />
            </Field>
          </div>
          {groups.length > 0 && (
            <Field label="Para quem">
              <Select
                className="w-44"
                value={naming.groupId}
                onChange={(e) => setNaming({ ...naming, groupId: e.target.value })}
              >
                <option value="">Só para mim</option>
                {groups.map((g) => (
                  <option key={g.group.id} value={g.group.id}>
                    {g.group.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Button type="submit" variant="primary" disabled={!naming.name.trim()}>
            Salvar
          </Button>
          <Button onClick={() => setNaming(null)}>Cancelar</Button>
        </form>
      )}
    </div>
  );
}
