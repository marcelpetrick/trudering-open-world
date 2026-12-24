// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * A recorded sound on its way from the file to the audio graph (REQ-051, REQ-042). load() fetches
 * the file when the game asks, decode() waits for the sound to start; either one may come first.
 * The buffer stays undefined until both are done, and for good if the file does not load or
 * decode. A generated sound plays then.
 */
export function createRecording(fetchFile: () => Promise<ArrayBuffer>) {
  let arrive!: (data: Promise<ArrayBuffer>) => void;
  const file = new Promise<ArrayBuffer>((resolve) => (arrive = resolve));
  // Without a file the generated sound plays, so a failure needs no message.
  file.catch(() => undefined);
  let buffer: AudioBuffer | undefined;
  return {
    /** Call once. */
    load: () => arrive(fetchFile()),
    decode(ctx: BaseAudioContext): void {
      file
        .then((data) => ctx.decodeAudioData(data))
        .then(
          (decoded) => (buffer = decoded),
          () => undefined,
        );
    },
    get buffer() {
      return buffer;
    },
  };
}

export type Recording = ReturnType<typeof createRecording>;
