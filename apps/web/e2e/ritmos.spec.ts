import { expect, test, type Page } from '@playwright/test';

import { BasicSoundBank, SoundBankLoader } from 'spessasynth_core';

import { buildStyleFile, sampleStyle } from '../../../packages/core/src/style.fixture';

const SCORE = {
  format: 'cifrasync-score',
  version: 1,
  title: 'Guarânia de teste',
  key: 'G',
  time: '4/4',
  bpm: 120,
  parts: [{ id: 'melodia', name: 'Melodia', clef: 'treble', instrument: 'piano' }],
  measures: [
    { section: 'Estrofe', chords: 'G@1 D7@3', notes: { melodia: 'G4/1' } },
    { chords: 'C@1', notes: { melodia: 'E4/1' } },
    { chords: 'G@1', notes: { melodia: 'D4/1' } },
  ],
};

async function importScore(page: Page, title = SCORE.title, changes: object = {}) {
  const score = { ...SCORE, title, ...changes };
  await page.goto('/importar');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Escolher arquivos' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'teste.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(score)),
  });
  await page.waitForURL(/\/musicas\/[0-9a-f-]+$/);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(page.locator('.score-sheet .vf-stavenote')).toHaveCount(score.measures.length);
}

const panel = (page: Page) => page.getByRole('region', { name: 'Acompanhamento' });

async function addStyle(page: Page, name = 'Guarania.sty') {
  await page.getByRole('button', { name: 'Ritmo', exact: true }).click();
  await panel(page).getByRole('button', { name: 'Escolher ritmo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Escolher ritmo' });
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Adicionar arquivos' }).click();
  await (
    await chooser
  ).setFiles([
    { name, mimeType: 'application/octet-stream', buffer: Buffer.from(sampleStyle()) },
    { name: 'ruim.sty', mimeType: 'application/octet-stream', buffer: Buffer.from('nada') },
  ]);
  await expect(
    dialog.getByText('Adicionado: 1 ritmo. Não foi possível ler ruim.sty'),
  ).toBeVisible();
  await dialog.getByRole('button', { name: /^Guarania/ }).click();
  await dialog.getByRole('button', { name: 'Pronto' }).click();
}

test('escolhe o ritmo, ajusta o mix, salva como pronto e reabre igual', async ({ page }) => {
  await importScore(page);
  await addStyle(page);
  const p = panel(page);
  await expect(p.getByRole('button', { name: 'Guarania' })).toBeVisible();

  // básico: só bateria
  const mix = p.getByRole('combobox', { name: 'Mix' });
  await mix.selectOption({ label: 'Só bateria' });
  await expect(p.getByRole('checkbox', { name: 'Baixo' })).not.toBeChecked();
  await expect(p.getByRole('checkbox', { name: 'Bateria' })).toBeChecked();

  // ajuste próprio vira um mix pronto
  await p.getByRole('checkbox', { name: 'Baixo' }).check();
  await expect(mix.locator('option:checked')).toHaveText('Bateria e baixo');
  await p.getByRole('combobox', { name: 'Instrumento: Baixo' }).selectOption({ label: 'Tuba' });
  await expect(mix).toHaveValue('custom');
  await p.getByRole('button', { name: 'Salvar mix' }).click();
  await p.getByLabel('Nome do mix').fill('Bandinha');
  await p.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(mix.locator('option:checked')).toHaveText('Bandinha (só meu)');

  // mexer nele oferece atualizar ou voltar
  await p.getByRole('checkbox', { name: 'Bateria' }).uncheck();
  await expect(mix.locator('option:checked')).toHaveText('Bandinha (alterado)');
  await p.getByRole('button', { name: 'Voltar ao mix Bandinha' }).click();
  await expect(p.getByRole('checkbox', { name: 'Bateria' })).toBeChecked();

  await page.waitForTimeout(600);
  await page.reload();
  await page.getByRole('button', { name: 'Ritmo', exact: true }).click();
  await expect(mix.locator('option:checked')).toHaveText('Bandinha (só meu)');
  await expect(p.getByRole('combobox', { name: 'Instrumento: Baixo' })).toHaveValue('58');
});

