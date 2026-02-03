
import { extractAudio, transcribeWithAssemblyAI, generateCaptionChunks } from './utils/captions.js';

async function test() {
  const testVideo = './uploads/test-video.mp4';
  
  // Extract audio
  const audio = await extractAudio(testVideo);
  console.log('Audio extracted:', audio);
  
  // Transcribe
  const transcript = await transcribeWithAssemblyAI(audio);
  console.log('Transcript:', transcript.text);
  
  // Generate captions
  const captions = generateCaptionChunks(transcript);
  console.log('Captions:', captions);
}

test();