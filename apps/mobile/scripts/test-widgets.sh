#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
{
  echo 'import Foundation'
  sed -n '/^enum WidgetChanges {/,/^}/p' ios/App/App/CubehausPlugin.swift
  cat <<'SWIFT'
func fixture(_ times:Int, _ trainer:Int, _ language:String="en") -> Data {
 Data("{\"version\":2,\"times\":{\"count\":\(times)},\"trainer\":{\"done\":\(trainer)},\"language\":\"\(language)\"}".utf8)
}
let original = fixture(1,1)
let both=["TimesWidget","TrainerWidget"]
precondition(WidgetChanges.kinds(nil, original) == both)
precondition(WidgetChanges.kinds(original, original) == [])
precondition(WidgetChanges.kinds(original, fixture(1,2)) == ["TrainerWidget"])
precondition(WidgetChanges.kinds(original, fixture(2,1)) == ["TimesWidget"])
precondition(WidgetChanges.kinds(original, fixture(1,1,"ru")) == both)
precondition(WidgetChanges.kinds(original,Data("{\"version\":2,\"language\":\"en\",\"times\":null,\"trainer\":null}".utf8)) == both)
print("Widget changes passed")
SWIFT
} > "$tmp/main.swift"
xcrun swift "$tmp/main.swift"