test('toca o acompanhamento junto e aceita trocas com a música tocando', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // conta as fontes de som agendadas, com o som da partitura desligado
  await page.addInitScript(() => {
    const w = window as unknown as { sounds: number };
    w.sounds = 0;
    for (const proto of [OscillatorNode.prototype, AudioBufferSourceNode.prototype]) {
      const start = proto.start;
      proto.start = function (this: AudioScheduledSourceNode, ...a: [number?]) {
        w.sounds += 1;
        return start.apply(this, a);
      };
    }
  });
  const sounds = () => page.evaluate(() => (window as unknown as { sounds: number }).sounds);
  await importScore(page);
  await page.getByRole('button', { name: 'Som da partitura' }).click();
  await addStyle(page);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect.poll(sounds).toBeGreaterThan(3);
  await panel(page).getByRole('combobox', { name: 'Mix' }).selectOption({ label: 'Só baixo' });
  await page.getByRole('button', { name: 'Aumentar BPM' }).click();
  const before = await sounds();
  await expect.poll(sounds).toBeGreaterThan(before);
  await page.getByRole('button', { name: 'Pausar', exact: true }).click();
  expect(errors).toEqual([]);
});

test('marca virada, ataque com prato e final nos compassos, e mostra na partitura', async ({
  page,
}) => {
  await importScore(page);
  await addStyle(page);
  const p = panel(page);
  await p.getByRole('tab', { name: 'Compasso 1' }).click();
  await p.getByRole('button', { name: 'Virada' }).click();
  await expect(page.locator('.score-sheet').getByText('Virada')).toBeVisible();
  await p.getByRole('button', { name: 'Tempo 3' }).click();
  await p.getByRole('button', { name: 'Ataque com prato' }).click();
  await expect(p.getByText('Virada · Ataque+prato 3')).toBeVisible();

  await page.keyboard.press('ArrowRight');
  await expect(p.getByRole('tab', { name: 'Compasso 2' })).toBeVisible();
  await p.getByRole('button', { name: 'Manter', exact: true }).click();
  await expect(page.locator('.score-sheet').getByText('Manter')).toBeVisible();
  await page.reload();
  await expect(page.locator('.score-sheet').getByText('Virada · Ataque+prato 3')).toBeVisible();
  await expect(page.locator('.score-sheet').getByText('Manter')).toBeVisible();
});

test('separa o ritmo só meu do que é da música, e avisa quando falta o arquivo', async ({
  page,
}) => {
  await importScore(page);
  await addStyle(page);
  await page.goto('/configuracoes');
  await page.getByText('1 ritmo neste aparelho').click();
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Remover Guarania' }).click();
  await expect(page.getByText('1 ritmo neste aparelho')).toHaveCount(0);
  await page.goBack();
  await page.getByRole('button', { name: 'Ritmo', exact: true }).click();
  await expect(panel(page).getByText('O arquivo do ritmo “Guarania” não está')).toBeVisible();
});

test('no grupo: usa o ritmo do colega, cria o individual e volta ao do grupo', async ({ page }) => {
  await importScore(page);
  await addStyle(page);
  // a música passa a ser de um colega, num repertório do grupo, com o ritmo escolhido por ele
  await page.evaluate(async () => {
    const open = indexedDB.open('cifrasync');
    const idb = await new Promise<IDBDatabase>((ok, fail) => {
      open.onsuccess = () => ok(open.result);
      open.onerror = () => fail(open.error);
    });
    const tables = ['songs', 'setlistItems', 'groupSetlists', 'profiles', 'songRhythms'];
    const tx = idb.transaction(tables, 'readwrite');
    const row = { version: 1, seq: 1, deleted: false, updatedAt: '', updatedByDevice: '' };
    for (const [table, patch] of [
      ['songs', { ownerId: 'colega' }],
      ['songRhythms', { userId: 'colega' }],
    ] as const) {
      const store = tx.objectStore(table);
      const all = store.getAll();
      all.onsuccess = () => {
        for (const r of all.result) {
          store.put({ ...r, ...patch });
          if (table === 'songs')
            tx.objectStore('setlistItems').put({
              ...row,
              id: 'i1',
              setlistId: 'r1',
              kind: 'song',
              songId: r.id,
              position: 'a0',
            });
        }
      };
    }
    tx.objectStore('groupSetlists').put({ ...row, id: 'gs', groupId: 'g', setlistId: 'r1' });
    tx.objectStore('profiles').put({ id: 'colega', username: 'joao', name: 'João' });
    await new Promise<void>((ok, fail) => {
      tx.oncomplete = () => ok();
      tx.onerror = () => fail(tx.error);
    });
    idb.close();
  });
  await page.reload();
  await page.getByRole('button', { name: 'Ritmo', exact: true }).click();
  const p = panel(page);
  const mix = p.getByRole('combobox', { name: 'Mix' });
  await expect(p.getByText('Última mudança: João')).toBeVisible();
  await expect(mix).toHaveValue('basic:Completo');
  // as marcações são de quem é dono da música
  await p.getByRole('tab', { name: 'Compasso 1' }).click();
  await expect(p.getByText('só quem é dono da música')).toBeVisible();
  await p.getByRole('tab', { name: 'Mix' }).click();

  await p.getByRole('button', { name: 'Só meu' }).click();
  await expect(p.getByText('vale só para você')).toBeVisible();
  await mix.selectOption({ label: 'Só baixo' });
  await p.getByRole('button', { name: 'Do grupo' }).click();
  await expect(mix).toHaveValue('basic:Completo');
  await p.getByRole('button', { name: 'Só meu' }).click();
  await expect(mix).toHaveValue('basic:Só baixo');

  page.on('dialog', (d) => void d.accept());
  await p.getByRole('button', { name: 'Usar no grupo' }).click();
  await expect(p.getByText('Última mudança: você')).toBeVisible();
  await expect(mix).toHaveValue('basic:Só baixo');
});

