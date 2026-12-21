const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const manifestPath = path.join(root, "cloudfunctions", "quickstartFunctions", "data", "vocabulary-audio-v2.json");
const outputRoot = path.join(root, "output", "vocabulary-audio-v2");

const loadManifest = () => JSON.parse(fs.readFileSync(manifestPath, "utf8"));

const validateEntries = (entries, options = {}) => {
  const errors = [];
  let totalBytes = 0;
  const audioKeys = new Set();
  (entries || []).forEach((entry) => {
    if (!entry.audioKey || audioKeys.has(entry.audioKey)) errors.push(`Duplicate audioKey: ${entry.audioKey}`);
    audioKeys.add(entry.audioKey);
    if (!entry.text || !entry.kind || !entry.ownerKey) errors.push(`Incomplete audio plan: ${entry.audioKey}`);
    if (!String(entry.cloudPath || "").startsWith("vocabulary-audio/v2/")) errors.push(`Invalid cloud path: ${entry.audioKey}`);
    if (!String(entry.fileId || "").endsWith(String(entry.cloudPath || ""))) errors.push(`File ID mismatch: ${entry.audioKey}`);
    if (options.requireFiles === false) return;
    const filePath = path.resolve(entry.localPath || "");
    if (!filePath.startsWith(outputRoot)) {
      errors.push(`Audio escapes output root: ${entry.audioKey}`);
      return;
    }
    if (!fs.existsSync(filePath)) {
      errors.push(`Missing audio: ${entry.audioKey}`);
      return;
    }
    const content = fs.readFileSync(filePath);
    if (content.length < 1000) errors.push(`Audio too small: ${entry.audioKey}`);
    if (content.length !== Number(entry.bytes)) errors.push(`Byte count mismatch: ${entry.audioKey}`);
    if (crypto.createHash("sha256").update(content).digest("hex") !== entry.sha256) errors.push(`SHA-256 mismatch: ${entry.audioKey}`);
    if (!(Number(entry.durationMs) > 0)) errors.push(`Duration missing: ${entry.audioKey}`);
    totalBytes += content.length;
  });
  return { errors, totalBytes, count: audioKeys.size };
};

module.exports = {
  loadManifest,
  outputRoot,
  validateEntries,
};
