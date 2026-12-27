/**
 * Toca a partitura e o playback juntos. As notas saem do sintetizador próprio (leve, sempre
 * disponível) ou de um arquivo SoundFont do usuário (sampler.ts), parte por parte.
 *
 * Um relógio só: a posição é medida em segundos de "mídia". Sem playback, são os segundos da
 * partitura no BPM. Com playback, são os segundos do áudio, e o relógio é corrigido aos poucos
 * pela posição real do áudio, para notas, metrônomo e cursor não se soltarem da gravação.
 */
import {
  barAt,
  beatTicks,
  tickToTime,
  timeToTick,
  type ScoreInstrument,
  type Timeline,
  type Backing,
  type TimeMap,
} from '@cifrasync/core';

import { drumHit, fallbackInstrument } from './backing-synth';
import type { Sampler } from './sampler';

/** Som de um arquivo SoundFont, carregado só quando for tocar. */
export interface SoundSource {
  key: string;
  load: () => Promise<ArrayBuffer>;
}

interface Voice {
  gain: GainNode;
  oscillators: AudioScheduledSourceNode[];
}

interface Timbre {
  /** Amplitude dos harmônicos. */
  partials: number[];
  attack: number;
  /** Tempo até o som cair a ~37% (instrumentos percutidos); 0 = som sustentado. */
  decay: number;
  release: number;
  level: number;
}

const TIMBRES: Record<ScoreInstrument, Timbre> = {
  piano: {
    partials: [1, 0.45, 0.2, 0.12, 0.05, 0.03],
    attack: 0.004,
    decay: 1.1,
    release: 0.18,
    level: 0.3,
  },
  organ: {
    partials: [1, 0.6, 0.35, 0.3, 0, 0.15, 0, 0.12],
    attack: 0.02,
    decay: 0,
    release: 0.07,
    level: 0.14,
  },
  strings: {
    partials: [1, 0.5, 0.33, 0.25, 0.2, 0.16, 0.14],
    attack: 0.09,
    decay: 0,
    release: 0.22,
    level: 0.13,
  },
  flute: { partials: [1, 0.18, 0.06, 0.02], attack: 0.04, decay: 0, release: 0.09, level: 0.24 },
  guitar: {
    partials: [1, 0.7, 0.4, 0.25, 0.16, 0.1, 0.06],
    attack: 0.003,
    decay: 0.7,
    release: 0.12,
    level: 0.26,
  },
  bass: { partials: [1, 0.5, 0.18, 0.06], attack: 0.006, decay: 1.4, release: 0.1, level: 0.42 },
};

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

export interface PlayerState {
  playing: boolean;
  /** true durante a contagem antes de começar. */
  counting: boolean;
}

/** Acompanhamento: o que tocar e com que sons. */
export interface BackingSetup {
  backing: Backing;
  /** Som de arquivo por linha; as que faltam tocam com os sons do app. */
  sounds: Map<string, SoundSource>;
}

/** Arquivo lento ou travado não pode segurar o play: passa disso, toca com o som do app. */
const SOUND_TIMEOUT_MS = 6000;
const TICK_MS = 25;
const LOOKAHEAD = 0.15;
/** Com a aba oculta, o navegador só acorda o timer uma vez por segundo. */
const LOOKAHEAD_HIDDEN = 1.6;
/** Quanto o playback costuma demorar a soar depois do play, até ser medido neste aparelho. */
const AUDIO_LAG = 0.08;
/** Depois da contagem, por quanto tempo é o playback que se ajusta ao metrônomo. */
const SETTLE_SECONDS = 4;

export class ScorePlayer {
  private onState: (s: PlayerState) => void = () => undefined;
  private onError: (message: string) => void = () => undefined;

  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private clickGain!: GainNode;
  private audioGain!: GainNode;
  private waves = new Map<ScoreInstrument, PeriodicWave>();
  private partGains = new Map<string, GainNode>();
  private voices = new Set<Voice>();

  private sounds = new Map<string, SoundSource>();
  private sampler: Sampler | null = null;
  /** Fila: um carregamento de som por vez. */
  private preparing: Promise<void> = Promise.resolve();
  private previewId = 0;
  /** Muda a cada parada, para cancelar um play que ainda está carregando os sons. */
  private startId = 0;
  private starting = false;
  /** Sons do acompanhamento que o arquivo não tem. */
  private broken = new Set<string>();

