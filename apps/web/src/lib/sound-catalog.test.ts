import type { SoundFont } from '@cifrasync/sync';
import { BasicSoundBank, SoundBankLoader } from 'spessasynth_core';
import { describe, expect, it } from 'vitest';

import { chooseSound, groupSounds, isGeneralMidi } from './sound-catalog';
import { extractSound, findSound, readSoundFont, SoundFontError } from './soundfont';

const gm: SoundFont = {
  id: 'gm',
  name: 'Pacote.sf2',
  size: 1,
  presets: [
    ...Array.from({ length: 128 }, (_, i) => ({ key: `0:0:${i}`, name: `Preset ${i}` })),
    { key: '8:0:21', name: 'Italian Accordion' },
  ],
};
const small: SoundFont = {
  id: 'p',
  name: 'Sanfona.sf2',
  size: 1,
  presets: [{ key: '0:0:0', name: 'Scandalli' }],
};

describe('catálogo de sons', () => {
  it('acha pelo nome em português, sem acento, inclusive as variações', () => {
    const [g, ...rest] = groupSounds(gm, 'sanfona');
    expect(rest).toEqual([]);
    expect(g!.sounds.map((s) => s.label)).toEqual(['Acordeon (sanfona)', 'Italian Accordion']);
    expect(groupSounds(gm, 'orgao igreja')[0]!.sounds[0]!.key).toBe('0:0:19');
    expect(groupSounds(gm).length).toBe(16);
    expect(groupSounds(gm).flatMap((x) => x.sounds)).toHaveLength(129);
  });

  it('arquivo de poucos sons mostra os nomes dele', () => {
    expect(isGeneralMidi(small)).toBe(false);
    expect(groupSounds(small)[0]!.sounds).toEqual([{ key: '0:0:0', label: 'Scandalli' }]);
    const option = groupSounds(small)[0]!.sounds[0]!;
    expect(chooseSound(small, option, 'organ')).toEqual({
      instrument: 'organ',
      sound: { file: 'p', fileName: 'Sanfona.sf2', preset: '0:0:0', name: 'Scandalli' },
    });
  });

  it('a reserva é o som do app mais parecido', () => {
    const violin = groupSounds(gm, 'violino')[0]!.sounds[0]!;
    expect(chooseSound(gm, violin, 'piano').instrument).toBe('strings');
  });
});

describe('arquivo SoundFont', () => {
  it('lê os sons e separa um deles', async () => {
    const data = BasicSoundBank.getSampleSoundBankFile();
    const font = await readSoundFont('teste.sf2', data);
    expect(font.presets).toEqual([{ key: '0:0:0', name: 'Saw Wave' }]);
    expect(font.id).toMatch(/^[0-9a-f]{32}$/);
    expect((await readSoundFont('outro nome.sf2', data)).id).toBe(font.id);

    const bank = SoundBankLoader.fromArrayBuffer(data);
    const one = SoundBankLoader.fromArrayBuffer(await extractSound(bank, '0:0:0'));
    expect(one.presets.map((p) => p.name)).toEqual(['Saw Wave']);
    await expect(extractSound(bank, '0:0:5')).rejects.toThrow(SoundFontError);
  });

  it('recusa o que não é SoundFont', async () => {
    await expect(readSoundFont('x.sf2', new ArrayBuffer(64))).rejects.toThrow(/não é um SoundFont/);
  });

  it('acha o arquivo pelo conteúdo ou, se for outra versão, pelo nome', () => {
    const sound = { file: 'gm', fileName: 'x.sf2', preset: '0:0:3', name: '' };
    expect(findSound(sound, [small, gm])).toBe(gm);
    expect(findSound({ ...sound, file: 'antigo' }, [gm])).toBeNull();
    expect(findSound({ ...sound, file: 'antigo', fileName: 'PACOTE.sf2' }, [gm])).toBe(gm);
    expect(
      findSound({ ...sound, file: 'antigo', fileName: 'Pacote.sf2', preset: '9:0:3' }, [gm]),
    ).toBeNull();
  });
});
