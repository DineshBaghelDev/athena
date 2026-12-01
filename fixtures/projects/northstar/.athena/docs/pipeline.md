---
schema: 1
id: doc-pipeline
type: doc
title: Pipeline notes
---

The platform accepts product events through the ingestion API and sends them to Kafka for asynchronous processing by the analytics worker.

## Delivery contract

Every event has a stable identifier. The worker uses it to process duplicate deliveries safely.

## Failure handling

Transient failures should return to the worker through a dedicated queue. Invalid events require inspection and must never be retried.
