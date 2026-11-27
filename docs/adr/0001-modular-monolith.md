# ADR 0001: Start as a modular monolith

Date: 2026-11-27  
Status: Accepted

## Context

Checkout, inventory, and recovery have different responsibilities, but one
developer maintains the project and the workflow needs strong transactional
behavior. Networked services would add deployment and consistency problems before
the boundaries are proven.

## Decision

Build one deployable API with explicit domain interfaces and modules. Keep the
payment gateway behind a port because it is genuinely external. Extract another
service only when scaling or ownership creates a demonstrated need.

## Consequences

- Local development and testing remain simple.
- Database transactions can protect inventory and order creation.
- Module boundaries are enforced through code structure.
- Future extraction remains possible because domain code does not depend on Fastify.

