#!/bin/sh
# Exercise the exact Foundation code with temporary files, without UIKit or a simulator.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
{
  echo 'import Foundation'
  echo 'import CryptoKit'
  sed -n '/^enum HistoryCopy {/,/^}/p' ios/App/App/CubehausPlugin.swift
  cat <<'SWIFT'
let dir = URL(fileURLWithPath: CommandLine.arguments[1])
let live = dir.appendingPathComponent("cubehaus-backup.json")
let marker = dir.appendingPathComponent("marker")
let protected = dir.appendingPathComponent("cubehaus-recovery-1.json")
func history(_ count: Int, prefix: String) throws -> Data {
    let rows = (0..<count).map { ["id":"\(prefix)-\($0)", "plus2":"\($0 % 2)"] }
    return try JSONSerialization.data(withJSONObject:["format":"cubehaus","tables":["solve":rows]], options:.sortedKeys)
}
let old = try history(100, prefix:"old")
let fresh = try history(1, prefix:"new")
// Relaunch with no in-memory state between restoring, writing and previewing.
switch CommandLine.arguments[2] {
case "restore":
    try old.write(to:live)
    exit(0)
case "background":
    try HistoryCopy.save(fresh, to:live, marker:marker)
    let before = try Data(contentsOf: protected)
    let after = try Data(contentsOf:live)
    precondition(before == old && after == fresh)
    exit(0)
case "preview":
    let data = try HistoryCopy.recovery("cubehaus-recovery-1.json", live: live)
    precondition(Data(data.utf8) == old)
    exit(0)
case "full-disk":
    // The test volume is 12 MiB. A valid export larger than that must fail
    // after publishing the recovery file but before replacing the live copy.
    try old.write(to: live)
    let large = fresh + Data(repeating: 32, count: 13 * 1024 * 1024)
    do {
        try HistoryCopy.save(large, to: live, marker: marker)
        fatalError("oversized write succeeded")
    } catch CocoaError.fileWriteOutOfSpace {
        print("HistoryCopy: fileWriteOutOfSpace")
    }
    let unchanged = try Data(contentsOf: live)
    let recovery = try Data(contentsOf: protected)
    precondition(unchanged == old && recovery == old)
    try HistoryCopy.save(fresh, to: live, marker: marker)
    let retried = try Data(contentsOf: live)
    precondition(retried == fresh && HistoryCopy.recoveryFiles(live) == [protected.lastPathComponent])
    print("HistoryCopy: retry preserved the original generation")
    exit(0)
case "continue":
    break
default:
    fatalError("unknown step")
}
let preview = try HistoryCopy.recovery("cubehaus-recovery-1.json", live: live)
precondition(Data(preview.utf8) == old)
do {
    _ = try HistoryCopy.recovery("../cubehaus-backup.json", live:live)
    fatalError("accepted an arbitrary file")
} catch {}
let next = try history(2, prefix:"new")
try HistoryCopy.save(next, to:live, marker:marker)
precondition(!FileManager.default.fileExists(atPath:dir.appendingPathComponent("cubehaus-recovery-2.json").path))
let other = try history(1,prefix:"other")
try HistoryCopy.save(other,to:live,marker:marker)
let second = try Data(contentsOf:dir.appendingPathComponent("cubehaus-recovery-2.json"))
precondition(second == next)
let broken = Data("{".utf8)
try broken.write(to:live)
try HistoryCopy.save(other,to:live,marker:marker)
let third = try Data(contentsOf:dir.appendingPathComponent("cubehaus-recovery-3.json"))
precondition(third == broken)
// Every slot is taken: the oldest but the fullest gives way, the others move up.
try HistoryCopy.save(old,to:live,marker:marker)
let rotated = try Data(contentsOf:live)
let kept = try (1...3).map { try Data(contentsOf:dir.appendingPathComponent("cubehaus-recovery-\($0).json")) }
precondition(rotated == old && kept == [old, broken, other])
print("HistoryCopy passed")
SWIFT
} > "$tmp/main.swift"
xcrun swiftc "$tmp/main.swift" -o "$tmp/check"
for step in restore background preview background preview background continue; do
  "$tmp/check" "$tmp" "$step"
done

# Optional macOS integration check. Use a private, bounded volume so the host
# never needs to run out of space. Detach it before cleaning up.
if [ "${1:-}" = "--full-disk" ]; then
  mkdir "$tmp/volume"
  hdiutil create -quiet -size 12m -fs HFS+ -volname CubehausCopyTest "$tmp/test.dmg"
  hdiutil attach -quiet -nobrowse -mountpoint "$tmp/volume" "$tmp/test.dmg"
  trap 'diskutil eject "$tmp/volume" && rm -rf "$tmp"' EXIT
  "$tmp/check" "$tmp/volume" full-disk
fi
