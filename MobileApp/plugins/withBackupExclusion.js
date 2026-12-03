// Config plugin (MOB-SEC-06; Project Documentation §11, "Storage location"): on iOS the encrypted
// database (Documents/SQLite, expo-sqlite's default directory) and the file vault (Documents/vault)
// are excluded from iCloud and computer backups. Expo has no JavaScript API for the backup flag,
// so AppDelegate sets it at launch. Android needs nothing here: android.allowBackup is false.
const { withAppDelegate } = require('expo/config-plugins');

const MARKER = 'CCWISBackupExclusion';
const CALL = `    // MOB-SEC-06: the encrypted database and vault stay out of device backups.
    ${MARKER}.apply()
`;
const HELPER = `
// Added by plugins/withBackupExclusion.js (MOB-SEC-06).
enum ${MARKER} {
  static func apply() {
    let fm = FileManager.default
    guard let documents = fm.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
    for name in ["SQLite", "vault"] {
      var url = documents.appendingPathComponent(name, isDirectory: true)
      try? fm.createDirectory(at: url, withIntermediateDirectories: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try? url.setResourceValues(values)
    }
  }
}
`;

function addBackupExclusion(src) {
  if (src.includes(MARKER)) return src;
  const anchor = /^(\s*)return super\.application\(application, didFinishLaunchingWithOptions: launchOptions\)/m;
  if (!anchor.test(src)) throw new Error('withBackupExclusion: AppDelegate.swift has no didFinishLaunching return to anchor on');
  return src.replace(anchor, (line) => `${CALL}${line}`) + HELPER;
}

module.exports = function withBackupExclusion(config) {
  return withAppDelegate(config, (c) => {
    if (c.modResults.language !== 'swift') throw new Error('withBackupExclusion: expects a Swift AppDelegate');
    c.modResults.contents = addBackupExclusion(c.modResults.contents);
    return c;
  });
};
module.exports.addBackupExclusion = addBackupExclusion;
