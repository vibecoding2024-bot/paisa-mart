// Build variants. The store app (APP_VARIANT unset) is exactly app.json: this file returns it unchanged.
// APP_VARIANT=dev builds "Paisa Mart DEV" (com.paisamart.app.dev) for the isolated dev environment.
// It installs beside the store app and may talk only to https://dev.paisa-mart.com.
// See docs/dev-environment/README.md.
const DEV_API_ORIGIN = 'https://dev.paisa-mart.com';
const API_VARIABLES = ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_BACKEND_URL', 'EXPO_PUBLIC_VIBECODE_BACKEND_URL'];

module.exports = ({ config }) => {
  const variant = process.env.APP_VARIANT || '';
  if (variant === '') return config;
  if (variant !== 'dev') throw new Error(`Unknown APP_VARIANT "${variant}": use "dev" or leave it unset.`);

  const trim = (value) => (value || '').replace(/\/+$/, '');
  const wrong = API_VARIABLES.filter((name) => process.env[name] && trim(process.env[name]) !== DEV_API_ORIGIN);
  if (trim(process.env.EXPO_PUBLIC_API_URL) !== DEV_API_ORIGIN || wrong.length || process.env.EXPO_PUBLIC_TEST_ENV !== '1') {
    throw new Error(
      `APP_VARIANT=dev requires EXPO_PUBLIC_API_URL=${DEV_API_ORIGIN} and EXPO_PUBLIC_TEST_ENV=1` +
        (wrong.length ? `; these point elsewhere: ${wrong.join(', ')}` : ''),
    );
  }
  return {
    ...config,
    name: 'Paisa Mart DEV',
    scheme: 'paisamart-dev',
    ios: { ...config.ios, bundleIdentifier: 'com.paisamart.app.dev' },
    android: { ...config.android, package: 'com.paisamart.app.dev' },
  };
};
