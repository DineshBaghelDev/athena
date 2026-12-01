---
schema: 1
id: diagram-ingestion
type: diagram
title: Event ingestion
kind: architecture
protected: true
---

How platform events reach the analytics pipeline.

```athena-diagram
version: 1
kind: architecture
direction: LR
nodes:
  - {id: producer, type: external, text: Event producer, meta: {description: Service}}
  - {id: api, type: service, text: Ingestion API, meta: {description: API · HTTP}}
  - {id: events, type: queue, text: Event queue, meta: {description: Queue · Kafka}}
  - {id: worker, type: service, text: Analytics worker, meta: {description: Worker · Python}}
  - {id: retry, type: queue, text: Retry queue, meta: {description: Queue · Kafka}}
edges:
  - {id: publish, from: producer, to: api}
  - {id: enqueue, from: api, to: events}
  - {id: consume, from: events, to: worker}
  - {id: schedule-retry, from: worker, to: retry, label: Transient failure}
  - {id: deliver-retry, from: retry, to: worker, label: Retry delivery}
```