  private timeline: Timeline | null = null;
  private map: TimeMap = { ticks: [0, 1], times: [0, 1] };
  private instruments = new Map<string, ScoreInstrument>();
  private volumes = { parts: {} as Record<string, number>, click: 0, audio: 1 };
  private countIn = 0;
  private rate = 1;

  private audio: HTMLAudioElement | null = null;
  private audioUrl: string | null = null;
  private audioOn = false;
  /** Segundos entre mandar o playback tocar e ele andar; null = ainda não medido. */
  private audioLag: number | null = null;
  private lagMeasured = false;
  /** Muda a cada ensaio ou partida do playback, para cancelar os anteriores. */
  private audioRun = 0;
  /** Até este instante (relógio do áudio) o playback alcança o metrônomo, e não o contrário. */
  private settleUntil = 0;

  private playing = false;
  private counting = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Posição parada (ou de onde a reprodução partiu), em segundos de mídia. */
  private position = 0;
  private anchorCtx = 0;
  private anchorMedia = 0;
  /** Até onde (em segundos de mídia) as notas já foram agendadas. */
  private scheduled = 0;
  /** Antes deste instante de mídia só existe a contagem. */
  private startAt = 0;
  private nextNote = 0;
  private nextClick = 0;

  private backing: BackingSetup | null = null;
  /** Volume de cada linha do acompanhamento; 0 = desligada. */
  private backingVolumes = new Map<string, number>();
  /** Quanto cada ritmo da música toca depois do tempo (negativo = antes), em segundos. */
  private backingOffsets = new Map<number, number>();
  /** Ritmo a que cada linha do acompanhamento pertence. */
  private lineSlots = new Map<string, number>();
  private nextBacking = 0;
  private nextControl = 0;
  /** Volume e expressão em vigor, para os sons do app também seguirem o ritmo. */
  private levels = new Map<string, { volume: number; expression: number }>();

  // ------------------------------------------------------------ configuração

  listen(onState: (s: PlayerState) => void, onError: (message: string) => void = () => undefined) {
    this.onState = onState;
    this.onError = onError;
  }

  /** Troca a partitura mantendo a posição musical (tick), se já havia uma. */
  setScore(timeline: Timeline, map: TimeMap, instruments: Record<string, ScoreInstrument>) {
    const tick = this.timeline ? this.getTick() : null;
    this.timeline = timeline;
    this.map = map;
    this.instruments = new Map(Object.entries(instruments));
    if (tick === null) this.position = this.startPosition();
    else
      this.seekMedia(
        tick <= 0 ? this.startPosition() : tickToTime(map, Math.min(tick, timeline.end)),
      );
  }

  /** Sons de arquivo por parte; as outras usam o instrumento do app. */
  setSounds(sounds: Map<string, SoundSource>) {
    this.sounds = sounds;
    // adianta a leitura do arquivo, para o play sair na hora
    for (const s of sounds.values()) s.load().catch(() => undefined);
    if (this.playing) void this.prepareSounds();
  }

  /**
   * Troca o acompanhamento. Pode ser chamado tocando: o que já foi agendado termina, e o novo
   * segue da posição atual.
   */
  setBacking(setup: BackingSetup | null) {
    this.backing = setup;
    this.lineSlots = new Map(setup?.backing.lines.map((l) => [l.id, l.slot]));
    for (const s of setup?.sounds.values() ?? []) s.load().catch(() => undefined);
    if (!this.playing) return;
    void this.prepareSounds();
    this.seekBacking(this.scheduled - this.earliestOffset() * this.rate);
  }

  setBackingOffsets(seconds: Map<number, number>) {
    this.backingOffsets = seconds;
  }

  private offsetOf(line: string) {
    return this.backingOffsets.get(this.lineSlots.get(line) ?? 1) ?? 0;
  }

  /** O ritmo mais adiantado decide até onde olhar à frente. */
  private earliestOffset() {
    return this.backingOffsets.size ? Math.min(...this.backingOffsets.values()) : 0;
  }

