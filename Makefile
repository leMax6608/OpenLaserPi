SHELL := /bin/sh
.PHONY: setup dev build test check format audit e2e demo

setup:
	uv sync --locked
	pnpm --dir frontend install --frozen-lockfile

build:
	pnpm --dir frontend build

dev: build
	uv run --locked openlaserpi

demo: build
	OLP_DATA="$(CURDIR)/.local/demo" uv run --locked openlaserpi

test:
	uv run --locked pytest
	pnpm --dir frontend test

check:
	uv run --locked ruff check backend tests scripts $(wildcard installer)
	uv run --locked ruff format --check backend tests scripts $(wildcard installer)
	uv run --locked mypy backend
	pnpm --dir frontend format:check
	pnpm --dir frontend lint
	pnpm --dir frontend check

format:
	uv run --locked ruff format backend tests scripts $(wildcard installer)
	pnpm --dir frontend format

audit:
	uv audit --locked --ignore-until-fixed GHSA-rr9w-vmjp-9cg9
	pnpm --dir frontend audit --audit-level high

e2e: build
	uv run --locked pnpm --dir frontend e2e
