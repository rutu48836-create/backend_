import fetch from 'node-fetch';
import dotenv from 'dotenv';
import fs from 'fs/promises';
import path from 'path';

dotenv.config();

/**
 * Analyzes video transcript to determine optimal b-roll placements
 */
export async function analyzeBrollPlacements(transcriptWords, highlightInfo) {
  console.log('🎬 Analyzing content for b-roll placements...');
  
  const apiKey = process.env.HUGGINGFACE_API_KEY;
  
  if (!apiKey) {
    console.warn('HUGGINGFACE_API_KEY not found, skipping b-roll');
    return [];
  }

  try {
    const transcript = transcriptWords
      .map(w => `[${(w.start / 1000).toFixed(1)}s] ${w.text}`)
      .join(' ');

    const prompt = `Analyze this short video transcript and identify 2-4 moments where b-roll images would enhance viewer engagement.

Video Title: ${highlightInfo.title}
Description: ${highlightInfo.description}
Duration: ${highlightInfo.duration}s

Transcript with timestamps:
${transcript}

For each b-roll moment, identify:
1. Start time (in seconds, from the timestamps)
2. Duration (2-5 seconds typically)
3. Image description (what visual would complement the narration)
4. Placement style (overlay, fullscreen, or picture-in-picture)

Guidelines:
- Place b-roll during explanations, stories, or key points
- Avoid placing during transitions or quick statements
- Image descriptions should be specific and visual
- Total b-roll should not exceed 40% of video duration

Respond ONLY with valid JSON:
{
  "brolls": [
    {
      "startTime": 5.2,
      "duration": 3.5,
      "imagePrompt": "professional laptop on desk with coding screen",
      "style": "overlay",
      "opacity": 0.8
    }
  ]
}`;

    const response = await fetch(
      'https://router.huggingface.co/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'deepseek-ai/DeepSeek-V3',
          messages: [
            {
              role: 'system',
              content: 'You are an expert video editor specializing in YouTube Shorts. You analyze transcripts and identify perfect moments for b-roll overlays. Always respond with valid JSON only.'
            },
            {
              role: 'user',
              content: prompt
            }
          ],
          max_tokens: 1000,
          temperature: 0.7
        })
      }
    );

    if (!response.ok) {
      console.error('B-roll analysis API error:', response.status);
      return [];
    }

    const result = await response.json();
    const responseText = result.choices?.[0]?.message?.content;
    
    if (!responseText) {
      console.warn('No b-roll analysis content received');
      return [];
    }

    const jsonMatch = responseText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.warn('Could not extract JSON from b-roll analysis');
      return [];
    }

    const parsed = JSON.parse(jsonMatch[0]);
    
    if (!parsed.brolls || !Array.isArray(parsed.brolls)) {
      console.warn('Invalid b-roll format');
      return [];
    }

    const validBrolls = parsed.brolls
      .filter(b => {
        const isValid = 
          typeof b.startTime === 'number' &&
          typeof b.duration === 'number' &&
          b.imagePrompt &&
          b.startTime >= 0 &&
          b.duration > 0 &&
          b.duration <= 8 &&
          (b.startTime + b.duration) <= highlightInfo.duration;
        
        if (!isValid) {
          console.warn('Skipping invalid b-roll:', b);
        }
        return isValid;
      })
      .map(b => ({
        ...b,
        style: b.style || 'overlay',
        opacity: b.opacity || 0.75
      }));

    console.log(`✅ Found ${validBrolls.length} valid b-roll placements`);
    return validBrolls;

  } catch (error) {
    console.error('B-roll analysis error:', error.message);
    return [];
  }
}

/**
 * Generates b-roll images - tries Replicate first, then HF as fallback
 */
