'use strict';
const { createStore } = require('./lib/store');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;
const DATA_FILE = process.env.DATA_FILE || undefined;

const store = createStore({ file: DATA_FILE });
const app = createApp({ store });

const server = app.listen(PORT, () => {
  console.log(`Incident platform listening on http://localhost:${server.address().port}`);
  if (DATA_FILE) console.log(`Persisting data to ${DATA_FILE}`);
});

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  try {
    store.flush(); // write any debounced changes before exit
  } catch (err) {
    console.error('final flush failed:', err.message);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('beforeExit', () => store.flush());
