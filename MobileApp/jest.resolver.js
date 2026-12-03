// Jest resolver: CCWIS shared packages are NodeNext style (`./x.js` names `./x.ts`). Limited to
// files inside ../SourceCode/packages so nothing else changes (Project Documentation §6.3).
const path = require('path');
const packagesRoot = path.resolve(__dirname, '../SourceCode/packages');

module.exports = (request, options) => {
  if (
    options.basedir.startsWith(packagesRoot) &&
    request.startsWith('.') &&
    request.endsWith('.js')
  ) {
    return options.defaultResolver(request.slice(0, -3) + '.ts', options);
  }
  if (options.basedir.startsWith(packagesRoot) && !request.startsWith('.') && !request.startsWith('@ccwis/')) {
    return options.defaultResolver(request, { ...options, basedir: __dirname });
  }
  return options.defaultResolver(request, options);
};
