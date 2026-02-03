
// utils/captions.js
import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import fetch from 'node-fetch';

const execPromise = promisify(exec);

export const CAPTION_PRESETS = {
  default: {
    fontName: 'Inter',
    fontSize: 88,
    primaryColor: '&H00FFFFFF',      // White
    secondaryColor: '&H000000FF',    // Red
    outlineColor: '&H00000000',      // Black outline
    backColor: '&H80000000',         // Semi-transparent black background
    borderStyle: 1,                  // Outline + drop shadow
    outline: 3,
    shadow: 0,
    bold: -1,
    alignment: 2,                    // Bottom center
    marginV: 250
  },
  bouncing: {
    fontName: 'Impact',
    fontSize: 86,
    primaryColor: '&H0000FFFF',      // Yellow in BGR
    secondaryColor: '&H000000FF',    // Red
    outlineColor: '&H00000000',      // Black outline
    backColor: '&H80000000',         // Semi-transparent black
    borderStyle: 1,
    outline: 4,
    shadow: 2,
    bold: -1,
    alignment: 2,                    // Bottom center
    marginV: 120
  },
  classic: {
    fontName: 'Arial',
    fontSize: 86,
    primaryColor: '&H00FFFFFF',      // White
    secondaryColor: '&H000000FF',    // Red
    outlineColor: '&H00000000',      // Black outline
    backColor: '&H00000000',         // Black background
    borderStyle: 1,
    outline: 2,
    shadow: 1,
    bold: -1,
    alignment: 2,                    // Bottom center
    marginV: 80
  },
  neon: {
    fontName: 'Impact',
    fontSize: 52,
    primaryColor: '&H00FF00FF',      // Magenta in BGR
    secondaryColor: '&H000000FF',    // Red
    outlineColor: '&H00FFFF00',      // Cyan outline in BGR
    backColor: '&H80000000',         // Semi-transparent black
    borderStyle: 1,
    outline: 4,
    shadow: 3,
    bold: -1,
    alignment: 2,                    // Bottom center
    marginV: 100
  },
  minimal: {
    fontName: 'Roboto',
    fontSize: 40,
    primaryColor: '&H00FFFFFF',      // White
    secondaryColor: '&H000000FF',    // Red
    outlineColor: '&H00000000',      // Black outline
    backColor: '&H00000000',         // Transparent
    borderStyle: 1,
    outline: 2,
    shadow: 0,
    bold: 0,                         // Not bold
    alignment: 2,                    // Bottom center
    marginV: 60
  }
};

// Helper to convert hex to BGR format
export function hexToBGR(hexColor) {
  if (hexColor.startsWith('&H')) return hexColor; // Already in BGR format
  
  hexColor = hexColor.replace('#', '');
  const r = hexColor.substr(4, 2);
  const g = hexColor.substr(2, 2);
  const b = hexColor.substr(0, 2);
  
  return `&H00${b}${g}${r}`;
}

export async function extractAudio(videoPath) {
  const audioPath = videoPath.replace(/\.\w+$/, '_audio.mp3');
  
  const command = `ffmpeg -i "${videoPath}" -vn -acodec libmp3lame -q:a 2 "${audioPath}"`;
  
  await execPromise(command);
  return audioPath;
}

export async function transcribeWithAssemblyAI(audioPath) {
  const ASSEMBLYAI_API_KEY = process.env.ASSEMBLYAI_API_KEY;
  
  if (!ASSEMBLYAI_API_KEY) {
    throw new Error('ASSEMBLYAI_API_KEY not found in environment variables');
  }

  // Step 1: Upload audio file
  console.log('Uploading audio to AssemblyAI...');
  const audioData = await fs.readFile(audioPath);
  
  const uploadResponse = await fetch('https://api.assemblyai.com/v2/upload', {
    method: 'POST',
    headers: {
      'authorization': ASSEMBLYAI_API_KEY,
    },
    body: audioData
  });
  
  const { upload_url } = await uploadResponse.json();

  // Step 2: Request transcription with word-level timestamps
  console.log('Requesting transcription...');
  const transcriptResponse = await fetch('https://api.assemblyai.com/v2/transcript', {
    method: 'POST',
    headers: {
      'authorization': ASSEMBLYAI_API_KEY,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      audio_url: upload_url,
      word_boost: ['youtube', 'shorts', 'video'],
      punctuate: true,
      format_text: true
    })
  });

  const { id } = await transcriptResponse.json();

  // Step 3: Poll for completion
  console.log('Waiting for transcription...');
  let transcript;
  while (true) {
    const pollingResponse = await fetch(`https://api.assemblyai.com/v2/transcript/${id}`, {
      headers: {
        'authorization': ASSEMBLYAI_API_KEY
      }
    });
    
    transcript = await pollingResponse.json();
    
    if (transcript.status === 'completed') {
      break;
    } else if (transcript.status === 'error') {
      throw new Error('Transcription failed: ' + transcript.error);
    }
    
    await new Promise(resolve => setTimeout(resolve, 3000));
  }

  return transcript;
}

