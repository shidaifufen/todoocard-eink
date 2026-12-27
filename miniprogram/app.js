import { materialInbox } from './lib/materials.js';

App({
  onShow(options) { materialInbox.receive(options); },
});