export async function generateBrollImages(brollPlacements, outputDir) {
  if (!brollPlacements || brollPlacements.length === 0) {
    return [];
  }

  console.log(`🎨 Generating ${brollPlacements.length} b-roll images...`);
  
  const replicateKey = process.env.REPLICATE_API_TOKEN;
  const hfKey = process.env.HUGGINGFACE_API_KEY;
  
  if (!replicateKey && !hfKey) {
    console.warn('No API keys available (REPLICATE_API_TOKEN or HUGGINGFACE_API_KEY)');
    return [];
  }

  const generatedBrolls = [];

  for (let i = 0; i < brollPlacements.length; i++) {
    const broll = brollPlacements[i];
    
    try {
      console.log(`\n🎨 Generating image ${i + 1}/${brollPlacements.length}`);
      console.log(`   Prompt: "${broll.imagePrompt}"`);
      
      let imageBuffer = null;
      
      // Try Replicate first (more reliable)
      if (replicateKey) {
        console.log('   Using Replicate API...');
        imageBuffer = await generateWithReplicate(broll.imagePrompt, replicateKey);
      }
      
      // Fallback to Hugging Face if Replicate fails or unavailable
      if (!imageBuffer && hfKey) {
        console.log('   Falling back to Hugging Face API...');
        imageBuffer = await generateWithHuggingFace(broll.imagePrompt, hfKey);
      }

      if (!imageBuffer) {
        console.error(`❌ Image generation failed for b-roll ${i + 1}`);
        continue;
      }

      // Save image
      const imagePath = path.join(outputDir, `broll_${Date.now()}_${i}.png`);
      await fs.writeFile(imagePath, imageBuffer);
      
      generatedBrolls.push({
        ...broll,
        imagePath: imagePath
      });

      console.log(`✅ Successfully saved b-roll image ${i + 1}`);
      
      // Rate limiting delay
      if (i < brollPlacements.length - 1) {
        console.log('   ⏳ Waiting 3s before next generation...');
        await new Promise(resolve => setTimeout(resolve, 3000));
      }

    } catch (error) {
      console.error(`❌ Error generating b-roll ${i + 1}:`, error.message);
    }
  }

  console.log(`\n🎉 Generated ${generatedBrolls.length}/${brollPlacements.length} b-roll images successfully`);
  return generatedBrolls;
}

/**
 * Generate image using Replicate API (FLUX Schnell)
 */
async function generateWithReplicate(prompt, apiKey) {
  try {
    const enhancedPrompt = `${prompt}, professional, high quality, detailed, cinematic, 4k`;
    
    // Start prediction
    const response = await fetch('https://api.replicate.com/v1/predictions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        version: 'black-forest-labs/flux-schnell',
        input: {
          prompt: enhancedPrompt,
          num_outputs: 1,
          aspect_ratio: '1:1',
          output_format: 'png',
          output_quality: 90
        }
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.log(`   Replicate error: ${error.substring(0, 100)}`);
      return null;
    }

    let prediction = await response.json();
    
    // Poll for completion
    const maxAttempts = 60; // 60 seconds max
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (prediction.status === 'succeeded') {
        // Download the image
        const imageUrl = prediction.output[0];
        const imageResponse = await fetch(imageUrl);
        if (imageResponse.ok) {
          const buffer = await imageResponse.buffer();
          console.log(`   ✅ Replicate success! ${(buffer.length / 1024).toFixed(1)} KB`);
          return buffer;
        }
        return null;
      } else if (prediction.status === 'failed') {
        console.log(`   Replicate failed: ${prediction.error}`);
        return null;
      }
      
      // Wait and check again
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      const statusResponse = await fetch(
        `https://api.replicate.com/v1/predictions/${prediction.id}`,
        {
          headers: { 'Authorization': `Bearer ${apiKey}` }
        }
      );
      prediction = await statusResponse.json();
    }
    
    console.log('   Replicate timeout');
    return null;
    
  } catch (error) {
    console.log(`   Replicate error: ${error.message}`);
    return null;
  }
}

/**
 * Generate image using Hugging Face (DeepSeek for text-to-image via chat)
 * Since direct image APIs are deprecated, we'll use a workaround
 */
