// CodeAudio — sound written as SVG-style code, after Qwen-SVG
// (arXiv 2612.15631, "Unified Vision-Language-Audio Generation via Pure Code
// Representation"). The paper's official decoder is not published; this is a
// faithful re-implementation of the maths it states:
//   * MDCT, window 2N, hop N, sine window w[r] = sin(pi/(2N) (r + 1/2))
//   * basis psi[r] = w[r] cos(pi/N (r + 1/2 + N/2)(k + 1/2)); frame m starts
//     at output sample (m-1)N after the leading hop is trimmed
//   * q9 profile: a = sgn(q) * 10^(g/20) * (|q|/9)^2, q in -9..9,
//     g = group gainDb + row gainOffsetDb (groups span 16 frames)
//   * 11 fixed background bands of dB envelope knots fill zero bins with noise
//   * overlap-add, drop the leading hop, optional whole-signal peak limit.
//
// Markup (attribute names follow the paper; the container shape is ours):
// <audio sampleRate="16000" hop="512" samples="24000" peak="0.95">
//   <group frame="0" gainDb="-18"/>                 base gain for frames 0..15
//   <cosine at="0.064s" gainOffsetDb="-3" bins="21:6 4 -2, 44:9"/>
//   <band index="3" knots="0s:-70, 0.2s:-38, 0.6s:-80"/>
// </audio>
// `at` is a time ("0.064s") or a frame number on the hop grid. A bins run is
// "start:q q q" (up to 16 consecutive bins); runs are separated by commas.
//
// Works in the browser (decode → Float32Array / AudioBuffer) and in Node (CLI).

