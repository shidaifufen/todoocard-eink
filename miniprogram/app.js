import { initCloud } from './shared/miniplatform.js';
import { materialInbox } from './lib/materials.js';

App({
  onLaunch: initCloud,
  onShow(options) { materialInbox.receive(options); },
});
