# Self-bootstrapping developer tasks. Every Node-using target funnels through
# scripts/with-node.sh, which installs a pinned Node into ./.local/ when the
# box has none -- so these run on a bare "gpu namespace" with nothing
# preinstalled. Run `make` (or `make help`) to list targets.

.DEFAULT_GOAL := help
NODE := sh scripts/with-node.sh

.PHONY: help serve dev-serv logs stop lint type test check hooks

help: ## List available targets
	@grep -hE '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*## "}{printf "  make %-10s %s\n", $$1, $$2}'

serve: ## Local server + cloudflared tunnel; prints the public URL
	@sh scripts/serve-bg.sh tunnel

dev-serv: ## Serve public/ on http://127.0.0.1:8000 (local only)
	@sh scripts/serve-bg.sh dev

logs: ## Show recent server + tunnel logs
	@sh scripts/serve-bg.sh logs

stop: ## Stop the background server and tunnel
	@sh scripts/serve-bg.sh stop

lint: ## Check line width (<=79 cols) and ASCII-only
	@$(NODE) node scripts/lint.mjs

type: ## Strict type-check (tsc --noEmit; no build step)
	@$(NODE) sh scripts/ensure-deps.sh
	@$(NODE) node_modules/.bin/tsc --noEmit

test: ## Run the unit test suite
	@$(NODE) node --test test/*.test.js

check: lint test type ## Run lint + test + type (the full gate)

hooks: ## Install the git pre-commit + commit-msg hooks
	@hd="$$(git rev-parse --git-path hooks)"; \
	for h in pre-commit commit-msg; do \
		install -m 0755 "scripts/git-hooks/$$h" "$$hd/$$h"; \
	done
	@echo "git hooks installed: pre-commit (make check), commit-msg (msg lint)"
