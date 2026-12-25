const fs = require('fs');
const readline = require('readline');

const transcriptPath = 'C:\\Users\\Mohammad Ehtisham\\.gemini\\antigravity\\brain\\09f7229e-0794-4a86-9cc8-938b9a544b56\\.system_generated\\logs\\transcript_full.jsonl';

const fileStream = fs.createReadStream(transcriptPath);
const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

let lineNum = 0;

rl.on('line', (line) => {
  lineNum++;
  if (lineNum >= 2925 && lineNum <= 2938) {
    try {
      const parsed = JSON.parse(line);
      console.log(`\n=== LINE ${lineNum} (type=${parsed.type}, step=${parsed.step_index}) ===`);
      if (parsed.tool_calls) {
        console.log('Tool calls:', JSON.stringify(parsed.tool_calls, null, 2));
      }
      if (parsed.content) {
        console.log('Content snippet:', typeof parsed.content === 'string' ? parsed.content.substring(0, 500) : JSON.stringify(parsed.content).substring(0, 500));
      }
    } catch (e) {
      console.log(`Line ${lineNum}: error parsing`);
    }
  }
});

