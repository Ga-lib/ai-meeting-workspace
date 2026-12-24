import { LIMITS, type Transcribed } from "../shared/types";
import { api, RequestError } from "./api";

const RATE = 16_000;
const PIECE = 60 * RATE;

export const isAudio = (file: File) =>
  /^(audio|video)\//.test(file.type) ||
  /\.(mp3|m4a|wav|ogg|oga|opus|aac|flac|webm|mp4|amr)$/i.test(file.name);

/** Finds the quietest moment in the last five seconds of a piece, so no word is cut in half. */
export function quietCut(sound: Float32Array, start: number): number {
  const end = start + PIECE;
  if (end >= sound.length) return sound.length;
  const step = RATE / 10;
  let best = { at: end, level: Number.POSITIVE_INFINITY };
  for (let at = end - 5 * RATE; at < end; at += step) {
    let level = 0;
    for (let i = at; i < at + step; i++) level += Math.abs(sound[i] ?? 0);
    if (level < best.level) best = { at: at + step / 2, level };
  }
  return best.at;
}

export function toWav(sound: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + sound.length * 2));
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + sound.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, sound.length * 2, true);
  sound.forEach((value, i) => {
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value)) * 32767, true);
  });
  return new Blob([view], { type: "audio/wav" });
}

/** Any format the browser can play, as one 16 kHz channel. The original file never leaves the device. */
async function decode(file: File): Promise<Float32Array> {
  let buffer: AudioBuffer;
  try {
    buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error("Your browser can't open this recording. Try an MP3, M4A or WAV file.");
  }
  if (buffer.duration > LIMITS.audioMinutes * 60) {
    throw new Error(`Use a recording of up to ${LIMITS.audioMinutes} minutes.`);
  }
  const mixed = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    buffer.getChannelData(channel).forEach((value, i) => {
      mixed[i] = (mixed[i] ?? 0) + value / buffer.numberOfChannels;
    });
  }
  return mixed;
}

/**
 * Sends the recording minute by minute and calls onText after each piece, so a failure
 * halfway keeps everything written so far.
 */
export async function transcribeFile(
  file: File,
  workspaceId: string,
  chosenLanguage: string,
  onText: (lines: string, done: number) => void,
  signal: AbortSignal,
): Promise<void> {
  if (file.size > 100 * 1024 * 1024) throw new Error("This recording is too large. Use one under 100 MB.");
  const sound = await decode(file);
  let language = chosenLanguage;
  for (let start = 0; start < sound.length && !signal.aborted; ) {
    const end = quietCut(sound, start);
    const piece = toWav(sound.subarray(start, end));
    const send = () =>
      api<Transcribed>(
        "POST",
        `/workspaces/${workspaceId}/transcribe${language && `?language=${language}`}`,
        piece,
      );
    const heard = await send().catch((error) => {
      const worthRetrying =
        error instanceof RequestError && (error.status === 0 || error.code === "ai_failed");
      if (worthRetrying) return send();
      throw error;
    });
    // Once the language is known, later pieces keep it.
    language ||= heard.language ?? "";
    start = end;
    onText(heard.text, start / sound.length);
  }
}
