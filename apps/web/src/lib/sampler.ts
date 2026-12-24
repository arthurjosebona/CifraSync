/**
 * Toca os sons de arquivos SoundFont (num AudioWorklet, fora da thread da tela).
 * Carregado só quando alguma parte usa um arquivo: é pesado e a maioria das telas não precisa.
 *
 * Cada som ocupa uma "vaga": um arquivo de um som só, no banco de número igual ao da vaga.
 */
import { WorkletSynthesizer } from 'spessasynth_lib';
import processorUrl from 'spessasynth_lib/dist/spessasynth_processor.min.js?url';

export interface PartSound {
  part: string;
  key: string;
  data: ArrayBuffer;
}

interface Line {
  key: string;
  slot: number;
  /** Dois canais que se revezam: ver `silence`. */
  channels: [number, number];
  volume: number;
}

const BANK_SELECT = 0;
const VELOCITY = 100;
/** Alcance da roda de afinação, em semitons: cobre os efeitos de guitarra e baixo dos ritmos. */
const BEND_RANGE = 12;
/** Quanto esperar o tocador confirmar os canais novos. */
const CHANNEL_TIMEOUT_MS = 3000;
const PREVIEW_CHANNEL = 0;
const PREVIEW_SLOT = 100;

/** Canais livres, pulando o 10º de cada 16, que é sempre bateria. */
const channelAt = (n: number) => n + Math.floor((n + 6) / 15);

export class Sampler {
  private lines = new Map<string, Line>();
  private side: 0 | 1 = 0;
  private offs: { channel: number; midi: number; at: number }[] = [];
  private previewKey: string | null = null;

  private constructor(private synth: WorkletSynthesizer) {}

  static async create(ctx: AudioContext, out: AudioNode): Promise<Sampler> {
    await ctx.audioWorklet.addModule(processorUrl);
    const synth = new WorkletSynthesizer(ctx, { eventsEnabled: false });
    await synth.isReady;
    synth.connect(out);
    return new Sampler(synth);
  }

  /** Deixa carregados exatamente estes sons. */
  async setParts(sounds: PartSound[]) {
    const next = new Map<string, Line>();
    // quem continua fica com os mesmos canais: trocar um som não corta os outros
    const kept = new Set(sounds.flatMap((s) => this.lines.get(s.part)?.channels[0] ?? []));
    let free = 1;
    const slots = new Map([...this.lines.values()].map((l) => [l.key, l.slot]));
    const wanted = new Set(sounds.map((s) => s.key));
    const used = new Set([...slots].filter(([k]) => wanted.has(k)).map(([, slot]) => slot));
    for (const s of sounds) {
      let channels = this.lines.get(s.part)?.channels;
      while (!channels) {
        const first = channelAt(free);
        if (!kept.has(first)) channels = [first, channelAt(free + 1)];
        free += 2;
      }
      await this.ensureChannels(channels[1] + 1);
      let slot = slots.get(s.key);
      if (slot === undefined || !used.has(slot)) {
        slot = 1;
        while (used.has(slot)) slot++;
        // o arquivo é entregue ao worklet: manda uma cópia
        await this.synth.soundBankManager.addSoundBank(s.data.slice(0), `som${slot}`, slot);
        used.add(slot);
        slots.set(s.key, slot);
      }
      next.set(s.part, {
        key: s.key,
        slot,
        channels,
        volume: this.lines.get(s.part)?.volume ?? 1,
      });
    }
    this.lines = next;
    for (const l of next.values()) {
      for (const c of l.channels) {
        this.select(c, l.slot);
        this.synth.pitchWheelRange(c, BEND_RANGE);
      }
      this.applyVolume(l);
    }
  }

  /**
   * O canal pedido só aparece quando o worklet responde: esperar num laço sem soltar a thread
   * nunca o veria chegar e travaria a tela.
   */
  private async ensureChannels(count: number) {
    for (let i = this.synth.midiChannels.length; i < count; i++) this.synth.addNewChannel();
    const limit = performance.now() + CHANNEL_TIMEOUT_MS;
    while (this.synth.midiChannels.length < count) {
      if (performance.now() > limit) throw new Error('O tocador não criou os canais.');
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** A parte já toca com este som? */
  has(part: string, key: string | undefined): boolean {
    return key !== undefined && this.lines.get(part)?.key === key;
  }

  setVolume(part: string, volume: number) {
    const l = this.lines.get(part);
    if (!l || l.volume === volume) return;
    l.volume = volume;
    this.applyVolume(l);
  }

  note(part: string, midi: number, start: number, end: number, velocity = VELOCITY) {
    const l = this.lines.get(part);
    if (!l) return;
    const channel = l.channels[this.side];
    this.synth.noteOn(channel, midi, velocity, { time: start });
    this.offs.push({ channel, midi, at: end });
  }

  /** Controle MIDI (volume, pedal…) ou, em `bend`, a variação de altura em semitons. */
  control(part: string, kind: number | 'bend', value: number, time: number) {
    const l = this.lines.get(part);
    if (!l) return;
    const channel = l.channels[this.side];
    if (kind === 'bend') {
      const wheel = Math.round(8192 + (value / BEND_RANGE) * 8192);
      this.synth.pitchWheel(channel, Math.max(0, Math.min(16383, wheel)), { time });
    } else this.synth.controllerChange(channel, kind as 7, value, { time });
  }

  /** Solta as notas que terminam até `horizon` (chamado a cada volta do relógio do player). */
  release(horizon: number) {
    this.offs = this.offs.filter((o) => {
      if (o.at > horizon) return true;
      this.synth.noteOff(o.channel, o.midi, { time: o.at });
      return false;
    });
  }

  /**
   * Cala tudo. As notas já agendadas não podem ser canceladas no worklet: por isso os canais em uso
   * ficam mudos e os outros assumem, livres para tocar já na nova posição.
   */
  silence() {
    this.offs = [];
    this.synth.stopAll();
    this.side = this.side ? 0 : 1;
    for (const l of this.lines.values()) this.applyVolume(l);
  }

  /** Toca notas soltas com um som que pode não estar em nenhuma parte. */
  async loadPreview(key: string, data: ArrayBuffer) {
    if (this.previewKey === key) return;
    this.previewKey = null;
    await this.synth.soundBankManager.addSoundBank(data.slice(0), 'amostra', PREVIEW_SLOT);
    this.previewKey = key;
    this.select(PREVIEW_CHANNEL, PREVIEW_SLOT);
  }

  preview(midi: number, start: number, end: number) {
    this.synth.noteOn(PREVIEW_CHANNEL, midi, VELOCITY, { time: start });
    this.synth.noteOff(PREVIEW_CHANNEL, midi, { time: end });
  }

  /** Nota que soa até ser solta; null se este som não é o da amostra carregada. */
  hold(key: string, midi: number): (() => void) | null {
    if (this.previewKey !== key) return null;
    this.synth.noteOn(PREVIEW_CHANNEL, midi, VELOCITY);
    return () => this.synth.noteOff(PREVIEW_CHANNEL, midi);
  }

  destroy() {
    this.synth.destroy();
  }

  private select(channel: number, slot: number) {
    this.synth.controllerChange(channel, BANK_SELECT, slot);
    this.synth.programChange(channel, 0);
  }

  private applyVolume(l: Line) {
    l.channels.forEach((c, i) => {
      const channel = this.synth.midiChannels[c]!;
      channel.setSystemParameter('gain', l.volume);
      channel.setSystemParameter('isMuted', i !== this.side);
    });
  }
}