/**
 * Convert transcript to caption chunks (3-5 words per caption for shorts)
 */
export function generateCaptionChunks(transcript, wordsPerCaption = 4) {
  const words = transcript.words;
  const captions = [];
  
  for (let i = 0; i < words.length; i += wordsPerCaption) {
    const chunk = words.slice(i, i + wordsPerCaption);
    
    captions.push({
      start: chunk[0].start / 1000, // Convert ms to seconds
      end: chunk[chunk.length - 1].end / 1000,
      text: chunk.map(w => w.text).join(' ')
    });
  }
  
  return captions;
}

/**
 * Create SRT subtitle file
 */
export function createSRTFile(captions, outputPath) {
  let srtContent = '';
  
  captions.forEach((caption, index) => {
    const startTime = formatSRTTime(caption.start);
    const endTime = formatSRTTime(caption.end);
    
    srtContent += `${index + 1}\n`;
    srtContent += `${startTime} --> ${endTime}\n`;
    srtContent += `${caption.text}\n\n`;
  });
  
  return fs.writeFile(outputPath, srtContent);
}

function formatSRTTime(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)},${pad(ms, 3)}`;
}

function pad(num, length = 2) {
  return String(num).padStart(length, '0');
}

/**
 * Burn captions into video using FFmpeg
 * This creates the classic YouTube Shorts style captions
 */
export async function burnCaptions(videoPath, srtPath, outputPath) {
  // YouTube Shorts style: bold, yellow text with black outline, centered
  const command = 
  `ffmpeg -i "${videoPath}" -vf "subtitles='${srtPath.replace(/\\/g, '/')}':force_style=
  'FontName=Roboto,sans-serif,FontSize=12,PrimaryColour=&H00FFFFFF,OutlineColour=none,BorderStyle=3,Outline=2,Shadow=0,Bold=1,Alignment=10'" -c:a copy "${outputPath}"`;
  
  await execPromise(command);
  return outputPath;
}

/**
 * Alternative: Burn captions with custom styling (TikTok/Instagram Reels style)
 */
export async function burnCaptionsCustom(videoPath, captions, outputPath) {
  // Create an ASS subtitle file for more control
  const assPath = videoPath.replace(/\.\w+$/, '.ass');
  await createASSFile(captions, assPath);
  
  const command = `ffmpeg -i "${videoPath}" -vf "ass='${assPath.replace(/\\/g, '/')}'" -c:a copy "${outputPath}"`;
  
  await execPromise(command);
  
  // Cleanup
  await fs.unlink(assPath);
  
  return outputPath;
}

async function createASSFile(captions, outputPath) {
  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial Black,70,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,3,0,2,10,10,80,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  let events = '';
  captions.forEach(caption => {
    const start = formatASSTime(caption.start);
    const end = formatASSTime(caption.end);
    events += `Dialogue: 0,${start},${end},Default,,0,0,0,,${caption.text}\n`;
  });

  await fs.writeFile(outputPath, header + events);
}

function formatASSTime(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const centisecs = Math.floor((seconds % 1) * 100);
  
  return `${hours}:${pad(minutes)}:${pad(secs)}.${pad(centisecs)}`;
}

/**
 * Main function to add captions to a video segment
 */
export async function addCaptionsToSegment(videoPath, startTime, endTime) {
  try {
    // Extract the specific segment first
    const segmentPath = videoPath.replace(/\.\w+$/, `_segment_${Date.now()}.mp4`);
    await execPromise(`ffmpeg -i "${videoPath}" -ss ${startTime} -to ${endTime} -c copy "${segmentPath}"`);
    
    // Extract audio from segment
    const audioPath = await extractAudio(segmentPath);
    
    // Transcribe
    const transcript = await transcribeWithAssemblyAI(audioPath);
    
    // Generate caption chunks
    const captions = generateCaptionChunks(transcript);
    
    // Create SRT file
    const srtPath = segmentPath.replace(/\.\w+$/, '.srt');
    await createSRTFile(captions, srtPath);
    
    // Burn captions into video
    const outputPath = segmentPath.replace(/\.\w+$/, '_captioned.mp4');
    await burnCaptions(segmentPath, srtPath, outputPath);
    
    // Cleanup temporary files
    await fs.unlink(audioPath);
    await fs.unlink(segmentPath);
    await fs.unlink(srtPath);
    
    return {
      videoPath: outputPath,
      captions: captions,
      transcript: transcript.text
    };
    
  } catch (error) {
    console.error('Error adding captions:', error);
    throw error;
  }
}