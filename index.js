// One extension and one UI; implementation lives in responsibility-specific modules.
import {getSceneConnectionSettings} from './src/app/bootstrap.js';

import { startBacklog } from './src/ui/bundled-backlog.js';
startBacklog(getSceneConnectionSettings);
