#!/usr/bin/env node
// Build the LUNA Self-Hosted Android APK in an isolated staging directory.
// The self-hosted edition uses VITE_LUNA_EDITION=selfhosted, its own appId,
// and its own launcher icon/splash, without touching the BYOK android/ project.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const stage = path.join(root, 'build-selfhosted')
const releaseDir = path.join(root, 'release')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

for (const required of [
  'assets-selfhosted/icon.png',
  'assets-selfhosted/splash.png',
  'android-keystore/debug.keystore',
]) {
  if (!fs.existsSync(path.join(root, required))) {
    throw new Error(`Missing required file: ${required}`)
  }
}

function run(cmd, args, cwd, env = process.env) {
  execFileSync(cmd, args, { cwd, env, stdio: 'inherit' })
}

function syncDir(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true })
  fs.cpSync(src, dst, { recursive: true })
}

console.log('Building self-hosted web bundle...')
run('npm', ['run', 'build'], root, { ...process.env, VITE_LUNA_EDITION: 'selfhosted' })

fs.mkdirSync(stage, { recursive: true })
syncDir(path.join(root, 'dist'), path.join(stage, 'dist'))
syncDir(path.join(root, 'assets-selfhosted'), path.join(stage, 'assets'))
syncDir(path.join(root, 'android-keystore'), path.join(stage, 'android-keystore'))
fs.mkdirSync(path.join(stage, 'scripts'), { recursive: true })
fs.copyFileSync(
  path.join(root, 'scripts', 'configure-android.mjs'),
  path.join(stage, 'scripts', 'configure-android.mjs'),
)
fs.copyFileSync(
  path.join(root, 'capacitor.selfhosted.config.json'),
  path.join(stage, 'capacitor.config.json'),
)
fs.copyFileSync(path.join(root, 'package.json'), path.join(stage, 'package.json'))
const modules = path.join(stage, 'node_modules')
if (!fs.existsSync(modules)) {
  fs.symlinkSync(path.join(root, 'node_modules'), modules, 'dir')
}

const stageEnv = { ...process.env }
if (stageEnv.LUNA_ANDROID_KEYSTORE && !path.isAbsolute(stageEnv.LUNA_ANDROID_KEYSTORE)) {
  stageEnv.LUNA_ANDROID_KEYSTORE = path.resolve(root, stageEnv.LUNA_ANDROID_KEYSTORE)
}

console.log('Configuring self-hosted Android project...')
run(process.execPath, ['scripts/configure-android.mjs'], stage, stageEnv)

console.log('Building APK...')
run('./gradlew', ['assembleDebug', 'assembleRelease', '--no-daemon'], path.join(stage, 'android'))

fs.mkdirSync(releaseDir, { recursive: true })
const outputs = [
  ['apk/debug/app-debug.apk', `luna-selfhosted-${pkg.version}-debug.apk`],
  ['apk/release/app-release.apk', `luna-selfhosted-${pkg.version}-release.apk`],
]
for (const [from, name] of outputs) {
  const src = path.join(stage, 'android', 'app', 'build', 'outputs', from)
  const dst = path.join(releaseDir, name)
  fs.copyFileSync(src, dst)
  console.log(`Created ${dst}`)
}
