#!/bin/sh
# Runs every case of the Svelte-free reproduction. Run `npm install` first (installs TypeScript).
cd "$(dirname "$0")"
# The fake mapper and library are plain files in packages/; npm would remove them from node_modules
# as extraneous, so they are copied in on every run.
rm -rf node_modules/foo-mapper node_modules/widgets
cp -R packages/foo-mapper packages/widgets node_modules/
TSC=node_modules/typescript/bin/tsc

run() {
	echo "$1"
	echo
	shift
	node "$TSC" --pretty false "$@"
	echo "exit=$?"
	echo
	# where the barrel's './Widget.foo' and the deep import 'widgets/Widget' (package.json `exports`) go
	node "$TSC" --traceResolution "$@" 2>/dev/null | grep -E "Module name '(\./Widget\.foo|widgets/Widget)' was" | sed "s#$(pwd)/##"
	echo
	echo
}

run "Content mapper with include" -p tsconfig.json --runExternalCode
