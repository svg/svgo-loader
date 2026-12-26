const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const webpack = require('webpack');

const basic = require('./example/basic/webpack.config.js');
const externalConfig = require('./example/external-config/webpack.config.js');
const svgoError = require('./example/svgo-error/webpack.config.js');

function buildWebpack(config) {
  const compiler = webpack(config);
  return new Promise((resolve, reject) => {
    compiler.run((error, result) => {
      if (error) {
        reject(error);
      } else {
        resolve(result);
      }
    });
  });
}

// Override default serializer to avoid SVG snapshot file being stringified
const identitySerializer = (value) => value;

test('basic', async (t) => {
  const result = await buildWebpack(basic);
  t.assert.equal(result.hasErrors(), false);
  const output = await fs.readFile(
    path.join(__dirname, 'example', 'basic', 'dist', 'SVG_logo.svg'),
    'utf8',
  );
  t.assert.fileSnapshot(output, 'snapshots/basic.svg', {
    serializers: [identitySerializer],
  });
});

test('external-config', async (t) => {
  const result = await buildWebpack(externalConfig);
  t.assert.equal(result.hasErrors(), false);
  t.assert.ok(
    result.compilation.fileDependencies.has(
      path.join(externalConfig.context, 'svgo.config.js'),
    ),
  );
  const output = await fs.readFile(
    path.join(__dirname, 'example', 'external-config', 'dist', 'SVG_logo.svg'),
    'utf8',
  );
  t.assert.fileSnapshot(output, 'snapshots/external-config.svg', {
    serializers: [identitySerializer],
  });
});

test('tracks config changes and nearer config files', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'svgo-loader-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const src = path.join(root, 'src');
  await fs.mkdir(src);
  await fs.writeFile(path.join(src, 'icon.svg'), '<svg><!--marker--></svg>');
  const config = path.join(root, 'svgo.config.cjs');
  const nearer = path.join(src, 'svgo.config.mjs');
  await fs.writeFile(config, 'module.exports = {plugins: []}');

  async function build() {
    const result = await buildWebpack({
      mode: 'development',
      context: root,
      entry: './src/icon.svg',
      module: {
        rules: [
          {
            test: /\.svg$/,
            type: 'asset/resource',
            loader: require.resolve('./index.js'),
          },
        ],
      },
      output: {
        path: path.join(root, 'dist'),
        assetModuleFilename: '[name][ext]',
      },
    });
    t.assert.equal(result.hasErrors(), false);
    return result.compilation;
  }
  const output = () => fs.readFile(path.join(root, 'dist', 'icon.svg'), 'utf8');
  const first = await build();
  t.assert.match(await output(), /marker/);
  t.assert.ok(first.fileDependencies.has(config));
  t.assert.ok(first.missingDependencies.has(nearer));

  await fs.writeFile(config, "module.exports = {plugins: ['removeComments']}");
  await build();
  t.assert.doesNotMatch(await output(), /marker/);
  await fs.writeFile(nearer, 'export default {plugins: []}');
  const last = await build();
  t.assert.match(await output(), /marker/);
  t.assert.ok(last.fileDependencies.has(nearer));
  t.assert.ok(last.missingDependencies.has(path.join(src, 'svgo.config.js')));
  t.assert.ok(!last.fileDependencies.has(config));

  await fs.writeFile(nearer, "export default {plugins: ['removeComments']}");
  await build();
  t.assert.doesNotMatch(await output(), /marker/);
});

test('svgo-error', async (t) => {
  const result = await buildWebpack(svgoError);
  t.assert.equal(result.hasErrors(), true);
});
