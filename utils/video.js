// utils/video.js - Professional blurred background with multi-speaker caption support
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs/promises';
import { CAPTION_PRESETS } from './caption.js';
import { analyzeBrollPlacements, generateBrollImages, applyBrollsToVideo } from './broll.js';

const execPromise = promisify(exec);

export async function createShorts(videoPath, highlights, mode = 'auto', captionStyle = "default", enableBroll = false) {
  const shorts = [];
  const uploadsDir = path.dirname(videoPath);

  console.log('🎬 createShorts called with enableBroll:', enableBroll);

  for (let i = 0; i < highlights.length; i++) {
    const highlight = highlights[i];
    
    if (typeof highlight.startTime !== 'number' || typeof highlight.endTime !== 'number') {
      console.error(`Invalid highlight ${i}:`, highlight);
      continue;
    }

    const outputFilename = `short_${Date.now()}_${i}.mp4`;
    const outputPath = path.join(uploadsDir, outputFilename);

    try {
      console.log(`Creating short ${i + 1}/${highlights.length}...`);
      console.log(`Time range: ${highlight.startTime}s - ${highlight.endTime}s`);
      
      // Step 1: Extract segment with higher quality
      const tempSegment = path.join(uploadsDir, `temp_segment_${Date.now()}_${i}.mp4`);
      await extractSegment(videoPath, highlight.startTime, highlight.endTime, tempSegment);

      // Step 2: Convert to 9:16 with professional blurred background
      const temp916Path = path.join(uploadsDir, `temp_916_${Date.now()}_${i}.mp4`);
      await optimizeForShortsWithBlur(tempSegment, temp916Path);

      let finalVideoPath = temp916Path;
      let hasCaptions = false;
      let hasBrolls = false;
      let transcriptWords = null;

      // Step 3: Add captions with speaker detection
      if (process.env.ASSEMBLYAI_API_KEY) {
        try {
          console.log('Adding captions with speaker detection...');
          const result = await addCaptionsWithAssemblyAI(temp916Path, captionStyle, true);
          
          if (result.captionedPath) {
            finalVideoPath = result.captionedPath;
            hasCaptions = true;
            transcriptWords = result.transcriptWords;
            console.log('✅ Captions added successfully!');
            
            if (transcriptWords && transcriptWords.length > 0) {
              console.log(`📝 Got ${transcriptWords.length} transcript words for b-roll`);
            }
          }
        } catch (captionError) {
          console.warn('Caption generation failed:', captionError.message);
        }
      } else {
        console.log('⚠️ Skipping captions (ASSEMBLYAI_API_KEY not set)');
      }

      // Step 4: Add B-roll if enabled
      if (enableBroll) {
        console.log('🎬 B-roll is ENABLED - checking prerequisites...');
        
        if (!transcriptWords || transcriptWords.length === 0) {
          console.error('❌ Cannot add b-rolls: No transcript available!');
          console.log('💡 Make sure ASSEMBLYAI_API_KEY is set and captions are working');
        } else {
          try {
            console.log('🎬 Processing b-rolls...');
            
            const brollPlacements = await analyzeBrollPlacements(transcriptWords, {
              title: highlight.title,
              description: highlight.description,
              duration: highlight.endTime - highlight.startTime
            });

            console.log(`🎯 LLM identified ${brollPlacements.length} b-roll placement(s)`);

            if (brollPlacements.length > 0) {
              const brollsWithImages = await generateBrollImages(brollPlacements, uploadsDir);

              if (brollsWithImages.length > 0) {
                const brollVideoPath = path.join(uploadsDir, `temp_broll_${Date.now()}_${i}.mp4`);
                
                await applyBrollsToVideo(finalVideoPath, brollsWithImages, brollVideoPath);
                
                const previousPath = finalVideoPath;
                finalVideoPath = brollVideoPath;
                hasBrolls = true;
                
                console.log(`✅ Applied ${brollsWithImages.length} b-roll(s) successfully!`);
                
                if (previousPath !== temp916Path) {
                  await fs.unlink(previousPath).catch(() => {});
                }

                for (const broll of brollsWithImages) {
                  await fs.unlink(broll.imagePath).catch(() => {});
                }
              }
            }
          } catch (brollError) {
            console.error('❌ B-roll generation failed:', brollError.message);
          }
        }
      }

      // Step 5: Move final video to output
      if (finalVideoPath !== outputPath) {
        await fs.copyFile(finalVideoPath, outputPath);
      }

      // Clean up temp files
      try {
        await fs.unlink(tempSegment);
        await fs.unlink(temp916Path);
        if (finalVideoPath !== temp916Path && finalVideoPath !== outputPath) {
          await fs.unlink(finalVideoPath);
        }
      } catch (cleanupError) {
        console.warn('Cleanup warning:', cleanupError.message);
      }

      shorts.push({
        filename: outputFilename,
        path: `/uploads/${outputFilename}`,
        title: highlight.title,
        description: highlight.description,
        startTime: highlight.startTime,
        endTime: highlight.endTime,
        duration: highlight.endTime - highlight.startTime,
        hasCaptions: hasCaptions,
        hasBrolls: hasBrolls
      });

      console.log(`✅ Short ${i + 1} created${hasCaptions ? ' with captions' : ''}${hasBrolls ? ' and b-rolls' : ''}!`);

    } catch (error) {
      console.error(`Error creating short ${i + 1}:`, error.message);
      shorts.push({
        error: error.message,
        highlight: highlight
      });
    }
  }

  return shorts;
}