const BANDS = 11;

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`));
  return match ? match[1] : undefined;
}

function frameOf(value, hop, rate) {
  if (value === undefined) return 0;
  return value.trim().endsWith("s") ? Math.round(parseFloat(value) * rate / hop) : parseInt(value, 10);
}

function seconds(value) { return value.trim().endsWith("s") ? parseFloat(value) : parseFloat(value); }

export function parseCodeAudio(text) {
  const head = text.match(/<audio\b[^>]*>/)?.[0];
  if (!head) throw new Error("No <audio> element found.");
  const rate = Number(attr(head, "sampleRate") ?? 16000);
  const hop = Number(attr(head, "hop") ?? 512);
  const samples = attr(head, "samples") !== undefined ? Number(attr(head, "samples")) : undefined;
  const peak = attr(head, "peak") !== undefined ? Number(attr(head, "peak")) : undefined;
  const baseGain = Number(attr(head, "gainDb") ?? 0);
  const groups = new Map();
  for (const tag of text.match(/<group\b[^>]*>/g) || []) {
    groups.set(Math.floor(frameOf(attr(tag, "frame") ?? attr(tag, "at"), hop, rate) / 16), Number(attr(tag, "gainDb") ?? 0));
  }
  const rows = [];
  for (const tag of text.match(/<cosine\b[^>]*>/g) || []) {
    const frame = frameOf(attr(tag, "at"), hop, rate);
    const gain = (groups.get(Math.floor(frame / 16)) ?? baseGain) + Number(attr(tag, "gainOffsetDb") ?? 0);
    const coefficients = [];
    for (const run of (attr(tag, "bins") || "").split(",")) {
      const [start, values] = run.split(":");
      if (values === undefined) continue;
      values.trim().split(/\s+/).slice(0, 16).forEach((q, offset) => {
        const value = Math.max(-9, Math.min(9, parseInt(q, 10)));
        if (value) coefficients.push([parseInt(start, 10) + offset, value]);
      });
    }
    rows.push({ frame, gain, coefficients });
  }
  const bands = (text.match(/<band\b[^>]*>/g) || []).map(tag => ({
    index: Number(attr(tag, "index")),
    knots: (attr(tag, "knots") || "").split(",").map(pair => pair.split(":")).filter(pair => pair.length === 2)
      .map(([time, db]) => [seconds(time), Number(db)]).sort((a, b) => a[0] - b[0]),
  }));
  return { rate, hop, samples, peak, rows, bands };
}

function bandEdges(N) {
  // 11 log-spaced bands over bins 1..N (fixed, like the paper's background layer).
  const edges = [0];
  for (let i = 1; i <= BANDS; i++) edges.push(Math.round(Math.pow(N, i / BANDS)));
  edges[BANDS] = N;
  return edges;
}

function envelope(knots, time) {
  if (!knots.length) return -Infinity;
  if (time <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    if (time <= knots[i][0]) {
      const [t0, d0] = knots[i - 1], [t1, d1] = knots[i];
      return d0 + (d1 - d0) * (time - t0) / Math.max(1e-9, t1 - t0);
    }
  }
  return knots[knots.length - 1][1];
}

export function decodeCodeAudio(source, { seed = 1 } = {}) {
  const { rate, hop: N, samples, peak, rows, bands } = typeof source === "string" ? parseCodeAudio(source) : source;
  const window = Float64Array.from({ length: 2 * N }, (_, r) => Math.sin(Math.PI / (2 * N) * (r + .5)));
  const frames = new Map();
  for (const row of rows) {
    const spectrum = frames.get(row.frame) || new Float64Array(N);
    const scale = Math.pow(10, row.gain / 20);
    for (const [k, q] of row.coefficients) {
      if (k >= 0 && k < N) spectrum[k] += Math.sign(q) * scale * Math.pow(Math.abs(q) / 9, 2);
    }
    frames.set(row.frame, spectrum);
  }
  let lastFrame = Math.max(-1, ...frames.keys());
  for (const band of bands) {
    const end = band.knots.at(-1)?.[0] ?? 0;
    lastFrame = Math.max(lastFrame, Math.ceil(end * rate / N));
  }
  const total = samples ?? (lastFrame + 1) * N;
  const out = new Float64Array(total + 3 * N);
  const edges = bandEdges(N);
  let random = seed >>> 0 || 1;
  const noise = () => { random ^= random << 13; random ^= random >>> 17; random ^= random << 5; return (random >>> 0) / 4294967296 * 2 - 1; };
  const cosTable = new Float64Array(2 * N);
  for (let m = 0; m <= lastFrame; m++) {
    const spectrum = frames.get(m) ? Float64Array.from(frames.get(m)) : new Float64Array(N);
    const time = m * N / rate;
    for (const band of bands) {
      const db = envelope(band.knots, time);
      if (!Number.isFinite(db) || db < -120) continue;
      const amplitude = Math.pow(10, db / 20);
      for (let k = edges[band.index]; k < edges[band.index + 1]; k++) {
        if (!frames.get(m)?.[k]) spectrum[k] += amplitude * noise();
      }
    }
    // Overlap-add psi_{m,k}; frame m covers samples (m-1)N .. (m+1)N, stored with a +N offset.
    const start = m * N; // = (m - 1) N + N (one leading hop kept in the buffer, trimmed below)
    for (let k = 0; k < N; k++) {
      const a = spectrum[k];
      if (!a) continue;
      const step = Math.PI / N * (k + .5);
      for (let r = 0; r < 2 * N; r++) cosTable[r] = Math.cos(step * (r + .5 + N / 2));
      for (let r = 0; r < 2 * N; r++) out[start + r] += a * window[r] * cosTable[r];
    }
  }
  const result = new Float32Array(total);
  for (let i = 0; i < total; i++) result[i] = out[i + N];
  if (peak) {
    let max = 0;
    for (const value of result) max = Math.max(max, Math.abs(value));
    if (max > peak) for (let i = 0; i < total; i++) result[i] *= peak / max;
  }
  return { rate, samples: result };
}

// Forward MDCT + q9 quantisation: PCM (Float32Array) -> CodeAudio markup.
export function encodeCodeAudio(pcm, { rate = 16000, hop: N = 512, floorDb = -48, peak = .95 } = {}) {
  const window = Float64Array.from({ length: 2 * N }, (_, r) => Math.sin(Math.PI / (2 * N) * (r + .5)));
  const frameCount = Math.ceil(pcm.length / N) + 1;
  const spectra = [];
  for (let m = 0; m < frameCount; m++) {
    const spectrum = new Float64Array(N);
    const offset = (m - 1) * N;
    for (let k = 0; k < N; k++) {
      const step = Math.PI / N * (k + .5);
      let sum = 0;
      for (let r = 0; r < 2 * N; r++) {
        const x = pcm[offset + r];
        if (x) sum += x * window[r] * Math.cos(step * (r + .5 + N / 2));
      }
      spectrum[k] = sum * 2 / N;
    }
    spectra.push(spectrum);
  }
  const lines = [`<audio sampleRate="${rate}" hop="${N}" samples="${pcm.length}" peak="${peak}">`];
  for (let group = 0; group * 16 < frameCount; group++) {
    const slice = spectra.slice(group * 16, group * 16 + 16);
    const groupMax = Math.max(1e-9, ...slice.map(s => Math.max(...s.map(Math.abs))));
    const groupDb = Math.round(20 * Math.log10(groupMax));
    if (groupMax < Math.pow(10, floorDb / 20)) continue;
    lines.push(`  <group frame="${group * 16}" gainDb="${groupDb}"/>`);
    slice.forEach((spectrum, index) => {
      const m = group * 16 + index;
      const rowMax = Math.max(...spectrum.map(Math.abs));
      if (rowMax < Math.pow(10, (groupDb + floorDb) / 20)) return;
      const offsetDb = Math.round(20 * Math.log10(rowMax)) - groupDb;
      const scale = Math.pow(10, (groupDb + offsetDb) / 20);
      const q = Array.from(spectrum, value => Math.sign(value) * Math.min(9, Math.round(9 * Math.sqrt(Math.abs(value) / scale))));
      const runs = [];
      for (let k = 0; k < N;) {
        if (!q[k]) { k++; continue; }
        const values = [];
        let end = k;
        while (end < N && values.length < 16 && (q[end] || (q[end + 1] && values.length < 15))) values.push(q[end++]);
        while (values.length && !values.at(-1)) values.pop();
        runs.push(`${k}:${values.join(" ")}`);
        k = end;
      }
      if (runs.length) lines.push(`  <cosine at="${(m * N / rate).toFixed(3)}s" gainOffsetDb="${offsetDb}" bins="${runs.join(", ")}"/>`);
    });
  }
  lines.push("</audio>");
  return lines.join("\n");
}

export function toWav({ rate, samples }) {
  const data = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (offset, value) => [...value].forEach((c, i) => data.setUint8(offset + i, c.charCodeAt(0)));
  text(0, "RIFF"); data.setUint32(4, 36 + samples.length * 2, true); text(8, "WAVE"); text(12, "fmt ");
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 1, true);
  data.setUint32(24, rate, true); data.setUint32(28, rate * 2, true); data.setUint16(32, 2, true); data.setUint16(34, 16, true);
  text(36, "data"); data.setUint32(40, samples.length * 2, true);
  samples.forEach((value, i) => data.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value)) * 32767, true));
  return new Uint8Array(data.buffer);
}

export function fromWav(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12, rate = 16000, channels = 1, bits = 16;
  while (offset < data.byteLength - 8) {
    const id = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const size = data.getUint32(offset + 4, true);
    if (id === "fmt ") { channels = data.getUint16(offset + 10, true); rate = data.getUint32(offset + 12, true); bits = data.getUint16(offset + 22, true); }
    if (id === "data") {
      if (bits !== 16) throw new Error("Use 16-bit PCM WAV (ffmpeg -ac 1 -ar 16000 -sample_fmt s16).");
      const count = size / 2 / channels;
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) samples[i] = data.getInt16(offset + 8 + i * 2 * channels, true) / 32768;
      return { rate, samples };
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error("No PCM data in WAV.");
}

// Browser helper: decode CodeAudio markup into a playable AudioBuffer.
export function toAudioBuffer(context, markup) {
  const { rate, samples } = decodeCodeAudio(markup);
  const buffer = context.createBuffer(1, samples.length, rate);
  buffer.copyToChannel(samples, 0);
  return buffer;
}

// CLI: node codeaudio.mjs decode in.svg out.wav | encode in.wav out.svg
if (typeof process !== "undefined" && typeof window === "undefined" && import.meta.url === `file://${process.argv[1]}`) {
  const { readFileSync, writeFileSync } = await import("node:fs");
  const [command, input, output] = process.argv.slice(2);
  if (command === "decode") {
    writeFileSync(output, toWav(decodeCodeAudio(readFileSync(input, "utf8"))));
  } else if (command === "encode") {
    const { rate, samples } = fromWav(readFileSync(input));
    writeFileSync(output, encodeCodeAudio(samples, { rate }));
  } else {
    console.error("Usage: node codeaudio.mjs decode in.svg out.wav | encode in.wav out.svg");
    process.exit(1);
  }
  console.log(`${command}d ${input} -> ${output}`);
}