/** Ritmo que usa os oito canais, com um piano em cada um que não é bateria. */
function fullStyle(): Uint8Array {
  const all = [8, 9, 10, 11, 12, 13, 14, 15];
  const notes = all.flatMap((ch) =>
    [0, 1, 2, 3].map((at) => ({ ch, at, dur: 0.9, midi: ch < 10 ? 38 : 60 })),
  );
  return buildStyleFile({
    voices: Object.fromEntries(all.map((ch) => [ch, ch < 10 ? [127, 0] : [0, 0]])),
    channels: all.map((ch) => ({
      src: ch,
      dst: ch,
      name: `C${ch}`,
      ntr: ch < 10 ? 1 : 0,
      ntt: ch < 10 ? 0 : 1,
    })),
    sections: [{ name: 'Main A', beats: 4, notes }],
  });
}

/** Arquivo de sons mínimo: um piano e uma bateria. */
async function pianoAndKit(): Promise<Buffer> {
  const bank = new BasicSoundBank('sf2');
  for (const drum of [false, true]) {
    const sample = SoundBankLoader.fromArrayBuffer(await BasicSoundBank.getSampleSoundBankFile());
    sample.presets[0]!.name = drum ? 'Kit' : 'Piano';
    sample.presets[0]!.isGMGSDrum = drum;
    bank.addCompletePresets(sample.presets);
  }
  return Buffer.from(await bank.writeSF3());
}

test('ritmo com oito instrumentos de arquivo toca e não trava a tela', async ({ page }) => {
  await page.goto('/');
  test.skip(!(await page.evaluate(() => 'AudioContext' in window)), 'navegador sem Web Audio');
  await importScore(page);
  await page.getByRole('button', { name: 'Ritmo', exact: true }).click();
  await panel(page).getByRole('button', { name: 'Escolher ritmo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Escolher ritmo' });
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Adicionar arquivos' }).click();
  await (
    await chooser
  ).setFiles([
    { name: 'Cheio.sty', mimeType: 'application/octet-stream', buffer: Buffer.from(fullStyle()) },
    { name: 'sons.sf2', mimeType: 'application/octet-stream', buffer: await pianoAndKit() },
  ]);
  await expect(dialog.getByText('Adicionado: 1 ritmo e 1 arquivo de sons.')).toBeVisible();
  await dialog.getByRole('button', { name: /^Cheio/ }).click();
  await dialog.getByRole('button', { name: 'Pronto' }).click();
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible();

  const p = panel(page);
  await p.getByRole('combobox', { name: 'Instrumento: Acorde 1' }).selectOption('0');
  await p.getByRole('tab', { name: /Compasso/ }).click();
  await p.getByRole('tab', { name: 'Mix' }).click();
  await expect(page.getByText('Não foi possível usar o som do arquivo')).toHaveCount(0);
  await page.getByRole('button', { name: 'Pausar', exact: true }).click();
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page.locator('.score-sheet')).toHaveCount(0);
});

