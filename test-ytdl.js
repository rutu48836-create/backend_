import { exec } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fs from 'fs';

const execPromise = promisify(exec);
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function test() {
  try {
    const ytDlpPath = join(__dirname, 'yt-dlp.exe');
    
    console.log('Testing yt-dlp...');
    console.log('yt-dlp path:', ytDlpPath);
    console.log('File exists:', fs.existsSync(ytDlpPath));
    
    // Test 1: Get version
    console.log('\n1. Testing version...');
    const { stdout: version } = await execPromise(`"${ytDlpPath}" --version`);
    console.log('Version:', version.trim());
    
    // Test 2: Get video info
    console.log('\n2. Fetching video info...');
    const testUrl = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
    const command = `"${ytDlpPath}" --dump-json --skip-download "${testUrl}"`;
    
    const { stdout } = await execPromise(command, {
      maxBuffer: 10 * 1024 * 1024
    });
    
    const info = JSON.parse(stdout);
    
    console.log('\n✅ SUCCESS!');
    console.log('Title:', info.title);
    console.log('Duration:', info.duration, 'seconds');
    console.log('Channel:', info.uploader);
    console.log('Views:', info.view_count);
    
  } catch (error) {
    console.error('\n❌ ERROR:', error.message);
    if (error.stderr) {
      console.error('Error details:', error.stderr);
    }
  }
}

test();