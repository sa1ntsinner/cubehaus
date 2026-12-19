#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
{
echo 'import Foundation
enum Router {'
sed -n '/^    static func route(of url: URL)/,/^    }/p' ios/App/App/CubehausPlugin.swift
cat <<'SWIFT'
}
let head = "cubehaus://train/f2l/learn/"
let valid = ["v1/f2l-0001/0", "v1/f2l-left-0001/1", "v1/f2l-back-0001/2", "v1/f2l-back-left-0001/3"] + (1...41).flatMap { n in ["FR","FL","BR","BL"].map { "scdb/\(n)/\($0)" } }
let malformed = ["v1/f2l-0001/4","v1/f2l-١٢٣٤/0","v1/f2l-123/0","v1/f2l-left-back-0001/1","scdb/0/FR","scdb/42/FR","scdb/01/BR","scdb/3/br","scdb/3/BR/","scdb/3/BR?other","scdb/3/BR#other","scdb/%33/BR","scdb/3/BR%0A"].map { head + $0 } + ["cubehaus://user@train/f2l/learn/scdb/3/BR","cubehaus://train:80/f2l/learn/scdb/3/BR"]
let accepted = valid.filter { Router.route(of:URL(string:head + $0)!) == "#/train/f2l/learn/" + $0 }
let rejected = malformed.filter { Router.route(of:URL(string:$0)!) == nil }
print("F2L routes accepted \(accepted.count)/\(valid.count), rejected \(rejected.count)/\(malformed.count)")
if accepted != valid || rejected != malformed { exit(1) }
SWIFT
} > "$tmp/main.swift"
xcrun swift "$tmp/main.swift"
