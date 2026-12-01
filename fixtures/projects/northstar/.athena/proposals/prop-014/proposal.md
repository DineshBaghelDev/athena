---
schema: 1
id: prop-014
type: proposal
title: Streaming retries
author: Codex
status: open
created: 2026-12-01T08:00:00Z
targets:
  - file: diagrams/ingestion.md
    id: diagram-ingestion
    base: "sha256:03cc0c3f39fd3b09837368fb91cc1030950acb95bf97375fd3da248c2ea1145b"
---

## Summary

Route transient failures through a retry queue before returning events to the worker.

## Rationale

Retries leave the main event queue free for new traffic during transient outages.
