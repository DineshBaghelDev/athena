---
schema: 1
id: task-retry-routing
type: task
title: Implement retry routing
status: draft
priority: high
order: 1000
links: [diagram-ingestion, prop-014]
depends_on: [task-event-contract]
---

## Requirements

Keep transient failures out of the main event queue and retry delivery to the analytics worker.

## Acceptance criteria

- Transient errors are routed to the retry queue.
- Retried events return to the analytics worker.
- Permanent failures never enter the retry queue.
