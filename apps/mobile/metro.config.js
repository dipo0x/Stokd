// Metro settings Privy's SDK needs (see docs.privy.io, React Native installation).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

const defaultResolve = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  // `isows` and `zustand` break when package "exports" are honoured.
  if (moduleName === 'isows' || moduleName.startsWith('zustand')) {
    const ctx = { ...context, unstable_enablePackageExports: false };
    return (defaultResolve ?? ctx.resolveRequest)(ctx, moduleName, platform);
  }
  // `jose` must use its browser build: the Node one imports `zlib`, which React Native doesn't have.
  if (moduleName === 'jose') {
    const ctx = { ...context, unstable_conditionNames: ['browser'] };
    return (defaultResolve ?? ctx.resolveRequest)(ctx, moduleName, platform);
  }
  return (defaultResolve ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