async function generateWithHuggingFace(prompt, apiKey) {
  try {
    // Use Pollinations.ai (free, no API key needed) as HF alternative
    const enhancedPrompt = encodeURIComponent(`${prompt}, professional, high quality, 4k`);
    const imageUrl = `https://image.pollinations.ai/prompt/${enhancedPrompt}?width=1024&height=1024&nologo=true`;
    
    console.log('   Using Pollinations.ai (free alternative)...');
    
    const response = await fetch(imageUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0'
      },
      timeout: 60000
    });
    
    if (response.ok) {
      const buffer = await response.buffer();
      if (buffer.length > 1000) {
        console.log(`   ✅ Pollinations success! ${(buffer.length / 1024).toFixed(1)} KB`);
        return buffer;
      }
    }
    
    console.log(`   Pollinations failed: HTTP ${response.status}`);
    return null;
    
  } catch (error) {
    console.log(`   Error: ${error.message}`);
    return null;
  }
}

/**
 * Applies b-roll overlays to a video using FFmpeg
 */
export async function applyBrollsToVideo(videoPath, brollsWithImages, outputPath) {
  if (!brollsWithImages || brollsWithImages.length === 0) {
    console.log('No b-rolls to apply');
    return videoPath;
  }

  console.log(`\n🎬 Applying ${brollsWithImages.length} b-roll(s) to video...`);
  
  const { exec } = await import('child_process');
  const { promisify } = await import('util');
  const execPromise = promisify(exec);

  try {
    // Build FFmpeg inputs
    let inputs = `-i "${videoPath}"`;
    brollsWithImages.forEach((broll, i) => {
      inputs += ` -i "${broll.imagePath}"`;
    });

    // Build filter complex
    let filterParts = [];
    let currentLabel = '0:v';
    
    brollsWithImages.forEach((broll, i) => {
      const imageInput = `${i + 1}:v`;
      const outputLabel = i === brollsWithImages.length - 1 ? 'out' : `v${i}`;
      
      // Scale and pad image to 1080x1920
      const scalePart = `[${imageInput}]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2[img${i}]`;
      filterParts.push(scalePart);
      
      // Create overlay based on style
      let overlayPart;
      const startTime = broll.startTime.toFixed(2);
      const endTime = (broll.startTime + broll.duration).toFixed(2);
      
      if (broll.style === 'fullscreen') {
        overlayPart = `[${currentLabel}][img${i}]overlay=0:0:enable='between(t,${startTime},${endTime})'[${outputLabel}]`;
      } else if (broll.style === 'picture-in-picture') {
        const pipLabel = `pip${i}`;
        const pipScale = `[img${i}]scale=iw*0.2:ih*0.2[${pipLabel}]`;
        filterParts.push(pipScale);
        overlayPart = `[${currentLabel}][${pipLabel}]overlay=W-w-30:30:enable='between(t,${startTime},${endTime})'[${outputLabel}]`;
      } else {
        const opacity = broll.opacity || 0.75;
        const alphaLabel = `alpha${i}`;
        const alphaFilter = `[img${i}]format=rgba,colorchannelmixer=aa=${opacity}[${alphaLabel}]`;
        filterParts.push(alphaFilter);
        overlayPart = `[${currentLabel}][${alphaLabel}]overlay=0:0:enable='between(t,${startTime},${endTime})'[${outputLabel}]`;
      }
      
      filterParts.push(overlayPart);
      currentLabel = outputLabel;
    });

    const filterComplex = filterParts.join(';');
    
    console.log(`   Building FFmpeg command...`);
    
    const command = `ffmpeg ${inputs} -filter_complex "${filterComplex}" -map "[out]" -map 0:a? -c:v libx264 -preset medium -crf 23 -c:a copy -y "${outputPath}"`;
    
    console.log('   ⚙️  Executing FFmpeg...');
    await execPromise(command, { maxBuffer: 10 * 1024 * 1024 });
    
    console.log('✅ B-rolls applied successfully!');
    return outputPath;

  } catch (error) {
    console.error('❌ Error applying b-rolls:', error.message);
    if (error.stderr) {
      console.error('FFmpeg stderr:', error.stderr.substring(0, 500));
    }
    throw error;
  }
}