async function extractSegment(inputPath, startTime, endTime, outputPath) {
  const duration = endTime - startTime;
  
  if (duration <= 0 || duration > 60) {
    throw new Error(`Invalid duration: ${duration}s`);
  }
  
  // Higher quality extraction
  const command = `ffmpeg -ss ${startTime} -i "${inputPath}" -t ${duration} -c:v libx264 -preset medium -crf 18 -c:a aac -b:a 192k "${outputPath}"`;
  
  console.log('Extracting segment:', { startTime, duration });
  await execPromise(command);
  return outputPath;
}

async function optimizeForShortsWithBlur(inputPath, outputPath) {
  try {
    console.log('🎬 Converting to 9:16 with professional blurred background...');
    
    const tempBlur = inputPath.replace(/\.mp4$/, '_temp_blur.mp4');
    
    // Step 1: Create HIGH-QUALITY blurred background
    // Increased blur for better aesthetic, better quality settings
    const blurCommand = `ffmpeg -i "${inputPath}" \
      -vf "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=40:10,eq=brightness=0.05:saturation=1.2" \
      -c:v libx264 -preset medium -crf 20 \
      -an \
      "${tempBlur}"`;
    
    console.log('📐 Creating professional blurred background...');
    await execPromise(blurCommand);
    
    // Step 2: Overlay original video centered with better quality
    const overlayCommand = `ffmpeg -i "${tempBlur}" -i "${inputPath}" \
      -filter_complex "[1:v]scale=1080:1920:force_original_aspect_ratio=decrease[scaled]; \
      [0:v][scaled]overlay=(W-w)/2:(H-h)/2:shortest=1[outv]" \
      -map "[outv]" -map 1:a \
      -c:v libx264 -preset slow -crf 18 \
      -profile:v high -level:v 4.2 \
      -pix_fmt yuv420p \
      -c:a aac -b:a 192k -ar 48000 \
      -movflags +faststart \
      "${outputPath}"`;
    
    console.log('🎨 Overlaying content on blurred background...');
    await execPromise(overlayCommand);
    
    // Cleanup
    await fs.unlink(tempBlur);
    
    console.log('✅ Successfully converted to 9:16 with blurred background!');
    
  } catch (error) {
    console.error('Conversion failed:', error.message);
    throw error;
  }
  
  return outputPath;
}

async function addCaptionsWithAssemblyAI(videoPath, captionStyle = 'default', needTranscript = false) {
  const fetch = (await import('node-fetch')).default;
  
  const ASSEMBLYAI_API_KEY = process.env.ASSEMBLYAI_API_KEY;
  
  // Step 1: Extract audio
  const audioPath = videoPath.replace(/\.\w+$/, '_audio.mp3');
  await execPromise(`ffmpeg -i "${videoPath}" -vn -acodec libmp3lame -q:a 2 "${audioPath}"`);
  
  try {
    // Step 2: Upload audio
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

    // Step 3: Request transcription WITH SPEAKER DETECTION
    console.log('Requesting transcription with speaker detection...');
    const transcriptResponse = await fetch('https://api.assemblyai.com/v2/transcript', {
      method: 'POST',
      headers: {
        'authorization': ASSEMBLYAI_API_KEY,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        audio_url: upload_url,
        punctuate: true,
        format_text: true,
        speaker_labels: true  // ✅ Enable speaker detection!
      })
    });

    const { id } = await transcriptResponse.json();

    // Step 4: Poll for completion
    console.log('Waiting for transcription with speaker detection...');
    let transcript;
    let attempts = 0;
    while (attempts < 60) {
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
      attempts++;
    }

    if (!transcript.words || transcript.words.length === 0) {
      throw new Error('No transcription available');
    }

    console.log(`✅ Transcription complete: ${transcript.words.length} words`);
    
    // Check if multiple speakers detected
    const speakers = new Set(transcript.words.map(w => w.speaker).filter(Boolean));
    if (speakers.size > 1) {
      console.log(`🎤 Detected ${speakers.size} speakers - will use different colors!`);
    }

    // Step 5: Generate ASS file with speaker-based colors
    const assPath = videoPath.replace(/\.\w+$/, '.ass');
    await generateASSForShortsWithSpeakers(transcript.words, assPath, captionStyle);

    // Step 6: Burn captions into video
    const outputPath = videoPath.replace(/\.\w+$/, '_captioned.mp4');
    const escapedAssPath = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    
    const command = `ffmpeg -i "${videoPath}" -vf "ass='${escapedAssPath}'" -c:a copy "${outputPath}"`;
    
    await execPromise(command);

    // Cleanup
    await fs.unlink(audioPath);
    await fs.unlink(assPath);

    return {
      captionedPath: outputPath,
      transcriptWords: needTranscript ? transcript.words : null
    };
    
  } catch (error) {
    try {
      await fs.unlink(audioPath);
    } catch {}
    throw error;
  }
}

