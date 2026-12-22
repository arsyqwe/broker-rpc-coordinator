import { runWorker } from '../runWorker';
import { currencyManifest, handleJsonRpc } from './currency';

runWorker(currencyManifest, () => handleJsonRpc);
