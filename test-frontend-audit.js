const fs = require('fs');
const path = require('path');

const pages = [
  { name: 'index.html', file: 'public/index.html' },
  { name: 'free-website.html', file: 'public/free-website.html' },
  { name: 'application.html', file: 'public/application.html' },
  { name: 'admin.html', file: 'public/admin.html' },
];

console.log('================================================================');
console.log('            WEBNAVI FRONTEND & UI STATIC AUDIT');
console.log('================================================================\n');

for (const p of pages) {
  const content = fs.readFileSync(p.file, 'utf8');
  console.log(`Auditing ${p.name} (Length: ${content.length} bytes):`);

  // Extract all href links
  const hrefMatches = content.match(/href="([^"]*)"/g) || [];
  const hrefs = hrefMatches.map(h => h.replace(/href="|"/g, ''));

  // Extract all button IDs and onclicks
  const btnMatches = content.match(/<button[^>]*>/g) || [];
  const formMatches = content.match(/<form[^>]*>/g) || [];
  const scriptTags = content.match(/<script[^>]*src="([^"]*)"/g) || [];

  console.log(`  - Total <a> links: ${hrefs.length}`);
  console.log(`  - Total <button> elements: ${btnMatches.length}`);
  console.log(`  - Total <form> elements: ${formMatches.length}`);
  console.log(`  - External script tags: ${scriptTags.map(s => s.replace(/.*src="|"/g, '')).join(', ') || 'None (Inline only)'}`);

  // Check for dead or empty links (e.g. href="" or href="#")
  const deadLinks = hrefs.filter(h => h === '' || h === '#');
  if (deadLinks.length > 0) {
    console.log(`  ⚠️ Notice: Found ${deadLinks.length} empty or '#' placeholder links.`);
  }

  // Check unique outbound/internal targets
  const uniqueHrefs = [...new Set(hrefs)];
  console.log(`  - Unique Link Targets: ${uniqueHrefs.join(', ')}`);
  console.log('----------------------------------------------------------------');
}

