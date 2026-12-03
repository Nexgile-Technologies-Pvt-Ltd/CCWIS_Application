// Turns Maestro's JUnit report into the job summary (a table of flows) and an annotation for each
// failed flow, so the result shows on the workflow run without downloading the artifact.
// Usage: node maestro/ci/summary.js <report.xml> <platform>
const fs = require('node:fs');

const [file, platform = ''] = process.argv.slice(2);
const summaryFile = process.env.GITHUB_STEP_SUMMARY;
const write = (s) => (summaryFile ? fs.appendFileSync(summaryFile, s) : process.stdout.write(s));
const unescape = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const oneLine = (s) => unescape(s).replace(/\s+/g, ' ').trim();
const annotate = (s) => s.replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A');

if (!file || !fs.existsSync(file)) {
  write(`### ${platform} device tests\n\nNo Maestro report was written (the run stopped before the flows, see the log).\n`);
  console.log(`::error title=${platform} device tests::No Maestro report was written. The build or the device setup failed before the flows ran.`);
  process.exit(0);
}

const xml = fs.readFileSync(file, 'utf8');
const cases = [...xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)].map((m) => {
  const attrs = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], unescape(a[2])]));
  const body = m[3] ?? '';
  const failure = body.match(/<(failure|error)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/);
  const message = failure ? oneLine((failure[2].match(/message="([^"]*)"/) || [])[1] || failure[3] || 'Failed') : '';
  return { name: attrs.name || attrs.id || '?', time: Number(attrs.time || 0), failed: !!failure, message };
});

const passed = cases.filter((c) => !c.failed).length;
write(`### ${platform} device tests: ${passed} of ${cases.length} flows passed\n\n`);
write('| Flow | Result | Time | Detail |\n| --- | --- | --- | --- |\n');
for (const c of cases) {
  write(`| ${c.name} | ${c.failed ? 'Failed' : 'Passed'} | ${c.time.toFixed(0)} s | ${c.message.replace(/\|/g, '\\|').slice(0, 300)} |\n`);
  if (c.failed) console.log(`::error title=${platform}: ${c.name}::${annotate(c.message.slice(0, 1500))}`);
}
write('\nScreenshots, the screen recording and logs are in this run\'s artifact.\n');
