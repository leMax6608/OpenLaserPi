SHELL := /bin/sh
.PHONY: inventory package benchmark firmware-check schemas setup dev build test check format audit e2e demo desktop desktop-check desktop-package

setup:
	uv sync --locked
	pnpm --dir frontend install --frozen-lockfile

build:
	pnpm --dir frontend build

dev: build
	uv run --locked openlaserpi

firmware-check:
	uv run --locked python -I -m pytest tests/firmware/check.py -qs

benchmark: build
	uv run --locked python scripts/benchmark.py

demo: build
	OLP_DATA="$(CURDIR)/.local/demo" uv run --locked openlaserpi

test:
	uv run --locked pytest
	pnpm --dir frontend test

schemas:
	uv run --locked python scripts/export_schemas.py

inventory:
	uv run --locked python scripts/package_server.py --inventory

package: build
	uv run --locked python scripts/package_server.py

check:
	uv run --locked python scripts/package_server.py --check-inventory
	uv run --locked python scripts/export_schemas.py --check
	uv run --locked ruff check backend tests scripts installer deployment examples
	uv run --locked ruff format --check backend tests scripts installer deployment examples
	uv run --locked mypy backend
	pnpm --dir frontend format:check
	pnpm --dir frontend lint
	pnpm --dir frontend check

format:
	uv run --locked ruff format backend tests scripts installer deployment examples
	pnpm --dir frontend format

audit:
	uv audit --locked --ignore-until-fixed GHSA-rr9w-vmjp-9cg9
	pnpm --dir frontend audit --audit-level high

e2e: build
	uv run --locked pnpm --dir frontend e2e

desktop: build
	uv run --locked --group setup python scripts/launch_setup.py

desktop-check:
	uv run --locked --group setup mypy installer/desktop
	uv run --locked --group setup pytest installer/tests

desktop-package: build
	uv run --isolated --managed-python --python 3.12.16 --locked --group setup python scripts/package_setup.py
