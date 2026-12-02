import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sourceDir = join(here, "../../frontend/static/languages");
const targetDir = join(here, "../dist/static/languages");

// Word lists used by contest traces (see backend/src/contest/session-store.ts).
const languages = ["english.json", "english_10k.json"];

mkdirSync(targetDir, { recursive: true });
for (const file of languages) {
  copyFileSync(join(sourceDir, file), join(targetDir, file));
}
