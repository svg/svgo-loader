const { stat } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { optimize } = require('svgo');

const versions = new Map();

async function readConfig(file, stats) {
  // A watch rebuild reuses both the ES module and CommonJS caches.
  const version = `${stats.mtimeMs}-${stats.ctimeMs}-${stats.size}`;
  if (versions.has(file) && versions.get(file) !== version) {
    delete require.cache[require.resolve(file)];
  }
  versions.set(file, version);
  const url = pathToFileURL(file);
  url.searchParams.set('version', version);
  const { default: config } = await import(url.href);
  if (config == null || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error(`Invalid config file "${file}"`);
  }
  return config;
}

async function loadConfig(loader, configFile) {
  if (configFile === false) return;
  if (typeof configFile === 'string') {
    const file = path.resolve(loader.context, configFile);
    const stats = await stat(file).catch((error) => {
      loader.addMissingDependency(file);
      throw error;
    });
    loader.addDependency(file);
    return readConfig(file, stats);
  }

  // Match SVGO's search order. A new, higher-priority config must also
  // invalidate a cached module, even when there is no config yet.
  let dir = loader.context;
  while (true) {
    for (const ext of ['js', 'mjs', 'cjs']) {
      const file = path.join(dir, `svgo.config.${ext}`);
      const stats = await stat(file).catch(() => null);
      if (stats?.isFile()) {
        loader.addDependency(file);
        return readConfig(file, stats);
      }
      loader.addMissingDependency(file);
    }
    const parent = path.dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

async function loader(source) {
  const { configFile, ...options } = this.getOptions();
  const config = await loadConfig(this, configFile);
  const result = optimize(source, {
    path: this.resourcePath,
    ...config,
    ...options,
  });
  return result.data;
}

module.exports = function (source) {
  const callback = this.async();
  loader
    .call(this, source)
    .then((result) => callback(null, result))
    .catch((error) => callback(error));
};
