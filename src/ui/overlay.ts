import { renderScene } from './scene';
import '../core/global.d';

const root = document.getElementById('root') as HTMLElement;
root.style.height = '100%';
renderScene(root, 'plain');                       // until the main process says otherwise
window.overlayApi.onScene(s => renderScene(root, s));
