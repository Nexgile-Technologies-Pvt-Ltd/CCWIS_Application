// Metro settings. The app reads CCWIS's shared TypeScript packages from their source in
// ../SourceCode/packages without changing them (Project Documentation §6.3).
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const packagesRoot = path.resolve(projectRoot, '../SourceCode/packages');
const SHARED = {
  '@ccwis/contracts': 'contracts',
  '@ccwis/engine-rules': 'engine-rules',
  '@ccwis/engine-forms': 'engine-forms',
};

const config = getDefaultConfig(projectRoot);
config.watchFolders = [...(config.watchFolders ?? []), packagesRoot];
// The shared packages import `zod`; resolve it (and anything else) from this app's node_modules.
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const shared = SHARED[moduleName];
  if (shared) {
    return { type: 'sourceFile', filePath: path.join(packagesRoot, shared, 'src/index.ts') };
  }
  // The packages are NodeNext style: `./x.js` names the TypeScript file `./x.ts`.
  if (
    context.originModulePath.startsWith(packagesRoot) &&
    moduleName.startsWith('.') &&
    moduleName.endsWith('.js')
  ) {
    return context.resolveRequest(context, moduleName.slice(0, -3), platform);
  }
  return upstream ? upstream(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
