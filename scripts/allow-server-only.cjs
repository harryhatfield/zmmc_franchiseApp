// Lets command line scripts import modules marked `import "server-only"`.
// That guard exists to keep server code out of browser bundles; a script is
// already server side. Used only by npm scripts, never by the Next.js app.
const id = require.resolve("server-only");
require.cache[id] = { id, filename: id, loaded: true, exports: {} };
