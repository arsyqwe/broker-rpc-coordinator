import { runWorker } from '../runWorker';
import { createPricingHandler, pricingManifest } from './pricing';
import wasmUrl from './pricing.wasm?url';

runWorker(pricingManifest, async () => createPricingHandler(await (await fetch(wasmUrl)).arrayBuffer()));
