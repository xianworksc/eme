// Copies the face-api.js model weights used for face registration/attendance
// from node_modules into public/models/face-api so Vite serves them as static
// files (no CDN needed). Runs automatically on install, dev and build.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "node_modules", "@vladmandic", "face-api", "model");
const target = path.join(root, "public", "models", "face-api");

const MODELS = ["tiny_face_detector_model", "face_landmark_68_model", "face_recognition_model"];

if (!fs.existsSync(source)) {
  console.warn("[face-models] @vladmandic/face-api is not installed; skipping model copy.");
  process.exit(0);
}

fs.mkdirSync(target, { recursive: true });

let copied = 0;
for (const model of MODELS) {
  for (const file of [`${model}-weights_manifest.json`, `${model}.bin`]) {
    const from = path.join(source, file);
    const to = path.join(target, file);
    if (!fs.existsSync(from)) {
      console.warn(`[face-models] missing ${file}`);
      continue;
    }
    if (fs.existsSync(to) && fs.statSync(to).size === fs.statSync(from).size) continue;
    fs.copyFileSync(from, to);
    copied += 1;
  }
}

console.log(`[face-models] ready in public/models/face-api (${copied} file(s) updated).`);
