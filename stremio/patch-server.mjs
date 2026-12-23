// Patch Stremio server.js v4.21.1 so HLS v2 audio/video segments use the
// playlist timeline after a seek. Upstream resets fragment tfdt to the local
// seek base, which makes hls.js buffer audio at the wrong time and stall.
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
if (!file) throw Error("Usage: node patch-server.mjs /opt/stremio/server.js");
let source = readFileSync(file, "utf8");
if (source.includes("baseMediaDecodeTime: sidx.earliestPresentationTime + baseTime"))
  process.exit(0);

function replaceOnce(search, replacement) {
  const index = source.indexOf(search);
  if (index < 0) throw Error("Patch target not found: " + search.slice(0, 60));
  source = source.slice(0, index) + replacement + source.slice(index + search.length);
}

replaceOnce(
  "let convertOptions = null, convertProcess = null, sequenceNumber = null;",
  "let convertOptions = null, convertProcess = null, sequenceNumber = null, baseTime = 0;",
);
replaceOnce(
  "async function seek(targetSequenceNumber, blank) {\n            debug(`seek:started:${targetSequenceNumber}`);\n            const seekSequenceNumber = mediaSegments.has(targetSequenceNumber - 1) ? targetSequenceNumber - 1 : targetSequenceNumber, seekMediaSegment = mediaSegments.get(seekSequenceNumber), seekConvertProcess = spawnConvertProcess({",
  "async function seek(targetSequenceNumber, blank) {\n            debug(`seek:started:${targetSequenceNumber}`);\n            const seekSequenceNumber = mediaSegments.has(targetSequenceNumber - 1) ? targetSequenceNumber - 1 : targetSequenceNumber, seekMediaSegment = mediaSegments.get(seekSequenceNumber);\n            baseTime = seekMediaSegment.seekTime;\n            const seekConvertProcess = spawnConvertProcess({",
);
source = source.replaceAll(
  "baseMediaDecodeTime: sidx.earliestPresentationTime,",
  "baseMediaDecodeTime: sidx.earliestPresentationTime + baseTime,",
);
writeFileSync(file, source);
console.log("Patched", file);