// Speaker color palette - different colors for different speakers
const SPEAKER_COLORS = {
  'A': '&H00FFFFFF',  // White
  'B': '&H0000FFFF',  // Yellow (BGR format)
  'C': '&H00FF00FF',  // Magenta
  'D': '&H0000FF00',  // Green
  'E': '&H00FF8C00',  // Orange
  'F': '&H00FF00FF',  // Cyan
};

async function generateASSForShortsWithSpeakers(words, outputPath, captionStyle = 'default') {
  const baseStyle = CAPTION_PRESETS[captionStyle] || CAPTION_PRESETS.default;
  console.log('🎨 Applying caption style with speaker detection:', captionStyle);

  // Create styles for each speaker
  let stylesSection = '';
  const speakers = [...new Set(words.map(w => w.speaker).filter(Boolean))];
  
  if (speakers.length > 1) {
    console.log(`🎤 Creating ${speakers.length} different caption styles for speakers`);
  }

  speakers.forEach((speaker, index) => {
    const speakerColor = SPEAKER_COLORS[speaker] || Object.values(SPEAKER_COLORS)[index % Object.keys(SPEAKER_COLORS).length];
    
    stylesSection += `Style: Speaker${speaker},${baseStyle.fontName},${baseStyle.fontSize},${speakerColor},&H000000FF,${baseStyle.outlineColor},${baseStyle.backColor},${baseStyle.bold},0,0,0,100,100,0,0,1,${baseStyle.outline},${baseStyle.shadow},${baseStyle.alignment},60,60,${baseStyle.marginV},1\n`;
  });

  // If no speakers detected, use default style
  if (speakers.length === 0) {
    stylesSection = `Style: Default,${baseStyle.fontName},${baseStyle.fontSize},${baseStyle.primaryColor},&H000000FF,${baseStyle.outlineColor},${baseStyle.backColor},${baseStyle.bold},0,0,0,100,100,0,0,1,${baseStyle.outline},${baseStyle.shadow},${baseStyle.alignment},60,60,${baseStyle.marginV},1\n`;
  }

  const header = `[Script Info]
Title: YouTube Shorts Captions
ScriptType: v4.00+
WrapStyle: 0
PlayResX: 1080
PlayResY: 1920
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${stylesSection}
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  let events = '';
  const wordsPerCaption = 3;
  
  for (let i = 0; i < words.length; i += wordsPerCaption) {
    const chunk = words.slice(i, i + wordsPerCaption);
    
    if (chunk.length === 0) continue;
    
    const startTime = chunk[0].start / 1000;
    const endTime = chunk[chunk.length - 1].end / 1000;
    const text = chunk.map(w => w.text).join(' ').toUpperCase();
    
    // Use speaker-specific style or default
    const speaker = chunk[0].speaker;
    const styleName = speaker ? `Speaker${speaker}` : 'Default';
    
    const start = formatASSTime(startTime);
    const end = formatASSTime(endTime);
    
    events += `Dialogue: 0,${start},${end},${styleName},,0,0,0,,${text}\n`;
  }
  
  await fs.writeFile(outputPath, header + events);
}

function formatASSTime(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const centisecs = Math.floor((seconds % 1) * 100);
  
  return `${hours}:${pad(minutes)}:${pad(secs)}.${pad(centisecs)}`;
}

function pad(num, length = 2) {
  return String(num).padStart(length, '0');
}