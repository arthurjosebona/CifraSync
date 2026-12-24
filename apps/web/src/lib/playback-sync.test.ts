import { emptyScore } from '@cifrasync/core';
import { describe, expect, it } from 'vitest';

import { hashFile, ownSyncOf, sharedSyncOf } from './playback-sync';

const song = { ownerId: 'dono' };
const old = emptyScore({ playback: { points: [{ bar: 1, time: 2 }], bpm: 80, file: 'a.mp3' } });

describe('sincronia do playback', () => {
  it('a do grupo vale mais que a gravada na partitura', () => {
    const row = {
      points: [{ bar: 1, time: 5 }],
      bpm: 90,
      fileName: 'b.mp3',
      fileHash: 'x',
      userId: 'colega',
    };
    expect(sharedSyncOf(row, old, song)).toEqual(row);
  });

  it('sem a do grupo, usa a da partitura e atribui ao dono da música', () => {
    expect(sharedSyncOf(undefined, old, song)).toEqual({
      points: [{ bar: 1, time: 2 }],
      bpm: 80,
      fileName: 'a.mp3',
      fileHash: '',
      userId: 'dono',
    });
    expect(sharedSyncOf(undefined, emptyScore(), song)).toBeNull();
  });

  it('o ajuste pessoal só existe se foi feito', () => {
    const audio = { songId: 's', name: 'a.mp3', type: 'audio/mpeg', data: new ArrayBuffer(1) };
    expect(ownSyncOf(audio)).toBeNull();
    expect(ownSyncOf({ ...audio, sync: [{ bar: 1, time: 1 }] })).toEqual({
      points: [{ bar: 1, time: 1 }],
      bpm: null,
    });
  });

  it('o mesmo conteúdo dá a mesma impressão digital', async () => {
    const bytes = (n: number) => new Uint8Array([1, 2, n]).buffer;
    expect(await hashFile(bytes(3))).toBe(await hashFile(bytes(3)));
    expect(await hashFile(bytes(3))).not.toBe(await hashFile(bytes(4)));
  });
});