test('ajuste fino adianta o ritmo, fica na música e pode virar o padrão', async ({ page }) => {
  // instante de cada som: o metrônomo é a onda quadrada; o baixo, a personalizada e grave
  await page.addInitScript(() => {
    const w = window as unknown as { starts: { type: string; at: number }[] };
    w.starts = [];
    if (!('AudioContext' in window)) return;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, at = 0) {
      const bass = this.type === 'custom' && this.frequency.value < 200;
      w.starts.push({ type: bass ? 'bass' : this.type, at });
      return start.call(this, at);
    };
  });
  await importScore(page);
  await page.getByRole('button', { name: 'Som da partitura' }).click();
  await addStyle(page);
  const p = panel(page);
  const tune = p.getByRole('group', { name: 'Ajuste fino do ritmo' });
  await p.getByRole('combobox', { name: 'Mix' }).selectOption({ label: 'Só baixo' });
  await expect(tune.locator('output')).toHaveText('no tempo');
  for (let i = 0; i < 6; i++) await tune.getByRole('button', { name: '−20 ms' }).click();
  await expect(tune.locator('output')).toHaveText('120 ms antes');

  if (await page.evaluate(() => 'AudioContext' in window)) {
    await page.getByRole('button', { name: 'Tocar', exact: true }).click();
    const bass = () =>
      page.evaluate(() => {
        const { starts } = window as unknown as { starts: { type: string; at: number }[] };
        const clicks = starts.filter((s) => s.type === 'square').map((s) => s.at);
        // distância, em ms, até a batida mais próxima
        return starts
          .filter((s) => s.type === 'bass')
          .map((s) => clicks.map((c) => s.at - c).sort((a, b) => Math.abs(a) - Math.abs(b))[0]!)
          .map((d) => Math.round(d * 1000));
      });
    // inclui o primeiro tempo, que não pode sair atrasado nem sumir
    await expect.poll(async () => (await bass()).length).toBeGreaterThan(2);
    expect((await bass()).slice(0, 2)).toEqual([-120, -120]);
    await page.getByRole('button', { name: 'Pausar', exact: true }).click();
  }

  await page.reload();
  await page.getByRole('button', { name: 'Ritmo', exact: true }).click();
  await expect(tune.locator('output')).toHaveText('120 ms antes');
  await tune.getByRole('button', { name: 'Salvar como padrão' }).click();
  await expect(tune.getByRole('button', { name: 'Salvar como padrão' })).toHaveCount(0);

  // outra música já começa com o padrão, e o ajuste dela não mexe na primeira
  const first = page.url();
  await importScore(page, 'Outra guarânia');
  await page.getByRole('button', { name: 'Ritmo', exact: true }).click();
  await p.getByRole('button', { name: 'Escolher ritmo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Escolher ritmo' });
  await dialog.getByRole('button', { name: /^Guarania/ }).click();
  await dialog.getByRole('button', { name: 'Pronto' }).click();
  await expect(tune.locator('output')).toHaveText('120 ms antes');
  await tune.getByRole('button', { name: '+5 ms' }).click();
  await expect(tune.locator('output')).toHaveText('115 ms antes');
  await page.goto(first);
  await page.getByRole('button', { name: 'Ritmo', exact: true }).click();
  await expect(tune.locator('output')).toHaveText('120 ms antes');
});

/** Ritmo só com baixo, um dó no tempo 1 de cada compasso. */
const bassStyle = (num: number, midi: number) =>
  Buffer.from(
    buildStyleFile({
      time: [num, 4],
      voices: { 10: [0, 33] },
      channels: [{ src: 10, dst: 10, name: 'Bass', ntr: 0, ntt: 3 }],
      sections: [
        { name: 'Main A', beats: num, notes: [{ ch: 10, at: 0, dur: 0.5, midi }] },
        { name: 'Main B', beats: num, notes: [{ ch: 10, at: 0, dur: 0.5, midi }] },
      ],
    }),
  );

