import { runWorker } from '../runWorker';
import { createDocumentsHandler, documentsManifest } from './documents';
import source from './documents.py?raw';

runWorker(documentsManifest, async (assetBase) => {
  const indexURL = new URL('pyodide/', assetBase).href;
  const { loadPyodide } = await import(/* @vite-ignore */ `${indexURL}pyodide.mjs`);
  return createDocumentsHandler(await loadPyodide({ indexURL }), source);
});
