// utils/youtube.js - Fixed for format selection issues
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const execPromise = promisify(exec);

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Get the correct yt-dlp path
const YT_DLP_PATH = process.platform === 'win32' 
  ? path.join(__dirname, '..', 'yt-dlp.exe')
  : 'yt-dlp';

export async function getVideoInfo(youtubeUrl) {
  try {
    const videoId = extractVideoId(youtubeUrl);
    
    console.log('Fetching video info with yt-dlp...');
    console.log('Video ID:', videoId);
    
    // FIXED: Removed format specification from info gathering
    const command = `"${YT_DLP_PATH}" \
      --extractor-args "youtube:player_client=android" \
      --no-check-certificate \
      --dump-json \
      --skip-download \
      "https://www.youtube.com/watch?v=${videoId}"`;
    
    const { stdout, stderr } = await execPromise(command, {
      maxBuffer: 1024 * 1024 * 10 // 10MB buffer for JSON
    });
    
    if (stderr && !stderr.includes('WARNING')) {
      console.log('yt-dlp info:', stderr);
    }
    
    const info = JSON.parse(stdout);
    
    console.log('Video Title:', info.title);
    console.log('Video Duration:', info.duration, 'seconds');
    
    // Get transcript/subtitles if available
    let transcript = '';
    if (info.subtitles || info.automatic_captions) {
      try {
        transcript = await getTranscript(videoId);
      } catch (e) {
        console.log('Could not get transcript:', e.message);
      }
    }
    
    return {
      title: info.title,
      description: info.description || '',
      duration: info.duration,
      transcript: transcript,
      videoId: videoId
    };
    
  } catch (error) {
    console.error('Get video info error:', error.message);
    throw new Error('Failed to get video info: ' + error.message);
  }
}

export async function downloadVideo(youtubeUrl) {
  try {
    const videoId = extractVideoId(youtubeUrl);
    const uploadsDir = path.join(__dirname, '..', 'uploads');
    
    // Ensure uploads directory exists
    await fs.mkdir(uploadsDir, { recursive: true });
    
    const outputPath = path.join(uploadsDir, `${videoId}.mp4`);
    
    console.log('Downloading video with yt-dlp...');
    console.log('Output path:', outputPath);
    
    // FIXED: Use Android client (more reliable) and flexible format selection
    // Try multiple format strategies in order of preference
    const formatStrategies = [
      // Strategy 1: Best quality MP4 combo (preferred)
      'bestvideo[ext=mp4][height<=1080]+bestaudio[ext=m4a]/best[ext=mp4][height<=1080]',
      // Strategy 2: Any best MP4
      'best[ext=mp4]/best',
      // Strategy 3: Just get the best available (any format)
      'best'
    ];
    
    let lastError = null;
    
    for (let i = 0; i < formatStrategies.length; i++) {
      const formatStr = formatStrategies[i];
      console.log(`Trying format strategy ${i + 1}/${formatStrategies.length}: ${formatStr}`);
      
      try {
        const command = `"${YT_DLP_PATH}" \
          --extractor-args "youtube:player_client=android" \
          --no-check-certificate \
          -f "${formatStr}" \
          --merge-output-format mp4 \
          --no-playlist \
          --progress \
          --newline \
          -o "${outputPath}" \
          "https://www.youtube.com/watch?v=${videoId}"`;
        
        const { stdout, stderr } = await execPromise(command, {
          maxBuffer: 1024 * 1024 * 100 // 100MB buffer
        });
        
        if (stderr && !stderr.includes('WARNING')) {
          console.log('Download info:', stderr);
        }
        
        // Verify file exists
        await fs.access(outputPath);
        console.log(`✅ Video downloaded successfully using strategy ${i + 1}!`);
        return outputPath;
        
      } catch (error) {
        console.log(`Strategy ${i + 1} failed:`, error.message);
        lastError = error;
        
        // Clean up partial download if it exists
        try {
          await fs.unlink(outputPath);
        } catch {}
        
        // Continue to next strategy
        continue;
      }
    }
    
    // If all strategies failed, throw the last error
    throw new Error(`All download strategies failed. Last error: ${lastError.message}`);
    
  } catch (error) {
    console.error('Download video error:', error);
    throw new Error('Failed to download video: ' + error.message);
  }
}

async function getTranscript(videoId) {
  try {
    const uploadsDir = path.join(__dirname, '..', 'uploads');
    const subtitlePath = path.join(uploadsDir, `${videoId}.en.vtt`);
    
    // Try to download English subtitles
    const command = `"${YT_DLP_PATH}" \
      --extractor-args "youtube:player_client=android" \
      --no-check-certificate \
      --skip-download \
      --write-auto-sub \
      --write-sub \
      --sub-lang en \
      --sub-format vtt \
      --convert-subs srt \
      -o "${path.join(uploadsDir, videoId)}" \
      "https://www.youtube.com/watch?v=${videoId}"`;
    
    await execPromise(command);
    
    // Read the subtitle file
    try {
      const srtPath = path.join(uploadsDir, `${videoId}.en.srt`);
      const content = await fs.readFile(srtPath, 'utf-8');
      
      // Clean up subtitle file
      await fs.unlink(srtPath).catch(() => {});
      
      // Parse SRT to plain text
      const lines = content.split('\n');
      const textLines = [];
      
      for (const line of lines) {
        // Skip line numbers and timestamps
        if (line.match(/^\d+$/) || line.match(/\d{2}:\d{2}:\d{2}/)) {
          continue;
        }
        if (line.trim()) {
          textLines.push(line.trim());
        }
      }
      
      return textLines.join(' ');
    } catch (readError) {
      console.log('Could not read subtitle file:', readError.message);
      return '';
    }
    
  } catch (error) {
    console.log('Transcript extraction failed:', error.message);
    return '';
  }
}

function extractVideoId(url) {
  // Handle various YouTube URL formats
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([^&\n?#]+)/,
    /^([a-zA-Z0-9_-]{11})$/ // Direct video ID
  ];
  
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) {
      return match[1];
    }
  }
  
  throw new Error('Invalid YouTube URL');
}