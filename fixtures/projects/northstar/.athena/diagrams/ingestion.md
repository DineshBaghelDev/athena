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
edges:
  - {id: publish, from: producer, to: api}
  - {id: enqueue, from: api, to: events}
  - {id: consume, from: events, to: worker}
```
