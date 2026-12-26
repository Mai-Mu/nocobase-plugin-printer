# 从开发机已有 Gradle 缓存离线编译。输出在插件的 .cache/android，不写入现有安卓工程。
param(
  [string]$Jdk = $env:JAVA_HOME,
  [string]$Sdk = $env:ANDROID_HOME,
  [string]$GradleHome = $env:GRADLE_USER_HOME,
  [string]$Out = (Join-Path $PSScriptRoot '../../.cache/android')
)
$ErrorActionPreference = 'Stop'
if (!$Jdk -or !(Test-Path (Join-Path $Jdk 'bin/java.exe'))) {
  $Jdk = (Get-ChildItem -Path "$env:USERPROFILE/.jdks" -Directory -Filter '*17*' | Select-Object -First 1).FullName
}
if (!$Sdk) { $Sdk = Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
if (!$GradleHome) { $GradleHome = Join-Path $env:USERPROFILE '.gradle' }
$java = Join-Path $Jdk 'bin/java.exe'
$android = Join-Path $Sdk 'platforms/android-34/android.jar'
if (!(Test-Path -LiteralPath $android)) { throw '需要 android-34/android.jar' }

function Get-PrinterGradleJar([string]$Coordinates) {
  $jar = Get-ChildItem -Path "$GradleHome/caches/modules-2/files-2.1/$Coordinates/*/*.jar" -File |
    Where-Object { $_.Name -notmatch '-(sources|javadoc)\.jar$' } | Select-Object -First 1
  if (!$jar) { throw "缺少已缓存的依赖 $Coordinates" }
  return $jar.FullName
}

$stdlib = Get-PrinterGradleJar 'org.jetbrains.kotlin/kotlin-stdlib/1.9.0'
$compiler = @(
  $stdlib
  Get-PrinterGradleJar 'org.jetbrains.kotlin/kotlin-compiler-embeddable/1.9.0'
  Get-PrinterGradleJar 'org.jetbrains.kotlin/kotlin-reflect/1.6.10'
  Get-PrinterGradleJar 'org.jetbrains.kotlin/kotlin-script-runtime/1.9.0'
  Get-PrinterGradleJar 'org.jetbrains.intellij.deps/trove4j/1.0.20200330'
  Get-PrinterGradleJar 'org.jetbrains/annotations/13.0'
) -join ';'
$libraries = @(
  $stdlib
  Get-PrinterGradleJar 'org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm/1.7.3'
  Get-PrinterGradleJar 'com.squareup.okhttp3/okhttp/3.14.9'
  Get-PrinterGradleJar 'com.squareup.okio/okio/1.17.2'
  Get-PrinterGradleJar 'com.google.code.gson/gson/2.8.5'
) -join ';'
$directory = (New-Item -ItemType Directory -Path $Out -Force).FullName
$lib = Join-Path $directory 'orchisky-printer-android-1.1.0.jar'
$test = Join-Path $directory 'sdk-tests.jar'
function Build-PrinterJar([string]$Sources,[string]$Classpath,[string]$File) {
  $paths = @((Get-ChildItem -Path $Sources -Filter '*.kt' -Recurse -File).FullName)
  & $java '-Xmx512m' '-Dfile.encoding=UTF-8' -cp $compiler org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -jvm-target 1.8 -classpath $Classpath -module-name orchisky_printer -d $File @paths
  if ($LASTEXITCODE -ne 0) { throw 'SDK 编译失败' }
}
Build-PrinterJar "$PSScriptRoot/src/main" "$libraries;$android" $lib
if (Test-Path "$PSScriptRoot/src/test") {
  Build-PrinterJar "$PSScriptRoot/src/test" "$libraries;$lib;$android" $test
  $envFile = Join-Path $directory 'test.json'
  $testConfig = @{java=$java; classpath="$test;$libraries;$lib"}
  [IO.File]::WriteAllText($envFile,($testConfig | ConvertTo-Json))
}
Get-Item -LiteralPath $lib | Select-Object FullName,Length
