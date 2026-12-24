#!/usr/bin/env node
// Configure the generated Capacitor Android project for LUNA.
// Idempotent: safe to run after `cap add android` or `cap sync android`.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const androidDir = path.join(root, 'android')
const appDir = path.join(androidDir, 'app')
const resDir = path.join(appDir, 'src', 'main', 'res')
const manifestFile = path.join(appDir, 'src', 'main', 'AndroidManifest.xml')
const gradleFile = path.join(appDir, 'build.gradle')
const variablesFile = path.join(androidDir, 'variables.gradle')

const COMPILE_SDK = 35
const TARGET_SDK = 35
const MIN_SDK = 24

function run(cmd, args) {
  execFileSync(cmd, args, { cwd: root, stdio: 'inherit' })
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

function replaceOnce(text, pattern, replacement, label) {
  if (!pattern.test(text)) throw new Error(`Unable to update ${label}`)
  return text.replace(pattern, replacement)
}

// Replace a brace-delimited Gradle block (e.g. `buildTypes { ... }`) safely.
function replaceGradleBlock(text, name, body) {
  const start = text.indexOf(`${name} {`)
  if (start < 0) throw new Error(`Gradle block ${name} not found`)
  const lineStart = text.lastIndexOf('\n', start) + 1
  let depth = 0
  let end = -1
  for (let i = start + name.length; i < text.length; i++) {
    if (text[i] === '{') depth++
    if (text[i] === '}') {
      depth--
      if (depth === 0) {
        end = i + 1
        break
      }
    }
  }
  if (end < 0) throw new Error(`Unterminated Gradle block ${name}`)
  return text.slice(0, lineStart) + `    ${name} {\n${body}\n    }` + text.slice(end)
}

function escapeGradle(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function gradleString(value) {
  return `"${escapeGradle(value)}"`
}

function versionCode(version) {
  const code = version
    .split('.')
    .map((part, index) => (index === 0 ? Number(part) : Number(part).toString().padStart(2, '0')))
    .join('')
  return Number.isFinite(Number(code)) && Number(code) > 0 ? String(Number(code)) : '1'
}

function ensureProject() {
  if (!fs.existsSync(gradleFile)) {
    console.log('Android project not found, running cap add android...')
    run('npx', ['cap', 'add', 'android'])
  } else {
    run('npx', ['cap', 'sync', 'android'])
  }
  const gradlew = path.join(androidDir, 'gradlew')
  if (fs.existsSync(gradlew)) fs.chmodSync(gradlew, 0o755)
  if (!fs.existsSync(path.join(appDir, 'src', 'main', 'assets', 'public', 'index.html'))) {
    throw new Error('Web assets missing. Run `npm run build` before configuring Android.')
  }
}

function configureGradle() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const code = versionCode(pkg.version)
  const name = pkg.version

  const variables = fs.readFileSync(variablesFile, 'utf8')
    .replace(/minSdkVersion = \d+/, `minSdkVersion = ${MIN_SDK}`)
    .replace(/compileSdkVersion = \d+/, `compileSdkVersion = ${COMPILE_SDK}`)
    .replace(/targetSdkVersion = \d+/, `targetSdkVersion = ${TARGET_SDK}`)
  write(variablesFile, variables)

  const debugStore = path.resolve(root, 'android-keystore', 'debug.keystore')
  if (!fs.existsSync(debugStore)) {
    throw new Error(`Missing stable debug keystore at ${debugStore}`)
  }

  const releaseStoreEnv = process.env.LUNA_ANDROID_KEYSTORE
  const hasReleaseSigning = Boolean(
    releaseStoreEnv &&
    process.env.LUNA_ANDROID_STORE_PASSWORD &&
    process.env.LUNA_ANDROID_KEY_ALIAS &&
    process.env.LUNA_ANDROID_KEY_PASSWORD,
  )
  let releaseSigning
  if (hasReleaseSigning) {
    const storeFile = path.resolve(root, releaseStoreEnv)
    releaseSigning = [
      `            storeFile file(${gradleString(storeFile)})`,
      `            storePassword ${gradleString(process.env.LUNA_ANDROID_STORE_PASSWORD)}`,
      `            keyAlias ${gradleString(process.env.LUNA_ANDROID_KEY_ALIAS)}`,
      `            keyPassword ${gradleString(process.env.LUNA_ANDROID_KEY_PASSWORD)}`,
    ].join('\n')
    console.log('Using release signing keystore from environment.')
  } else {
    console.log('No LUNA_ANDROID_KEYSTORE env set: signing release build with the stable debug keystore.')
    releaseSigning = [
      `            storeFile file(${gradleString(debugStore)})`,
      '            storePassword "android"',
      '            keyAlias "androiddebugkey"',
      '            keyPassword "android"',
    ].join('\n')
  }

  let gradle = fs.readFileSync(gradleFile, 'utf8')
  gradle = replaceOnce(gradle, /versionCode \d+/, `versionCode ${code}`, 'versionCode')
  gradle = replaceOnce(gradle, /versionName "[^"]*"/, `versionName "${name}"`, 'versionName')

  const signingConfigs = [
    '    signingConfigs {',
    '        debug {',
    `            storeFile file(${gradleString(debugStore)})`,
    '            storePassword "android"',
    '            keyAlias "androiddebugkey"',
    '            keyPassword "android"',
    '        }',
    '        release {',
    releaseSigning,
    '        }',
    '    }',
  ].join('\n')

  if (gradle.includes('signingConfigs {')) {
    gradle = replaceGradleBlock(gradle, 'signingConfigs', signingConfigs.split('\n').slice(1, -1).join('\n'))
  } else {
    gradle = gradle.replace('    buildTypes {', `${signingConfigs}\n    buildTypes {`)
  }

  gradle = replaceGradleBlock(
    gradle,
    'buildTypes',
    [
      '        debug {',
      '            signingConfig signingConfigs.debug',
      '        }',
      '        release {',
      '            minifyEnabled false',
      "            proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro'",
      '            signingConfig signingConfigs.release',
      '        }',
    ].join('\n'),
  )

  write(gradleFile, gradle)
  console.log(`Configured Android ${name} (${code}), SDK ${COMPILE_SDK}/${TARGET_SDK} (min ${MIN_SDK}).`)
}

function configureTheme() {
  write(
    path.join(resDir, 'values', 'styles.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="luna_background">#0C0D10</color>

    <style name="AppTheme" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="colorPrimary">@color/luna_background</item>
        <item name="colorPrimaryDark">@color/luna_background</item>
        <item name="colorAccent">#7C9CFF</item>
        <item name="android:statusBarColor">@color/luna_background</item>
        <item name="android:navigationBarColor">@color/luna_background</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:windowLightNavigationBar">false</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="AppTheme">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
        <item name="android:statusBarColor">@color/luna_background</item>
        <item name="android:navigationBarColor">@color/luna_background</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:windowLightNavigationBar">false</item>
    </style>
</resources>
`,
  )

  write(
    path.join(resDir, 'values', 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#0C0D10</color>
</resources>
`,
  )
}

function configureNetworkSecurity() {
  // BYOK can point at a user-controlled OpenAI-compatible server on the LAN
  // (e.g. Ollama or llama.cpp on a local PC), which is often plain HTTP.
  write(
    path.join(resDir, 'xml', 'network_security_config.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="true">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
</network-security-config>
`,
  )

  let manifest = fs.readFileSync(manifestFile, 'utf8')
  if (!manifest.includes('android:networkSecurityConfig=')) {
    manifest = manifest.replace(
      '<application\n',
      '<application\n        android:networkSecurityConfig="@xml/network_security_config"\n',
    )
  }
  if (!manifest.includes('android.permission.INTERNET')) {
    manifest = manifest.replace(
      '</manifest>',
      '    <uses-permission android:name="android.permission.INTERNET" />\n</manifest>',
    )
  }
  write(manifestFile, manifest)
}

function generateAssets() {
  if (!fs.existsSync(path.join(root, 'assets', 'icon.png'))) {
    throw new Error('Missing assets/icon.png')
  }
  run('npx', [
    'capacitor-assets',
    'generate',
    '--android',
    '--iconBackgroundColor',
    '#0C0D10',
    '--splashBackgroundColor',
    '#0C0D10',
  ])
}

ensureProject()
configureGradle()
configureTheme()
configureNetworkSecurity()
generateAssets()
console.log('Android project configured successfully.')
