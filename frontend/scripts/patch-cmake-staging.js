const fs = require('fs');
const path = require('path');

const nodeModulesDir = path.resolve(__dirname, '..', 'node_modules');

if (process.platform === 'win32') {
  fs.mkdirSync('E:/cxx', { recursive: true });
}

const patches = [
  {
    name: 'react-native-reanimated',
    file: path.join(nodeModulesDir, 'react-native-reanimated', 'android', 'build.gradle.kts'),
    marker: 'buildStagingDirectory',
    pattern: /(externalNativeBuild\s*\{\r?\n\s*cmake\s*\{\r?\n\s*path\s*=\s*file\("CMakeLists\.txt"\))(\r?\n\s*\}\r?\n\s*\})/,
    replacement:
      '$1\n            if (System.getProperty("os.name").lowercase().contains("win")) {\n                buildStagingDirectory = file("E:/cxx/r")\n            }$2',
  },
  {
    name: 'react-native-worklets',
    file: path.join(nodeModulesDir, 'react-native-worklets', 'android', 'build.gradle.kts'),
    marker: 'buildStagingDirectory',
    pattern: /(externalNativeBuild\s*\{\r?\n\s*cmake\s*\{\r?\n\s*path\s*=\s*file\("CMakeLists\.txt"\))(\r?\n\s*\}\r?\n\s*\})/,
    replacement:
      '$1\n            if (System.getProperty("os.name").lowercase().contains("win")) {\n                buildStagingDirectory = file("E:/cxx/w")\n            }$2',
  },
  {
    name: '@react-native/gradle-plugin (app)',
    file: path.join(
      nodeModulesDir,
      '@react-native',
      'gradle-plugin',
      'react-native-gradle-plugin',
      'src',
      'main',
      'kotlin',
      'com',
      'facebook',
      'react',
      'utils',
      'NdkConfiguratorUtils.kt'
    ),
    marker: 'cmake.version = "3.31.6"',
    pattern: /(val cmakeArgs = ext\.defaultConfig\.externalNativeBuild\.cmake\.arguments)(?:\r?\n\s*if \(System\.getProperty\("os\.name"\)\.lowercase\(\)\.contains\("win"\)\) \{[\s\S]*?\n\s*\})?/,
    replacement:
      '$1\n        if (System.getProperty("os.name").lowercase().contains("win")) {\n          if (ext.externalNativeBuild.cmake.buildStagingDirectory == null) {\n            ext.externalNativeBuild.cmake.buildStagingDirectory = File("E:/cxx/a")\n          }\n          if (ext.externalNativeBuild.cmake.version == null) {\n            ext.externalNativeBuild.cmake.version = "3.31.6"\n          }\n        }',
  },
];

let patchedCount = 0;

for (const patch of patches) {
  if (!fs.existsSync(patch.file)) {
    console.log(`[patch-cmake-staging] ${patch.name}: target file not found, skipping.`);
    continue;
  }

  const content = fs.readFileSync(patch.file, 'utf8');
  if (content.includes(patch.marker)) {
    console.log(`[patch-cmake-staging] ${patch.name}: already patched.`);
    continue;
  }

  if (!patch.pattern.test(content)) {
    console.error(`[patch-cmake-staging] ${patch.name}: expected CMake block not found in ${patch.file}`);
    process.exitCode = 1;
    continue;
  }

  const updated = content.replace(patch.pattern, patch.replacement);
  fs.writeFileSync(patch.file, updated, 'utf8');
  console.log(`[patch-cmake-staging] ${patch.name}: patched successfully.`);
  patchedCount++;
}

if (patchedCount === 0 && !process.exitCode) {
  console.log('[patch-cmake-staging] All targets already up to date.');
}
