'use strict';
const { createStore } = require('./lib/store');
const { createApp } = require('./app');

function startServer() {
  const store = createStore();
  const app = createApp({ store });
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        base: `http://127.0.0.1:${port}/api`,
        store,
        close: () =>
          new Promise((res, rej) => {
            server.closeAllConnections?.();
            server.close((err) => (err ? rej(err) : res()));
          }),
      });
    });
    server.on('error', reject);
  });
}

module.exports = { startServer };
