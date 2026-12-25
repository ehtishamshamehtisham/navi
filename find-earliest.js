const fs = require('fs');
const readline = require('readline');

const transcriptPath = 'C:\\Users\\Mohammad Ehtisham\\.gemini\\antigravity\\brain\\09f7229e-0794-4a86-9cc8-938b9a544b56\\.system_generated\\logs\\transcript.jsonl';

const fileStream = fs.createReadStream(transcriptPath);
const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

let lineNum = 0;
let earlyMatches = [];

rl.on('line', (line) => {
  lineNum++;
  if (line.includes('ORD-WN-94770') || line.includes('18:15:42')) {
    earlyMatches.push(lineNum);
  }
});

rl.on('close', () => {
  console.log('Matches for ORD-WN-94770 or 18:15:42:', earlyMatches);
});

