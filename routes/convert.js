
import express from 'express';
import { downloadVideo, getVideoInfo } from '../utils/youtube.js';
import { analyzeContent } from '../utils/llm.js';
import { createShorts } from '../utils/video.js';

const router = express.Router();

router.post('/', async (req, res) => {
  try {
    const { youtubeUrl, numShorts = 3, mode = 'auto', captionStyle = "default", Broll } = req.body;
    
    if (!youtubeUrl) {
      return res.status(400).json({ error: 'YouTube URL is required' });
    }

    // ✅ FIX 1: Proper b-roll enabling logic
    let enableBroll = false;
    
    if (Broll === 'Auto') {
      enableBroll = true;
      console.log('✅ B-roll enabled by user');
    } else {
      console.log('⚠️ B-roll disabled (user selected:', Broll, ')');
    }

    console.log('Processing video:', youtubeUrl);
    console.log('Caption style:', captionStyle);
    console.log('B-roll enabled:', enableBroll); // ✅ Debug log

    // Step 1: Get video info and transcript
    console.log('Step 1: Getting video info...');
    const videoInfo = await getVideoInfo(youtubeUrl);
    
    // Step 2: Download video
    console.log('Step 2: Downloading video...');
    const videoPath = await downloadVideo(youtubeUrl);
    
    // Step 3: Analyze content with LLM
    console.log('Step 3: Analyzing content with LLM...');
    const highlights = await analyzeContent(videoInfo, numShorts);
    
    // Step 4: Create short clips with b-roll support
    console.log('Step 4: Creating shorts...');
    const shorts = await createShorts(
      videoPath, 
      highlights, 
      mode,
      captionStyle,
      enableBroll  // ✅ Pass the boolean flag
    );

    res.json({
      success: true,
      videoTitle: videoInfo.title,
      shorts: shorts,
      videoDescription: videoInfo.description
    });

  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ 
      error: 'Failed to convert video',
      message: error.message 
    });
  }
});

export default router;