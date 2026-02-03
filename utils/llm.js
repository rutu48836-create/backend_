
import fetch from 'node-fetch';
import dotenv from 'dotenv';

dotenv.config();

export async function analyzeContent(videoInfo, numShorts = 3) {
  console.log('Analyzing content with LLM...');
  
  const apiKey = process.env.HUGGINGFACE_API_KEY;
  
  if (!apiKey) {
    console.warn('HUGGINGFACE_API_KEY not found, using fallback segments');
    return createFallbackSegments(videoInfo.duration, numShorts);
  }

  try {
    const prompt = `Analyze this YouTube video and identify ${numShorts} interesting segments that would make great YouTube Shorts (under 60 seconds each).

Video Title: ${videoInfo.title}
Duration: ${videoInfo.duration} seconds
Description: ${videoInfo.description || 'N/A'}
${videoInfo.transcript ? `Transcript: ${videoInfo.transcript.substring(0, 2000)}` : ''}

For each segment, provide:
1. Start time (in seconds)
2. End time (in seconds, max 60 seconds duration)
3. A catchy title
4. Brief description

Respond ONLY with valid JSON in this exact format:
{
  "segments": [
    {
      "startTime": 0,
      "endTime": 45,
      "title": "Amazing Moment",
      "description": "Description here"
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
              content: 'You are a helpful assistant that analyzes videos and identifies interesting segments. Always respond with valid JSON only.'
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
      const errorText = await response.text();
      console.error('Hugging Face API Error:', response.status, errorText);
      throw new Error(`API returned ${response.status}: ${errorText}`);
    }

    const result = await response.json();
    console.log('LLM Response:', JSON.stringify(result, null, 2));

    // Extract content from OpenAI-compatible format
    let responseText;
    if (result.choices && result.choices[0] && result.choices[0].message) {
      responseText = result.choices[0].message.content;
      console.log('Extracted content:', responseText);
    } else {
      console.warn('Unexpected response format:', JSON.stringify(result, null, 2));
      throw new Error('Invalid response format');
    }
    
    if (!responseText) {
      console.warn('No content in response');
      throw new Error('Empty response content');
    }

    // Extract JSON from response
    let jsonMatch = responseText.match(/\{[\s\S]*\}/);
    
    if (!jsonMatch) {
      console.warn('Could not find JSON in LLM response, using fallback');
      return createFallbackSegments(videoInfo.duration, numShorts);
    }

    const parsed = JSON.parse(jsonMatch[0]);
    
    if (!parsed.segments || !Array.isArray(parsed.segments)) {
      console.warn('Invalid segments format, using fallback');
      return createFallbackSegments(videoInfo.duration, numShorts);
    }

    // Validate and fix segments
    const validSegments = parsed.segments.map(seg => ({
      startTime: typeof seg.startTime === 'number' ? seg.startTime : 0,
      endTime: typeof seg.endTime === 'number' ? seg.endTime : 45,
      title: seg.title || 'Highlight',
      description: seg.description || 'Interesting segment'
    })).filter(seg => {
      // Ensure valid duration
      const duration = seg.endTime - seg.startTime;
      return duration > 5 && duration <= 60 && seg.startTime >= 0 && seg.endTime <= videoInfo.duration;
    });

    if (validSegments.length === 0) {
      console.warn('No valid segments found, using fallback');
      return createFallbackSegments(videoInfo.duration, numShorts);
    }

    console.log('Created segments:', validSegments);
    return validSegments;

  } catch (error) {
    console.error('LLM Analysis Error:', error.message);
    console.warn('Using fallback segments');
    return createFallbackSegments(videoInfo.duration, numShorts);
  }
}

function createFallbackSegments(totalDuration, numShorts) {
  const segments = [];
  const segmentDuration = 45; // 45 seconds per short
  const interval = Math.floor(totalDuration / (numShorts + 1));

  for (let i = 0; i < numShorts; i++) {
    const startTime = Math.min(interval * (i + 1), totalDuration - segmentDuration);
    const endTime = Math.min(startTime + segmentDuration, totalDuration);
    
    // IMPORTANT: Use startTime and endTime (not start/end)
    segments.push({
      startTime: startTime,  // Fixed from 'start'
      endTime: endTime,      // Fixed from 'end'
      title: `Highlight ${i + 1}`,
      description: `Auto-generated segment ${i + 1} from the video`
    });
  }

  console.log('Created fallback segments:', segments);
  return segments;
}