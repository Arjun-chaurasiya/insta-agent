import { execSync } from 'child_process';

/** Ambience sits well under the voice; the sidechain ducks it further while narration plays. */
const AMBIENCE_GAIN = 0.45;
const WHOOSH_GAIN = 1.3;
const BOOM_GAIN = 0.7;
const WHOOSH_SEC = 0.9;

/**
 * ffmpeg filter graph for the reel soundtrack. Inputs: [0:a] narration, [1:a] scene ambience (same length).
 * Adds a low boom on the opening and a whoosh centred on every scene cut, ducks the ambience under the
 * voice, then mixes and limits. Output label: [out].
 */
export function buildSoundDesignFilter(sceneStartsSec: number[], totalSec: number): string {
  const total = totalSec.toFixed(3);
  const parts: string[] = [
    `[0:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${total},asplit=2[voice][key]`,
    `[1:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${total},volume=${AMBIENCE_GAIN}[amb]`,
    `[amb][key]sidechaincompress=threshold=0.04:ratio=6:attack=20:release=400[ducked]`,
    `sine=f=55:d=1.6:sample_rate=48000,aformat=channel_layouts=stereo,volume=${BOOM_GAIN},afade=t=out:st=0.15:d=1.45[boom]`,
  ];
  const mixLabels = ['[voice]', '[ducked]', '[boom]'];
  sceneStartsSec.slice(1).forEach((cut, i) => {
    const startMs = Math.max(0, Math.round((cut - WHOOSH_SEC / 2) * 1000));
    const half = (WHOOSH_SEC / 2).toFixed(2);
    parts.push(
      `anoisesrc=d=${WHOOSH_SEC}:c=pink:r=48000:a=1,highpass=f=350,lowpass=f=4500,aformat=channel_layouts=stereo,` +
      `volume=${WHOOSH_GAIN},afade=t=in:d=${half},afade=t=out:st=${half}:d=${half},adelay=delays=${startMs}:all=1[w${i}]`
    );
    mixLabels.push(`[w${i}]`);
  });
  parts.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0,alimiter=limit=0.9[out]`);
  return parts.join(';');
}

/** Renders narration + ambience + transition effects into one 48kHz stereo WAV of exactly totalSec. */
export function mixReelAudio(narrationPath: string, ambiencePath: string, sceneStartsSec: number[], totalSec: number, outputPath: string): string {
  const filter = buildSoundDesignFilter(sceneStartsSec, totalSec);
  execSync(
    `ffmpeg -y -i "${narrationPath}" -i "${ambiencePath}" -filter_complex "${filter}" -map "[out]" -t ${totalSec.toFixed(3)} -c:a pcm_s16le "${outputPath}"`,
    { stdio: 'pipe' }
  );
  return outputPath;
}
