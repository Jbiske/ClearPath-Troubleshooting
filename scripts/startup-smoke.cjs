// Exercise the production ASAR main, preload, renderer and IPC with an isolated profile.
// This harness is outside the packaged application. It never initiates a live scan.
const {app, dialog} = require('electron');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const [profile, archive] = process.argv.slice(2);
if (!profile || !archive) throw new Error('Run npm run smoke:bundle.');
app.setPath('userData', profile);
const metadata = require(path.join(archive, 'package.json'));
app.setVersion(metadata.version);

function fail(error) {
  console.error(error);
  app.exit(1);
}
dialog.showErrorBox = (title, message) => fail(new Error(title + ' ' + message));
setTimeout(() => fail(new Error('Startup timed out.')), 45000);
app.once('browser-window-created', (_, win) => {
  win.webContents.on('preload-error', (_, file, error) => fail(error));
  win.webContents.on('render-process-gone', (_, details) => fail(new Error(details.reason)));
  win.webContents.once('did-finish-load', async () => {
    try {
      assert.equal(app.getPath('userData'), profile);
      const state = await win.webContents.executeJavaScript(`(async () => {
        const api = window.clearpath;
        const session = await api.getSession();
        const plan = await api.getPlan({mode:'general', problemDescription:'', hours:24});
        return {
          version:session.version, categories:plan.categories, node:typeof require,
          history:(await api.loadScans()).length, performance:(await api.getPerformanceHistory()).length,
          displayed:document.getElementById('version').textContent
        };
      })()`);
      assert.deepEqual(state, {
        version:metadata.version, categories:['applications','windows-update','networking','system'],
        node:'undefined', history:0, performance:0, displayed:'Desktop · v' + metadata.version
      });
      // A second instance that exits before creating a window must not count as success.
      fs.writeFileSync(path.join(profile, 'startup-ok'), metadata.version);
      app.exit(0);
    } catch (error) { fail(error); }
  });
});
import(pathToFileURL(path.join(archive, metadata.main)).href).catch(fail);