  setBackingVolumes(volumes: Map<string, number>) {
    this.backingVolumes = volumes;
    this.applySamplerVolumes();
    if (!this.ctx) return;
    for (const [id, v] of volumes)
      this.partGains.get(id)?.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  setPlayback(data: Blob | null) {
    this.pause();
    this.audio?.removeAttribute('src');
    if (this.audioUrl) URL.revokeObjectURL(this.audioUrl);
    this.audio = null;
    this.audioUrl = null;
    this.audioOn = false;
    this.audioLag = null;
    this.lagMeasured = false;
    if (data) {
      this.audioUrl = URL.createObjectURL(data);
      const audio = new Audio(this.audioUrl);
      audio.preload = 'auto';
      audio.preservesPitch = true;
      audio.onerror = () => {
        if (this.audio === audio) this.onError('Este aparelho não conseguiu abrir o áudio.');
      };
      this.audio = audio;
      if (this.ctx) this.connectAudio();
    }
    this.position = this.startPosition();
  }

  get hasPlayback() {
    return !!this.audio;
  }

  setVolumes(v: { parts: Record<string, number>; click: number; audio: number }) {
    this.volumes = v;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.clickGain.gain.setTargetAtTime(v.click, now, 0.02);
    this.audioGain.gain.setTargetAtTime(v.audio, now, 0.02);
    for (const [id, g] of this.partGains)
      if (!this.backingVolumes.has(id)) g.gain.setTargetAtTime(v.parts[id] ?? 1, now, 0.02);
    this.applySamplerVolumes();
  }

  /** Compassos de contagem antes de começar (0 = sem contagem). */
  setCountIn(bars: number) {
    this.countIn = bars;
  }

  setRate(rate: number) {
    if (rate === this.rate) return;
    const media = this.mediaNow();
    this.rate = rate;
    if (this.audio) this.audio.playbackRate = rate;
    if (this.playing) this.anchor(media);
  }

  // ------------------------------------------------------------ transporte

  /** Começo: com playback, o início do áudio (a introdução toca antes do compasso 1). */
  private startPosition(): number {
    const first = tickToTime(this.map, 0);
    return this.audio ? Math.min(0, first) : first;
  }

  private endPosition(): number {
    const score = this.timeline ? tickToTime(this.map, this.timeline.end) : 0;
    const audio = this.audio && Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    return Math.max(score, audio);
  }

  /**
   * Posição que se OUVE agora, em segundos de mídia (desconta o atraso da saída de som).
   * `agoMs`: a posição de instantes atrás, para teclas tratadas com atraso.
   */
  getMediaTime(agoMs = 0): number {
    if (!this.playing || !this.ctx) return this.position;
    const latency = (this.ctx.outputLatency || this.ctx.baseLatency || 0) * this.rate;
    return Math.max(this.position, this.mediaNow() - latency - (agoMs / 1000) * this.rate);
  }

  /** Posição na partitura. Negativa enquanto toca a introdução do playback. */
  getTick(agoMs = 0): number {
    return timeToTick(this.map, this.getMediaTime(agoMs));
  }

  /** Contexto de áudio do player, para a escuta usar o mesmo relógio. */
  context(): AudioContext {
    return this.ensureContext();
  }

  /** Posição que se OUVIA num instante do relógio de áudio. */
  getTickAt(contextTime: number): number {
    const elapsed = this.ctx ? this.ctx.currentTime - contextTime : 0;
    return this.getTick(elapsed * 1000);
  }

  /** Instante do relógio de áudio em que uma posição (segundos de mídia) é enviada à saída. */
  getContextTime(media: number): number {
    return this.ctxTimeOf(media);
  }

  /** Atraso entre enviar o som à saída e ele ser ouvido, quando o aparelho informa. */
  getOutputDelay(): number {
    return this.ctx?.outputLatency || this.ctx?.baseLatency || 0;
  }

  /** Segundos até o compasso 1 (introdução do playback); 0 depois disso. */
  getIntroRemaining(): number {
    return Math.max(0, (tickToTime(this.map, 0) - this.getMediaTime()) / this.rate);
  }

  isPlaying() {
    return this.playing;
  }

  async play() {
    if (this.playing || this.starting || !this.timeline) return;
    const ctx = this.ensureContext();
    const id = ++this.startId;
    this.starting = true;
    try {
      // dentro do toque do usuário: Safari e Android só liberam o som assim
      await ctx.resume();
      await Promise.race([
        this.prepareSounds(),
        new Promise((resolve) => setTimeout(resolve, SOUND_TIMEOUT_MS)),
      ]);
    } finally {
      this.starting = false;
    }
    if (this.playing || id !== this.startId || !this.timeline) return;
    if (this.position >= this.endPosition() - 0.05) this.position = this.startPosition();
    // a contagem leva ao tempo 1: quem parou no meio do compasso volta ao começo dele
    const bar = this.countBar();
    if (bar) this.position = tickToTime(this.map, bar.start);
    this.playing = true;
    this.startAt = this.position;
    this.seekPointers();
    const from = ctx.currentTime + 0.08 + this.backingLead() + (bar ? 0 : this.audioLead());
    const count = this.scheduleCountIn(from);
    this.anchorCtx = from + count;
    this.anchorMedia = this.position;
    if (this.audio) {
      this.audio.currentTime = Math.max(0, this.position);
      this.audio.playbackRate = this.rate;
    }
    this.settleUntil = 0;
    if (count) {
      this.settleUntil = this.anchorCtx + SETTLE_SECONDS;
      if (!this.lagMeasured) void this.rehearseAudio();
    }
    this.counting = count > 0;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
    this.onState({ playing: true, counting: count > 0 });
  }

  pause() {
    this.startId++;
    if (!this.playing) return;
    this.position = Math.max(this.startAt, this.getMediaTime());
    this.halt();
  }

  /** Volta ao começo. */
  stop() {
    this.startId++;
    if (this.playing) this.halt();
    this.position = this.startPosition();
  }

  seekTick(tick: number) {
    this.seekMedia(tick <= 0 && !this.playing ? this.startPosition() : tickToTime(this.map, tick));
  }

  seekMedia(time: number) {
    if (!this.playing || !this.ctx) {
      this.position = time;
      return;
    }
    this.silence();
    this.position = time;
    this.startAt = time;
    this.stopAudio();
    this.settleUntil = 0;
    if (this.audio) {
      this.audio.currentTime = Math.max(0, time);
      this.audio.playbackRate = this.rate;
    }
    this.anchorCtx = this.ctx.currentTime + 0.05 + this.backingLead() + this.audioLead();
    this.anchorMedia = time;
    this.seekPointers();
  }

  /** Nota que soa enquanto a tecla está apertada. Devolve a função que a solta. */
  hold(midi: number, instrument: ScoreInstrument, sound?: SoundSource): () => void {
    const ctx = this.ensureContext();
    void ctx.resume();
    if (sound) {
      const release = this.sampler?.hold(sound.key, midi);
      if (release) return release;
      // a tecla não espera: esta nota sai com o som do app e as próximas com o do arquivo
      void this.preparePreview(sound);
    }
    const t = TIMBRES[instrument];
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(t.level, now + t.attack);
    if (t.decay)
      gain.gain.setTargetAtTime(t.level * 0.08, now + t.attack, t.decay * 2 ** ((60 - midi) / 24));
    gain.connect(this.master);
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(this.wave(instrument));
    osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    osc.connect(gain);
    osc.start(now);
    osc.onended = () => gain.disconnect();
    return () => {
      if (ctx.state === 'closed') return;
      const end = ctx.currentTime;
      gain.gain.cancelScheduledValues(end);
      gain.gain.setTargetAtTime(0, end, t.release / 3);
      osc.stop(end + t.release * 2);
    };
  }

  /** Amostra curta: notas juntas (editor) ou uma após a outra, a cada `step` segundos. */
  async preview(midis: number[], instrument: ScoreInstrument, sound?: SoundSource, step = 0) {
    const id = ++this.previewId;
    const ctx = this.ensureContext();
    await ctx.resume();
    const sampler = sound ? await this.preparePreview(sound) : null;
    // enquanto carregava, a pessoa já pediu outra amostra (ou saiu da tela)
    if (id !== this.previewId || this.ctx !== ctx) return;
    const from = ctx.currentTime + 0.01;
    midis.forEach((m, i) => {
      const start = from + i * step;
      const seconds = step ? step * 1.5 : 0.35;
      if (sampler) sampler.preview(m, start, start + seconds);
      else this.note(m, instrument, start, seconds, this.master);
    });
  }

  dispose() {
    this.setPlayback(null);
    this.onState = () => undefined;
    this.onError = () => undefined;
    this.previewId++;
    this.sampler?.destroy();
    this.sampler = null;
    void this.ctx?.close();
    this.ctx = null;
    this.partGains.clear();
    this.waves.clear();
  }

  // ------------------------------------------------------------ interno

  /** Roda um passo de carregamento depois dos anteriores; false se não deu certo. */
  private withSampler(work: (s: Sampler) => Promise<void>): Promise<boolean> {
    const ctx = this.ctx;
    const run = this.preparing.then(async () => {
      if (!ctx || this.ctx !== ctx) return false;
      try {
        if (!this.sampler) {
          const { Sampler } = await import('./sampler');
          const created = await Sampler.create(ctx, this.master);
          if (this.ctx !== ctx) return false;
          this.sampler = created;
        }
        await work(this.sampler);
        return this.ctx === ctx;
      } catch {
        if (this.ctx === ctx)
          this.onError('Não foi possível usar o som do arquivo. Tocando com o som do app.');
        return false;
      }
    });
    this.preparing = run.then(() => undefined);
    return run;
  }

  /** Sons das partes e do acompanhamento. */
  private allSounds(): [string, SoundSource][] {
    return [...this.sounds, ...(this.backing?.sounds ?? [])];
  }

  private async prepareSounds() {
    const ready = () =>
      this.allSounds().every(
        ([part, s]) => this.broken.has(s.key) || (this.sampler?.has(part, s.key) ?? false),
      );
    if (ready()) return;
    await this.withSampler(async (sampler) => {
      if (ready()) return;
      const parts = await Promise.all(
        this.allSounds().map(async ([part, s]) => {
          try {
            return { part, key: s.key, data: await s.load() };
          } catch (e) {
            // no acompanhamento, um som que falta não pode calar os outros
            if (this.sounds.get(part) === s) throw e;
            this.broken.add(s.key);
            return null;
          }
        }),
      );
      await sampler.setParts(parts.filter((p) => p !== null));
      // chegou com a música andando: os canais novos precisam dos ajustes já passados
      if (this.playing) this.chaseControls();
      this.applySamplerVolumes();
    });
  }

  private async preparePreview(sound: SoundSource): Promise<Sampler | null> {
    const ok = await this.withSampler(async (s) => s.loadPreview(sound.key, await sound.load()));
    return ok ? this.sampler : null;
  }

  private applySamplerVolumes() {
    for (const part of this.sounds.keys())
      this.sampler?.setVolume(part, this.volumes.parts[part] ?? 1);
    for (const [line, volume] of this.backingVolumes) this.sampler?.setVolume(line, volume);
  }

  private halt() {
    this.playing = false;
    this.counting = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stopAudio();
    this.silence();
    this.onState({ playing: false, counting: false });
  }

  private mediaNow(): number {
    if (!this.playing || !this.ctx) return this.position;
    return this.anchorMedia + (this.ctx.currentTime - this.anchorCtx) * this.rate;
  }

  private anchor(media: number) {
    this.anchorCtx = this.ctx!.currentTime;
    this.anchorMedia = media;
  }

  private ctxTimeOf(media: number) {
    return this.anchorCtx + (media - this.anchorMedia) / this.rate;
  }

  /** Espera antes de começar, para o acompanhamento adiantado não perder o primeiro tempo. */
  private backingLead() {
    return this.backing ? Math.max(0, -this.earliestOffset()) : 0;
  }

  private seekPointers() {
    const { notes, clicks } = this.timeline!;
    // tolerância: a nota que começa exatamente aqui precisa tocar
    const tick = timeToTick(this.map, this.position) - 5;
    const n = notes.findIndex((x) => x.start >= tick);
    const c = clicks.findIndex((x) => x.tick >= tick);
    this.nextNote = n < 0 ? notes.length : n;
    this.seekBacking(this.position);
    this.nextClick = c < 0 ? clicks.length : c;
  }

  private seekBacking(media: number) {
    if (!this.backing) return;
    const { notes, controls } = this.backing.backing;
    const tick = timeToTick(this.map, media) - 5;
    const n = notes.findIndex((x) => x.start >= tick);
    const c = controls.findIndex((x) => x.start >= tick);
    this.nextBacking = n < 0 ? notes.length : n;
    this.nextControl = c < 0 ? controls.length : c;
    this.chaseControls();
  }

  /** Deixa cada linha com os controles que valeriam aqui se a música tivesse tocado até agora. */
  private chaseControls() {
    if (!this.backing || !this.ctx) return;
    const last = new Map<string, Backing['controls'][number]>();
    for (let i = 0; i < this.nextControl; i++) {
      const c = this.backing.backing.controls[i]!;
      last.set(`${c.line}|${c.kind}`, c);
    }
    for (const c of last.values()) this.applyControl(c, this.ctx.currentTime);
  }

  private applyControl(c: Backing['controls'][number], when: number) {
    this.sampler?.control(c.line, c.kind, c.value, when);
    if (c.kind !== 7 && c.kind !== 11) return;
    const level = this.levels.get(c.line) ?? { volume: 100, expression: 127 };
    if (c.kind === 7) level.volume = c.value;
    else level.expression = c.value;
    this.levels.set(c.line, level);
  }

  private scheduleBacking(ctx: AudioContext, until: number) {
    if (!this.backing) return;
    const horizon = until - this.earliestOffset() * this.rate;
    const { notes, controls, lines } = this.backing.backing;
    // os controles vão na frente: a nota do mesmo instante já sai com eles
    for (; this.nextControl < controls.length; this.nextControl++) {
      const c = controls[this.nextControl]!;
      const at = tickToTime(this.map, c.start);
      if (at > horizon) break;
      this.applyControl(c, Math.max(this.ctxTimeOf(at) + this.offsetOf(c.line), ctx.currentTime));
    }
    for (; this.nextBacking < notes.length; this.nextBacking++) {
      const n = notes[this.nextBacking]!;
      const at = tickToTime(this.map, n.start);
      if (at > horizon) break;
      const when = this.ctxTimeOf(at) + this.offsetOf(n.line);
      if (when < ctx.currentTime - 0.08 || !this.backingVolumes.get(n.line)) continue;
      const start = Math.max(when, ctx.currentTime);
      const seconds = (tickToTime(this.map, n.start + n.duration) - at) / this.rate;
      if (this.sampler?.has(n.line, this.backing.sounds.get(n.line)?.key)) {
        this.sampler.note(
          n.line,
          n.midi,
          start,
          start + Math.max(0.03, seconds - 0.01),
          n.velocity,
        );
        continue;
      }
      const line = lines.find((l) => l.id === n.line)!;
      const level = this.levels.get(n.line);
      const gain =
        (n.velocity / 110) ** 1.5 *
        ((level?.volume ?? 100) / 110) ** 2 *
        ((level?.expression ?? 127) / 127) ** 2;
      const out = this.partGain(n.line, this.backingVolumes.get(n.line));
      if (line.voice.drum) {
        const voice = drumHit(ctx, n.midi, start, gain, out);
        if (voice) this.track(voice);
      } else
        this.note(n.midi, fallbackInstrument(line.voice.program), when, seconds, out, gain * 0.55);
    }
  }

  /** Compasso em que a música entra depois da contagem; null = começa sem contagem. */
  private countBar() {
    const { bars, end } = this.timeline!;
    const tick = timeToTick(this.map, this.position);
    // a introdução do playback já prepara a entrada
    if (!this.countIn || !bars.length || tick < -5 || tick >= end) return null;
    return bars[barAt(this.timeline!, tick + 5)]!;
  }

  /** Agenda a contagem a partir de um instante e devolve quanto ela dura. */
  private scheduleCountIn(from: number): number {
    const bar = this.countBar();
    if (!bar) return 0;
    const beat = beatTicks(bar.time);
    const beats = Math.max(1, Math.round((bar.time.num * 4 * 5040) / bar.time.den / beat));
    const seconds =
      (tickToTime(this.map, bar.start + beat) - tickToTime(this.map, bar.start)) / this.rate;
    const total = beats * this.countIn;
    for (let i = 0; i < total; i++) this.click(from + i * seconds, i % beats === 0, this.master);
    return total * seconds;
  }

  private tick() {
    const ctx = this.ctx;
    const timeline = this.timeline;
    if (!ctx || !timeline || !this.playing) return;
    this.followAudio();
    const now = this.mediaNow();
    if (this.counting && now >= this.startAt) {
      this.counting = false;
      this.onState({ playing: true, counting: false });
    }
    const horizon = now + (document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD) * this.rate;

    for (; this.nextNote < timeline.notes.length; this.nextNote++) {
      const n = timeline.notes[this.nextNote]!;
      const at = tickToTime(this.map, n.start);
      if (at > horizon) break;
      const when = this.ctxTimeOf(at);
      if (when < ctx.currentTime - 0.08) continue;
      const seconds = (tickToTime(this.map, n.start + n.duration) - at) / this.rate;
      if (this.sampler?.has(n.part, this.sounds.get(n.part)?.key)) {
        const start = Math.max(when, ctx.currentTime);
        this.sampler.note(n.part, n.midi, start, start + Math.max(0.05, seconds - 0.02));
        continue;
      }
      this.note(
        n.midi,
        this.instruments.get(n.part) ?? 'piano',
        when,
        seconds,
        this.partGain(n.part),
      );
    }
    this.scheduleBacking(ctx, horizon);
    this.scheduled = horizon;
    this.sampler?.release(this.ctxTimeOf(horizon));
    for (; this.nextClick < timeline.clicks.length; this.nextClick++) {
      const c = timeline.clicks[this.nextClick]!;
      const at = tickToTime(this.map, c.tick);
      if (at > horizon) break;
      const when = this.ctxTimeOf(at);
      if (when >= ctx.currentTime - 0.03) this.click(when, c.accent, this.clickGain);
    }
    if (now > this.endPosition() + 0.3) {
      this.halt();
      this.position = this.startPosition();
    }
  }

  /** Tempo reservado para o playback arrancar, quando não há contagem antes. */
  private audioLead() {
    return this.audio ? (this.audioLag ?? AUDIO_LAG) : 0;
  }

  private stopAudio() {
    this.audioRun++;
    this.audioOn = false;
    if (!this.audio) return;
    this.audio.pause();
    this.audio.muted = false;
  }

  /**
   * Durante a contagem, toca o começo do playback sem som para medir quanto ele demora a arrancar
   * neste aparelho. A segunda volta conta mais: a primeira ainda inclui abrir o arquivo.
   */
  private async rehearseAudio() {
    const { audio, ctx } = this;
    if (!audio || !ctx) return;
    const run = ++this.audioRun;
    const from = Math.max(0, this.position);
    const active = () => this.audioRun === run && this.audio === audio;
    const spentSince = (t: number) => ctx.currentTime - t;
    try {
      for (let round = 0, spent = 0.3; round < 2; round++) {
        if (this.anchorCtx - ctx.currentTime < spent + 0.3) break;
        const began = ctx.currentTime;
        audio.muted = true;
        await audio.play();
        const ready = spentSince(began); // antes disso não há como ter soado
        // a posição informada anda aos saltos, sempre atrás da real: vale a menor diferença
        let lag = Infinity;
        for (let played = 0; played < 0.12 && spentSince(began) < 1.5;) {
          await new Promise((resolve) => setTimeout(resolve, 8));
          if (!active()) return;
          if (audio.seeking) continue; // ainda mostra a posição de antes
          played = audio.currentTime - from;
          if (played > 0) lag = Math.min(lag, spentSince(began) - played / audio.playbackRate);
        }
        if (lag < Infinity) this.audioLag = clamp(lag, ready, 1);
        spent = spentSince(began);
        audio.pause();
        audio.currentTime = from;
      }
    } catch {
      // sem ensaio, vale o atraso presumido
    } finally {
      if (active()) audio.muted = false;
    }
  }

  private startAudio(audio: HTMLAudioElement) {
    const run = ++this.audioRun; // encerra um ensaio que ainda esteja correndo
    if (audio.muted) {
      audio.pause();
      audio.currentTime = Math.max(0, this.startAt);
      audio.muted = false;
    }
    audio.play().catch(() => {
      if (!this.playing || run !== this.audioRun) return;
      this.halt();
      this.onError('O navegador bloqueou o áudio. Toque em ▶ de novo.');
    });
  }

  /** Liga o áudio na hora certa e mantém o relógio e a posição real dele juntos. */
  private followAudio() {
    const audio = this.audio;
    if (!audio || audio.ended) return;
    const now = this.mediaNow();
    if (!this.audioOn) {
      if (now >= (audio.duration || Infinity)) return;
      // manda tocar antes, para soar na hora
      const wait = (Math.max(this.startAt, 0) - now) / this.rate - this.audioLead();
      if (wait > TICK_MS / 1000) return;
      this.audioOn = true;
      const run = this.audioRun;
      if (wait <= 0) this.startAudio(audio);
      else
        setTimeout(() => {
          if (run === this.audioRun) this.startAudio(audio);
        }, wait * 1000);
      return;
    }
    if (audio.paused || audio.seeking || audio.readyState < 3) return;
    if (audio.currentTime <= Math.max(0, this.startAt)) return;
    const error = audio.currentTime - now;
    if (this.ctx!.currentTime < this.settleUntil && Math.abs(error) < 0.5) {
      if (!this.lagMeasured) {
        // a partida de verdade corrige a medida do ensaio
        this.lagMeasured = true;
        this.audioLag = clamp(this.audioLead() - error / this.rate, 0, 1);
      }
      // a contagem já marcou o tempo: quem corre atrás é o playback, sem mudar de tom
      if (Math.abs(error) > 0.01) {
        audio.playbackRate = this.rate * (1 - clamp(error * 2, -0.2, 0.2));
        return;
      }
      this.settleUntil = 0;
    }
    if (audio.playbackRate !== this.rate) audio.playbackRate = this.rate;
    if (Math.abs(error) > 0.1) this.anchor(audio.currentTime);
    else this.anchorMedia += error * 0.08;
  }

  private ensureContext(): AudioContext {
    if (this.ctx) return this.ctx;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    // limitador: acordes cheios somados ao playback não distorcem
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 12;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(limiter);
    this.clickGain = ctx.createGain();
    this.clickGain.gain.value = this.volumes.click;
    this.clickGain.connect(this.master);
    this.audioGain = ctx.createGain();
    this.audioGain.gain.value = this.volumes.audio;
    this.audioGain.connect(this.master);
    this.connectAudio();
    return ctx;
  }

  private connectAudio() {
    if (this.audio) this.ctx!.createMediaElementSource(this.audio).connect(this.audioGain);
  }

  private partGain(id: string, volume = this.volumes.parts[id] ?? 1): GainNode {
    let g = this.partGains.get(id);
    if (!g) {
      g = this.ctx!.createGain();
      g.gain.value = volume;
      g.connect(this.master);
      this.partGains.set(id, g);
    }
    return g;
  }

  private wave(instrument: ScoreInstrument): PeriodicWave {
    let w = this.waves.get(instrument);
    if (!w) {
      const imag = new Float32Array([0, ...TIMBRES[instrument].partials]);
      w = this.ctx!.createPeriodicWave(new Float32Array(imag.length), imag);
      this.waves.set(instrument, w);
    }
    return w;
  }

  private note(
    midi: number,
    instrument: ScoreInstrument,
    when: number,
    seconds: number,
    out: AudioNode,
    level = 1,
  ) {
    const ctx = this.ctx!;
    const t = TIMBRES[instrument];
    const start = Math.max(when, ctx.currentTime);
    // um respiro entre notas repetidas
    const end = start + Math.max(0.05, seconds - 0.02);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(t.level * level, start + t.attack);
    if (t.decay) {
      // notas agudas morrem antes, como num instrumento de corda percutida
      const decay = t.decay * 2 ** ((60 - midi) / 24);
      gain.gain.setTargetAtTime(t.level * level * 0.08, start + t.attack, decay);
    }
    gain.gain.setTargetAtTime(0, end, t.release / 3);
    gain.connect(out);
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(this.wave(instrument));
    osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    osc.connect(gain);
    osc.start(start);
    osc.stop(end + t.release * 2);
    this.track({ gain, oscillators: [osc] });
  }

  private click(when: number, accent: boolean, out: AudioNode) {
    const ctx = this.ctx!;
    const start = Math.max(when, ctx.currentTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(accent ? 0.5 : 0.3, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.05);
    gain.connect(out);
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = accent ? 1760 : 1175;
    osc.connect(gain);
    osc.start(start);
    osc.stop(start + 0.06);
    this.track({ gain, oscillators: [osc] });
  }

  private track(voice: Voice) {
    this.voices.add(voice);
    voice.oscillators[0]!.onended = () => {
      this.voices.delete(voice);
      voice.gain.disconnect();
    };
  }

  private silence() {
    this.sampler?.silence();
    const now = this.ctx?.currentTime ?? 0;
    for (const v of this.voices) {
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setTargetAtTime(0, now, 0.015);
      for (const o of v.oscillators) o.stop(now + 0.1);
    }
  }
}
