// Suono del Desktop remoto: il motore manda campioni già pronti, qui si mettono in fila.

/** Quanto suono può aspettare, in secondi: oltre si salta, così resta insieme all'immagine. */
const AHEAD = 0.3;
/** Un respiro prima di ripartire, perché il pezzo dopo faccia in tempo ad arrivare. */
const BREATH = 0.05;

/** Come lo scrive il motore: tipo (1 byte), frequenza (u32), canali (u16), poi campioni a 16 bit. */
export function samples(m: ArrayBuffer): { rate: number; planes: Float32Array<ArrayBuffer>[] } | null {
  if (m.byteLength < 7) return null;
  const v = new DataView(m);
  const [rate, channels] = [v.getUint32(1, true), v.getUint16(5, true)];
  if (rate < 8000 || rate > 48000 || channels < 1 || channels > 2) return null;
  const long = Math.floor((m.byteLength - 7) / 2 / channels);
  if (!long) return null;
  const planes = Array.from({ length: channels }, (_, c) => Float32Array.from({ length: long }, (_, i) => v.getInt16(7 + (i * channels + c) * 2, true) / 32768));
  return { rate, planes };
}

export class Speaker {
  private audio: AudioContext | null = null;
  private rate = 0;
  /** Quando finisce ciò che è già in fila. */
  private end = 0;

  play(m: ArrayBuffer) {
    const s = samples(m);
    if (!s) return;
    if (this.rate !== s.rate) this.stop();
    // Alla stessa frequenza del server: cambiarla un pezzo alla volta si sentirebbe a ogni giunta.
    this.audio ??= new AudioContext({ sampleRate: s.rate });
    this.rate = s.rate;
    // Il sistema può fermarlo, per esempio con la sospensione: senza questo resterebbe zitto per sempre.
    if (this.audio.state !== "running") void this.audio.resume().catch(() => {});
    const now = this.audio.currentTime;
    if (this.end - now > AHEAD) return;
    const sound = this.audio.createBuffer(s.planes.length, s.planes[0].length, s.rate);
    s.planes.forEach((p, c) => sound.copyToChannel(p, c));
    const node = this.audio.createBufferSource();
    node.buffer = sound;
    node.connect(this.audio.destination);
    const at = this.end > now ? this.end : now + BREATH;
    node.start(at);
    this.end = at + sound.duration;
  }

  /** Tace subito, anche ciò che era in fila. */
  stop() {
    void this.audio?.close();
    this.audio = null;
    this.end = 0;
  }
}
