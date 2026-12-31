const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('@expo/config-plugins');

module.exports = function withWorkletsStableApi(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const workletsCmake = path.join(
        config.modRequest.projectRoot,
        'node_modules',
        'expo-modules-core',
        'android',
        'cmake',
        'worklets.cmake',
      );

      if (!fs.existsSync(workletsCmake)) {
        return config;
      }

      const source = fs.readFileSync(workletsCmake, 'utf8');
      const definition =
        'target_compile_definitions(expo-modules-worklets PRIVATE "WORKLETS_STABLE_API_TARGET=\\"0.14.0\\"")';

      if (!source.includes('WORKLETS_STABLE_API_TARGET')) {
        const marker = 'use_expo_pch(expo-modules-worklets)';
        fs.writeFileSync(
          workletsCmake,
          source.replace(marker, `${marker}\n\n${definition}`),
        );
      }

      return config;
    },
  ]);
};
