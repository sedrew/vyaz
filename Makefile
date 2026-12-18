.PHONY: help install build test test-node test-browser smoke pack-test lint check-decls check publish-core publish-renderer clean

PACKAGES := core renderers converters
DIST_TMP := /tmp/vyaz-pack-test

help:
	@echo "Available commands:"
	@echo "  make install         — Install dependencies (bun install)"
	@echo "  make build           — Build all packages"
	@echo "  make test            — Run unit tests (Bun, source)"
	@echo "  make test-node       — Same tests, under Node (dist/) via vitest"
	@echo "  make test-browser    — Real-Chromium e2e via Playwright (dist/)"
	@echo "  make smoke           — Verify dist/ imports in Node"
	@echo "  make pack-test       — npm pack + clean install + import"
	@echo "  make browser-check   — Validate browser bundle exports"
	@echo "  make check-decls     — Verify .d.ts files exist in dist/"
	@echo "  make check           — Full pre-publish pipeline"
	@echo "  make publish-core PART=patch     — Publish @vyaz/core"
	@echo "  make publish-renderer PART=patch — Publish @vyaz/renderer"
	@echo "  make clean           — Remove dist/, node_modules, temp"
	@echo ""
	@echo "Examples:"
	@echo "  make check"
	@echo "  make publish-core PART=patch"

install:
	bun install --frozen-lockfile

build:
	bun run build

test:
	bun test packages

# ── Cross-runtime: same *.test.ts files, under Node against dist/ ────────
test-node: build
	npx vitest run

# ── Real browser (Chromium) e2e against dist/, no bundler ────────────────
test-browser: build
	npx playwright test

lint:
	@echo "No linter configured yet — skipping"

# ── Declaration file check: ensure tsc generated .d.ts ──────────────────
check-decls:
	@echo "→ Checking .d.ts files..."
	@for pkg in $(PACKAGES); do \
		if [ ! -f packages/$$pkg/dist/index.d.ts ]; then \
			echo "  ❌ packages/$$pkg/dist/index.d.ts — MISSING (run 'make build' first or check tsc output)"; \
			exit 1; \
		fi; \
		echo "  ✅ @vyaz/$$pkg: dist/index.d.ts"; \
	done
	@echo "✅ check-decls passed"

# ── Smoke test: verify built dist/ is valid ESM ──────────
smoke: build check-decls
	@for pkg in $(PACKAGES); do \
		echo "→ Smoke-testing @vyaz/$$pkg (Node bundle)"; \
		node --input-type=module -e " \
			import('./packages/$$pkg/dist/index.js') \
				.then(m => console.log('  ✅ @vyaz/$$pkg Node:', Object.keys(m).length, 'exports')) \
				.catch(err => { console.error('  ❌ @vyaz/$$pkg Node failed:', err.message); process.exit(1); }); \
		" || exit 1; \
	done
	@for pkg in $(PACKAGES); do \
		echo "→ Smoke-testing @vyaz/$$pkg (Browser bundle)"; \
		node --input-type=module -e " \
			import('./packages/$$pkg/dist/index.browser.js') \
				.then(m => console.log('  ✅ @vyaz/$$pkg browser:', Object.keys(m).length, 'exports')) \
				.catch(err => { console.error('  ❌ @vyaz/$$pkg browser failed:', err.message); process.exit(1); }); \
		" || exit 1; \
	done
	@echo "✅ smoke passed"

# ── Pack test: simulate what npm install actually delivers ──────
pack-test: build
	@rm -rf $(DIST_TMP)
	@mkdir -p $(DIST_TMP)
	@for pkg in $(PACKAGES); do \
		echo "→ Packing @vyaz/$$pkg"; \
		(cd packages/$$pkg && npm pack --pack-destination $(DIST_TMP) > /dev/null); \
	done
	@cd $(DIST_TMP) && npm init -y > /dev/null 2>&1
	@# All three in one install: converters' peers (core, renderer) resolve to the
	@# local tarballs, not to the registry, where a new version is not published yet
	@cd $(DIST_TMP) && npm install ./vyaz-core-*.tgz ./vyaz-renderer-*.tgz ./vyaz-converters-*.tgz > /dev/null 2>&1
	@echo "→ Testing imports from clean npm install..."
	@cd $(DIST_TMP) && node --input-type=module -e " \
		import('@vyaz/core').then(m => console.log('  ✅ @vyaz/core:', Object.keys(m).length, 'exports')); \
		import('@vyaz/converters').then(m => console.log('  ✅ @vyaz/converters:', Object.keys(m).length, 'exports')); \
		import('@vyaz/renderer').then(m => console.log('  ✅ @vyaz/renderer:', Object.keys(m).length, 'exports')); \
	"
	@# Bun resolves the "bun" export condition (./src/*.ts), Node resolves dist/ —
	@# both must import from the tarball, not only Node (0.7.0 shipped without src/)
	@cd $(DIST_TMP) && bun -e " \
		for (const pkg of ['@vyaz/core', '@vyaz/core/debug', '@vyaz/converters', '@vyaz/renderer']) { \
			const m = await import(pkg); \
			console.log('  ✅ ' + pkg + ' (bun):', Object.keys(m).length, 'exports'); \
		} \
	"
	@# Also verify .d.ts shipped in the pack
	@echo "→ Checking .d.ts in packed tarballs..."
	@for tgz in $(DIST_TMP)/vyaz-core-*.tgz $(DIST_TMP)/vyaz-converters-*.tgz $(DIST_TMP)/vyaz-renderer-*.tgz; do \
		pkg=$$(basename $$tgz); \
		if tar -tzf $$tgz | grep -q 'package/dist/index.d.ts'; then \
			echo "  ✅ $$pkg: contains dist/index.d.ts"; \
		else \
			echo "  ❌ $$pkg: dist/index.d.ts MISSING from tarball!"; \
			exit 1; \
		fi; \
	done
	@rm -rf $(DIST_TMP)
	@echo "✅ pack-test passed"

# ── Environment check ────────────────────────────────────────────
check-env:
	node packages/core/bin/vyaz.js --check
	@echo "✅ check-env passed"

# ── Browser bundle export validation ─────────────────────────────
browser-check: build
	bun test packages/core/tests/build-browser.test.ts

# ── Full pre-publish pipeline ────────────────────────────────────
check: build test test-node test-browser smoke pack-test browser-check check-env
	@echo ""
	@echo "═══════════════════════════════════════════════"
	@echo "  ✅ All checks passed — ready to publish"
	@echo "═══════════════════════════════════════════════"

# ── Publish ──────────────────────────────────────────────────────
publish-core: check
	@test -n "$(PART)" || (echo "ERROR: specify PART=patch|minor|major"; exit 1)
	cd packages/core && npm version $(PART) && npm publish --provenance --access public

publish-renderer: check
	@test -n "$(PART)" || (echo "ERROR: specify PART=patch|minor|major"; exit 1)
	cd packages/renderers && npm version $(PART) && npm publish --provenance --access public

clean:
	rm -rf packages/*/dist $(DIST_TMP) node_modules packages/*/node_modules