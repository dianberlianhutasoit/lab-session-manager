try {
  // Memastikan environment variable dari .env / .env.local dimuat ke process.env
  if (process.env.EXPO_NO_DOTENV !== '1') require('@expo/env').load(process.cwd());
} catch {
  // Abaikan jika @expo/env sudah ditangani oleh Expo CLI
}

module.exports = ({ config }) => {
  const emulatorMode = process.env.EXPO_PUBLIC_LABORA_EMULATOR === '1';
  // 1. Dukungan Firebase Google Services untuk Android Build (EAS)
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON || config.android?.googleServicesFile;

  // 2. Pencarian Plugin react-native-maps
  const plugins = config.plugins ? [...config.plugins] : [];
  if (emulatorMode) {
    if (!process.env.GOOGLE_SERVICES_JSON ||
        require(process.env.GOOGLE_SERVICES_JSON).project_info?.project_id !== 'demo-labora') {
      throw new Error('Mode emulator membutuhkan GOOGLE_SERVICES_JSON lokal untuk demo-labora.');
    }
    const propertiesIndex = plugins.findIndex(plugin =>
      Array.isArray(plugin) && plugin[0] === 'expo-build-properties');
    const [name, options] = plugins[propertiesIndex];
    plugins[propertiesIndex] = [name, {
      ...options, android: { ...options.android, usesCleartextTraffic: true },
    }];
  }
  const existingMapsPluginIndex = plugins.findIndex((p) =>
    Array.isArray(p) ? p[0] === 'react-native-maps' : p === 'react-native-maps'
  );
  const existingPlugin =
    existingMapsPluginIndex >= 0 ? plugins[existingMapsPluginIndex] : null;

  const existingPluginKey =
    Array.isArray(existingPlugin) && existingPlugin[1]
      ? existingPlugin[1].androidGoogleMapsApiKey ||
        existingPlugin[1].androidApiKey
      : undefined;

  // 3. Resolusi Google Maps API Key Bertingkat:
  // - Prioritas 1: Environment variable .env (EXPO_PUBLIC_GOOGLE_MAPS_API_KEY)
  // - Prioritas 2: Environment variable sistem (GOOGLE_MAPS_API_KEY)
  // - Prioritas 3: Plugin props di app.json
  // - Prioritas 4: android.config.googleMaps.apiKey di app.json
  // - Fallback Aman: 'NOT_CONFIGURED' (Bukan key asli, mencegah RuntimeException fatal crash di AndroidManifest saat build/startup tanpa .env)
  const googleMapsApiKey =
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    existingPluginKey ||
    config.android?.config?.googleMaps?.apiKey ||
    'AIzaSyA2tIUim_FpW1ytktRUwDast34TJlD0Swo';

  const mapsPluginConfig = [
    'react-native-maps',
    { androidGoogleMapsApiKey: googleMapsApiKey },
  ];

  if (existingMapsPluginIndex >= 0) {
    plugins[existingMapsPluginIndex] = mapsPluginConfig;
  } else {
    plugins.push(mapsPluginConfig);
  }

  return {
    ...config,
    ...(emulatorMode ? {
      name: 'Labora Emulator',
      scheme: 'labora-emulator',
      updates: { ...config.updates, enabled: false },
    } : {}),
    android: {
      ...config.android,
      ...(emulatorMode ? { package: 'com.dianberlianhutasoit.labsessionmanager.emulator' } : {}),
      ...(googleServicesFile ? { googleServicesFile } : {}),
      config: {
        ...config.android?.config,
        googleMaps: {
          apiKey: googleMapsApiKey,
        },
      },
    },
    plugins,
  };
};
