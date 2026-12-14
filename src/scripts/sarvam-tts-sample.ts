import 'dotenv/config';
import * as path from 'path';
import { synthesizeSarvamSpeech, sarvamSpeaker, SARVAM_MODEL } from '../story/sarvam-tts.js';
import { SpeechEmotion } from '../story/footage.js';

/**
 * Makes one Sarvam text-to-speech call and saves the audio, to check the key and audition voices.
 * Usage: node dist/src/scripts/sarvam-tts-sample.js [speaker] [emotion] [outFile]
 */
async function main() {
  const [speaker, emotion = 'rahasya', outFile] = process.argv.slice(2);
  if (speaker) process.env.SARVAM_SPEAKER = speaker;
  const text = 'क्या आप जानते हैं कि अंतरिक्ष में एक ऐसा विशाल खालीपन है, जहाँ लगभग कुछ भी नहीं है? वैज्ञानिक आज भी इस रहस्य को सुलझाने में लगे हैं।';
  const out = path.resolve(outFile || `sarvam_sample_${sarvamSpeaker()}.wav`);
  const { audioPath, words } = await synthesizeSarvamSpeech(text, emotion as SpeechEmotion, out);
  console.log(`Model: ${SARVAM_MODEL}  Speaker: ${sarvamSpeaker()}  Emotion: ${emotion}`);
  console.log(`Saved: ${audioPath} (${words.length} words, ${(words.at(-1)!.endMs / 1000).toFixed(2)}s)`);
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
