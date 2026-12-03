/** The iOS backup exclusion config plugin (MOB-SEC-06). */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { addBackupExclusion } = require('../plugins/withBackupExclusion') as { addBackupExclusion: (src: string) => string };

const APP_DELEGATE = `class AppDelegate: ExpoAppDelegate {
  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
`;

it('excludes the database and vault folders at launch, once', () => {
  const out = addBackupExclusion(APP_DELEGATE);
  expect(out).toContain('    CCWISBackupExclusion.apply()\n    return super.application(');
  expect(out).toContain('for name in ["SQLite", "vault"]');
  expect(out).toContain('values.isExcludedFromBackup = true');
  expect(addBackupExclusion(out)).toBe(out);
});

it('fails the build instead of silently skipping when the template changes', () => {
  expect(() => addBackupExclusion('class AppDelegate {}')).toThrow(/anchor/);
});
