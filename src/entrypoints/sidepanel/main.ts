import { browserPanelApi } from '../../lib/panel/api';
import { PanelController } from '../../lib/panel/controller';
import { renderPanel } from '../../lib/panel/views';

const root = document.getElementById('app')!;
const controller = new PanelController(browserPanelApi());
controller.subscribe(() => renderPanel(root, controller));
renderPanel(root, controller);
void controller.init();
window.addEventListener('unload', () => controller.dispose());