test('troca de ritmo no meio: 2/4, valsa em 3/4 e volta', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { basses: { hz: number; at: number }[] };
    w.basses = [];
    if (!('AudioContext' in window)) return;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, at = 0) {
      if (this.type === 'custom' && this.frequency.value < 200)
        w.basses.push({ hz: Math.round(this.frequency.value), at });
      return start.call(this, at);
    };
  });
  await importScore(page, 'Herr Schmidt', {
    key: 'C',
    time: '2/4',
    measures: [
      { chords: 'C@1', notes: { melodia: 'C5/2' } },
      { notes: { melodia: 'C5/2' } },
      { time: '3/4', notes: { melodia: 'C5/2.' } },
      { notes: { melodia: 'C5/2.' } },
      { time: '2/4', notes: { melodia: 'C5/2' } },
      { notes: { melodia: 'C5/2' } },
    ],
  });
  await page.getByRole('button', { name: 'Som da partitura' }).click();
  await page.getByRole('button', { name: 'Ritmo', exact: true }).click();
  const p = panel(page);
  await p.getByRole('button', { name: 'Escolher ritmo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Escolher ritmo' });
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Adicionar arquivos' }).click();
  const mimeType = 'application/octet-stream';
  await (
    await chooser
  ).setFiles([
    { name: 'Marcha.sty', mimeType, buffer: bassStyle(2, 36) },
    { name: 'Valsa.sty', mimeType, buffer: bassStyle(3, 48) },
  ]);
  await dialog.getByRole('button', { name: /^Marcha/ }).click();
  await dialog.getByRole('button', { name: 'Pronto' }).click();

  // no 3º compasso entra a valsa: a lista já vem com os ritmos em 3/4
  await page.keyboard.press('ArrowRight');
  await expect(p.getByRole('tab', { name: 'Compasso 2' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await p.getByRole('tab', { name: 'Compasso 3' }).click();
  const from = p.getByRole('combobox', { name: 'Ritmo daqui em diante' });
  await from.selectOption({ label: 'Trocar para outro ritmo…' });
  await expect(dialog.getByRole('button', { name: /^Marcha/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: /^Valsa/ }).click();
  await dialog.getByRole('button', { name: 'Pronto' }).click();
  await expect(from.locator('option:checked')).toHaveText('2º ritmo: Valsa');
  await expect(page.locator('.score-sheet').getByText('2º ritmo')).toBeVisible();

  // no 5º volta a marcha
  await page.keyboard.press('ArrowRight');
  await expect(p.getByRole('tab', { name: 'Compasso 4' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await p.getByRole('tab', { name: 'Compasso 5' }).click();
  await from.selectOption({ label: '1º ritmo: Marcha' });
  await expect(page.locator('.score-sheet').getByText('1º ritmo')).toBeVisible();

  // mix e ajuste fino são de cada ritmo
  const slots = p.getByRole('group', { name: 'Ritmos da música' });
  await slots.getByRole('button', { name: '2º Valsa' }).click();
  await p.getByRole('tab', { name: 'Mix' }).click();
  const tune = p.getByRole('group', { name: 'Ajuste fino do ritmo' });
  for (let i = 0; i < 5; i++) await tune.getByRole('button', { name: '−20 ms' }).click();
  await p.getByRole('combobox', { name: 'Instrumento: Baixo' }).selectOption({ label: 'Tuba' });
  await slots.getByRole('button', { name: '1º Marcha' }).click();
  await expect(tune.locator('output')).toHaveText('no tempo');
  await expect(p.getByRole('combobox', { name: 'Instrumento: Baixo' })).toHaveValue('');

  await page.reload();
  await page.getByRole('button', { name: 'Ritmo', exact: true }).click();
  await slots.getByRole('button', { name: '2º Valsa' }).click();
  await expect(tune.locator('output')).toHaveText('100 ms antes');
  await expect(p.getByRole('combobox', { name: 'Instrumento: Baixo' })).toHaveValue('58');

  if (!(await page.evaluate(() => 'AudioContext' in window))) return;
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  const basses = () =>
    page.evaluate(() => {
      const all = (window as unknown as { basses: { hz: number; at: number }[] }).basses;
      return all.map((b) => [b.hz, Math.round((b.at - all[0]!.at) * 1000)]);
    });
  await expect.poll(async () => (await basses()).length, { timeout: 15_000 }).toBe(6);
  // a 120 BPM: compassos de 1 s em 2/4 e de 1,5 s em 3/4; a valsa sai 100 ms antes
  expect(await basses()).toEqual([
    [65, 0],
    [65, 1000],
    [131, 1900],
    [131, 3400],
    [65, 5000],
    [65, 6000],
  ]);
});
