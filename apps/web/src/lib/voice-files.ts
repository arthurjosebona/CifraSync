/** Enviar e receber gravações de canto entre parceiros, em arquivo. */
import type { Score } from '@cifrasync/core';
import { getVocalAudio, saveVocalTake, uuidv7, type VocalTake } from '@cifrasync/sync';

import { platform } from '../platform';
import { db } from './data';
import { barsLabel, buildPlan } from './singing';
import { decodeWav, encodeWav, VoiceFileError } from './voice-audio';

const fileName = (s: string) =>
  s
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export async function exportTake(take: VocalTake): Promise<void> {
  const audio = await getVocalAudio(db, take.id);
  if (!audio) throw new VoiceFileError('O áudio desta gravação não está mais no aparelho.');
  const { samples, rate } = decodeWav(audio.data);
  const { songId, title, lineName, passage, seconds, lead } = take;
  const data = encodeWav(samples, rate, { songId, title, lineName, passage, seconds, lead });
  const name = fileName(`Canto - ${title} - ${barsLabel(passage.bars)} - ${lineName}`).slice(
    0,
    120,
  );
  await platform().saveFile(`${name}.wav`, new Blob([data], { type: 'audio/wav' }));
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Pede o arquivo do parceiro e o guarda como guia desta música; null se a pessoa desistir. */
export async function importTake(
  song: { id: string; title: string },
  written: Score,
): Promise<VocalTake | null> {
  const file = await platform().openFile(['.wav']);
  if (!file) return null;
  if (file.size > 200 * 1024 * 1024) throw new VoiceFileError('O arquivo é grande demais.');
  const data = await file.arrayBuffer();
  const { info } = decodeWav(data);
  if (!info)
    throw new VoiceFileError(
      'Este áudio não traz os dados do trecho. Peça a gravação exportada pelo Canto e enviada como documento: ao enviar como áudio, alguns aplicativos a convertem.',
    );
  if (info.songId !== song.id && plain(info.title) !== plain(song.title))
    throw new VoiceFileError(`Esta gravação é de “${info.title}”. Abra essa música para importar.`);
  const plan = buildPlan(written, info.passage);
  if (!plan || Math.abs(plan.seconds - info.seconds) > 0.05)
    throw new VoiceFileError(
      'A partitura deste aparelho está diferente da usada na gravação. Deixem as duas iguais e gravem de novo.',
    );
  const take: VocalTake = {
    id: uuidv7(),
    songId: song.id,
    title: song.title,
    createdAt: new Date().toISOString(),
    kind: 'imported',
    passage: info.passage,
    lineName: info.lineName,
    seconds: info.seconds,
    lead: info.lead,
    size: data.byteLength,
  };
  await saveVocalTake(db, take, { data });
  return take;
}
