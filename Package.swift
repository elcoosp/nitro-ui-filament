// swift-tools-version: 6.0

import Foundation
import PackageDescription

let name = "NitroFilament"
let generated = "nitrogen/generated"
let nitroDependencies: [Target.Dependency] = [
  .product(name: "NitroModules", package: "nitro-core"),
  .product(name: "NitroUIRenderer", package: "nitro-ui-renderer"),
]
let cxxSettings: [CXXSetting] = [
  .define("DEBUG", .when(configuration: .debug)),
  .define("NDEBUG", .when(configuration: .release)),
  .headerSearchPath("include"),
  .headerSearchPath("../third-party/filament-ios/include"),
]
let swiftSources = ["ios", "\(generated)/apple/swift"]
let bridgeSources = ["c++", "NitroFilament-Swift-Cxx-Bridge.cpp", "NitroFilamentAutolinking.cpp"]

// Filament binary targets. The .xcframeworks are NOT vendored: run
// scripts/fetch-filament.sh once to populate third-party/filament-ios/
// (gitignored, excluded from the published files). Builds fail with a
// clear missing-directory error until then.
let filamentLibs: [(lib: String, product: String)] = [
  ("abseil", "FilamentLibAbseil"),
  ("backend", "FilamentLibBackend"),
  ("filabridge", "FilamentLibFilabridge"),
  ("filaflat", "FilamentLibFilaflat"),
  ("filamat", "FilamentLibFilamat"),
  ("filament", "FilamentLibFilament"),
  ("filament-generatePrefilterMipmap", "FilamentLibGeneratePrefilterMipmap"),
  ("filament-iblprefilter", "FilamentLibIblPrefilter"),
  ("geometry", "FilamentLibGeometry"),
  ("ibl", "FilamentLibIbl"),
  ("image", "FilamentLibImage"),
  ("ktxreader", "FilamentLibKtxreader"),
  ("meshoptimizer", "FilamentLibMeshoptimizer"),
  ("smol-v", "FilamentLibSmolV"),
  ("utils", "FilamentLibUtils"),
]

var targets: [Target] = [
  .target(
    name: "\(name)Cxx",
    dependencies: nitroDependencies,
    path: "\(generated)/shared/c++",
    exclude: ["include"],
    publicHeadersPath: "include",
    cxxSettings: cxxSettings
  ),
  .target(
    name: "\(name)AppleCxx",
    dependencies: [.target(name: "\(name)Cxx")] + nitroDependencies,
    path: "\(generated)/apple/\(name)AppleCxx",
    cxxSettings: cxxSettings
  ),
  .target(
    name: "\(name)Engine",
    dependencies: [.target(name: "\(name)Cxx")] + nitroDependencies
      + filamentLibs.map { .target(name: $0.product) },
    path: "cpp",
    sources: [
      "FilamentTableScene.cpp",
      "filament_bridge.cpp",
      "materials/felt.cpp",
      "materials/rail.cpp",
      "materials/card.cpp",
      "materials/chip.cpp",
    ],
    publicHeadersPath: "include",
    cxxSettings: cxxSettings,
    linkerSettings: [.linkedLibrary("z"), .linkedLibrary("c++")]
  ),
  .target(
    name: name,
    dependencies: [.target(name: "\(name)AppleCxx"), .target(name: "\(name)Engine")] + nitroDependencies,
    path: ".",
    exclude: excludes(in: ".", keeping: swiftSources),
    sources: swiftSources,
    cxxSettings: cxxSettings,
    swiftSettings: [
      .swiftLanguageMode(.v5),
      .enableUpcomingFeature("InternalImportsByDefault"),
      .enableUpcomingFeature("MemberImportVisibility"),
      .interoperabilityMode(.Cxx),
    ]
  ),
  .target(
    name: "\(name)SwiftBridge",
    dependencies: [.target(name: name), .target(name: "\(name)AppleCxx")] + nitroDependencies,
    path: "\(generated)/apple",
    exclude: excludes(in: "\(generated)/apple", keeping: bridgeSources) + ["c++/include"],
    sources: bridgeSources,
    publicHeadersPath: "c++/include",
    cxxSettings: cxxSettings
  ),
]

for lib in filamentLibs {
  targets.append(
    .binaryTarget(
      name: lib.product,
      path: "third-party/filament-ios/lib/lib\(lib.lib).xcframework"
    )
  )
}

let package = Package(
  name: name,
  platforms: [.iOS(.v16), .macOS(.v13)],
  products: [
    .library(name: name, targets: ["\(name)Cxx", name, "\(name)SwiftBridge"])
  ],
  dependencies: [
    .package(path: "../nitro-core"),
    .package(path: "../nitro-ui-renderer"),
  ],
  targets: targets,
  cxxLanguageStandard: .cxx20
)

func excludes(in path: String, keeping sources: [String]) -> [String] {
  var parents: Set<String> = [""]
  for source in sources {
    var components = source.split(separator: "/").dropLast()
    while !components.isEmpty {
      parents.insert(components.joined(separator: "/"))
      components = components.dropLast()
    }
  }
  let root = URL(fileURLWithPath: Context.packageDirectory).appendingPathComponent(path)
  return parents.sorted().flatMap { parent in
    let entries =
      (try? FileManager.default.contentsOfDirectory(
        atPath: root.appendingPathComponent(parent).path)) ?? []
    return entries.sorted().compactMap { entry in
      let entryPath = parent.isEmpty ? entry : "\(parent)/\(entry)"
      return entry.hasPrefix(".") || sources.contains(entryPath) || parents.contains(entryPath)
        ? nil : entryPath
    }
  }
}
