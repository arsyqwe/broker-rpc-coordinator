// Copies the Python runtime out of node_modules so the site serves it itself (no CDN needed).
import { copyFileSync, mkdirSync } from 'node:fs';

const files = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
mkdirSync('public/pyodide', { recursive: true });
for (const file of files) copyFileSync(`node_modules/pyodide/${file}`, `public/pyodide/${file}`);
console.log(`Copied ${files.length} Pyodide files to public/pyodide`);
