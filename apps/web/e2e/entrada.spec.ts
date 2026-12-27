import { expect, test, type Page } from '@playwright/test';

/**
 * A entrada da música: o tempo depois da contagem é o próximo clique, com metrônomo e playback
 * juntos. Mede o som que passa pelo Web Audio, não o que a tela mostra.
 */
const BEAT = 0.5;
const BARS = 8;
const SCORE = {
  format: 'cifrasync-score',
  version: 1,
  title: 'Entrada',
  artist: 'Ana',
  key: 'G',
  time: '4/4',
  bpm: 60 / BEAT,
  parts: [{ id: 'melodia', name: 'Melodia', clef: 'treble', instrument: 'piano' }],
  measures: Array.from({ length: BARS }, () => ({ notes: { melodia: 'G4/4 A4/4 B4/4 G4/4' } })),
};

/** WAV com um estalo em cada tempo. */
function pulses(): Buffer {
  const rate = 44_100;
  const total = rate * BARS * 4 * BEAT;
  const out = Buffer.alloc(44 + total * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + total * 2, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(total * 2, 40);
  for (let beat = 0; beat < BARS * 4; beat++)
    for (let i = 0; i < rate * 0.02; i++)
      out.writeInt16LE(
        Math.round(28_000 * Math.sin((2 * Math.PI * 1000 * i) / rate)),
        44 + (Math.round(beat * BEAT * rate) + i) * 2,
      );
  return out;
}

interface Heard {
  clicks: number[];
  audio: number[];
}

/** Anota, no relógio do áudio, cada clique agendado e cada estalo que sai do playback. */
async function listen(page: Page, delay: number) {
  await page.addInitScript((delay) => {
    // aparelho em que o áudio demora a arrancar
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = async function () {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      return play.call(this);
    };
    const heard = { clicks: [] as number[], audio: [] as number[] };
    Object.assign(window, { heard });
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when = 0) {
      if (this.type === 'square') heard.clicks.push(when);
      start.call(this, when);
    };
    const module = `registerProcessor('estalos', class extends AudioWorkletProcessor {
      quiet = 9999;
      process([input]) {
        const x = input[0];
        for (let i = 0; i < (x?.length ?? 128); i++) {
          if (Math.abs(x?.[i] ?? 0) > 0.1) {
            if (this.quiet > sampleRate * 0.05) this.port.postMessage((currentFrame + i) / sampleRate);
            this.quiet = 0;
          } else this.quiet++;
        }
        return true;
      }
    })`;
    const connect = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode) {
      // o volume do playback já aplicado: o ensaio mudo não conta
      if (Reflect.get(this, 'fromPlayback') && to instanceof GainNode && !Reflect.get(to, 'tap')) {
        Reflect.set(to, 'tap', true);
        const ctx = this.context;
        const url = URL.createObjectURL(new Blob([module], { type: 'text/javascript' }));
        void ctx.audioWorklet.addModule(url).then(() => {
          const node = new AudioWorkletNode(ctx, 'estalos');
          node.port.onmessage = (e: MessageEvent<number>) => heard.audio.push(e.data);
          connect.call(to, node);
          connect.call(node, ctx.destination);
        });
      }
      return connect.call(this, to);
    } as typeof AudioNode.prototype.connect;
    const create = AudioContext.prototype.createMediaElementSource;
    AudioContext.prototype.createMediaElementSource = function (el) {
      const node = create.call(this, el);
      Reflect.set(node, 'fromPlayback', true);
      return node;
    };
  }, delay);
}

async function open(page: Page, delay: number) {
  await listen(page, delay);
  await page.goto('/importar');
  let chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Escolher arquivos' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'entrada.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(SCORE)),
  });
  await page.waitForURL(/\/musicas\/[0-9a-f-]+$/);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Tocar').click();
  await button('Playback').click();
  chooser = page.waitForEvent('filechooser');
  await button('Escolher áudio').click();
  await (await chooser).setFiles({ name: 'base.wav', mimeType: 'audio/wav', buffer: pulses() });
  await expect(page.getByText('Tocar com “base.wav”')).toBeVisible();
}

/** Toca e devolve quantos ms cada som ficou fora da batida que a contagem marcou. */
async function playAndMeasure(page: Page) {
  await page.evaluate(() => {
    const h = (window as unknown as { heard: Heard }).heard;
    h.clicks.length = h.audio.length = 0;
  });
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await page.waitForTimeout(5200);
  await page.getByRole('button', { name: 'Pausar', exact: true }).click();
  const h = await page.evaluate(() => (window as unknown as { heard: Heard }).heard);
  const first = h.clicks[0]!;
  const beats = (t: number) => (t - first) / BEAT;
  const off = (t: number) => Math.round((beats(t) - Math.round(beats(t))) * BEAT * 1000);
  return {
    clicks: h.clicks.map(off),
    playback: h.audio.map(off),
    /** Em que batida, contada desde o primeiro clique, o playback entrou. */
    entry: Math.round(beats(h.audio[0]!)),
    /** Batidas ouvidas do playback depois da contagem, sem buraco nem repetição. */
    steps: h.audio.slice(1).map((t, i) => Math.round(beats(t)) - Math.round(beats(h.audio[i]!))),
  };
}

for (const delay of [0, 180])
  test(`depois da contagem, a música entra no próximo clique (${delay} ms para arrancar)`, async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'o WebKit de teste não toca áudio');
    test.setTimeout(60_000);
    await open(page, delay);
    // do começo; retomando no meio de um compasso; e mais uma vez
    for (const run of ['primeira', 'retomada', 'outra']) {
      const m = await playAndMeasure(page);
      if (process.env.MEDIR) console.log(run, JSON.stringify(m));
      expect(m.entry, run).toBe(4);
      expect(new Set(m.steps), run).toEqual(new Set([1]));
      expect(Math.max(...m.clicks.map(Math.abs)), `${run}: metrônomo`).toBeLessThan(15);
      // a primeira batida ainda pode variar; dali em diante os dois andam juntos
      expect(Math.abs(m.playback[0]!), `${run}: entrada do playback`).toBeLessThan(80);
      expect(Math.max(...m.playback.slice(2).map(Math.abs)), `${run}: playback`).toBeLessThan(25);
    }
  });
