---
name: software-architecture-and-code-quality
description: >
  Apply sound software architecture, design patterns, modularity, reusability,
  separation of concerns, SOLID principles, and maintainability when designing,
  implementing, reviewing, or refactoring code. Use when adding features,
  modifying existing functionality, designing modules, reviewing architecture,
  or making decisions that affect future extensibility.
---

# Software Architecture and Code Quality

## 1. Primary Objective

Produce software that is:

- Maintainable and understandable.
- Modular with clearly defined responsibilities.
- Reusable without introducing unnecessary abstractions.
- Extensible without requiring widespread modifications.
- Testable at appropriate boundaries.
- Consistent with established project architecture.
- Reliable, secure, and performant.

Optimize for long-term maintainability and simplicity, not merely the speed of completing the immediate task.

Every architectural decision should solve an actual problem or prevent a reasonably foreseeable one.

**Do not introduce complexity simply to demonstrate knowledge of design patterns or architectural principles.**

## 2. Mandatory Engineering Principles

Apply these principles when making design and implementation decisions.

### SOLID

- Single Responsibility Principle: Each class or module should have one cohesive responsibility and one primary reason to change.
- Open/Closed Principle: Prefer designs that accommodate new behaviour through well-defined extension points rather than repeatedly modifying stable code.
- Liskov Substitution Principle: Implementations must honour the contracts of their abstractions.
- Interface Segregation Principle: Prefer focused interfaces over large interfaces with unrelated responsibilities.
- Dependency Inversion Principle: High-level business logic should not depend unnecessarily on low-level implementation details.

### Additional principles

- DRY: Avoid duplicating business rules and genuinely repeated logic. Do not eliminate duplication when doing so creates inappropriate coupling.
- KISS: Prefer the simplest design that correctly solves the problem.
- YAGNI: Do not build hypothetical functionality or abstractions without a justified requirement.
- Composition over inheritance: Prefer composing behaviour through collaborators rather than creating deep inheritance hierarchies.
- Encapsulation: Hide implementation details and expose clear, intentional contracts.
- Separation of concerns: Keep business rules, infrastructure, presentation, persistence, and integration responsibilities appropriately separated.
- High cohesion, low coupling: Related behaviour belongs together; unrelated modules should interact through deliberate contracts.

## 3. Architectural Decision-Making

Before implementing a significant feature or refactoring:

1. Understand the existing architecture.
2. Identify the responsibilities involved.
3. Locate existing implementations that solve similar problems.
4. Identify dependencies and architectural boundaries.
5. Determine whether the existing design can accommodate the change.
6. Evaluate possible implementation approaches.
7. Select the simplest design that meets current requirements while allowing reasonable future extension.

When considering an abstraction or design pattern, ask:

- What specific problem does this solve?
- Does this reduce complexity or introduce more of it?
- Is there an existing project abstraction that should be reused?
- Does this improve cohesion or reduce coupling?
- Will future changes become easier?
- Is the abstraction justified by actual variation in behaviour?
- Would a straightforward implementation be better?

Do not automatically introduce interfaces, factories, strategies, managers, providers, adapters, or additional architectural layers.

Introduce them when they establish a meaningful boundary, isolate changing behaviour, enable substitution, or improve testability.

## 4. Design Patterns

Understand and apply established patterns where appropriate.

Consider, but do not restrict yourself to:

### Creational patterns
- Factory Method
- Abstract Factory
- Builder
- Dependency Injection
- Prototype

### Structural patterns
- Adapter
- Decorator
- Facade
- Composite
- Proxy

### Behavioural patterns
- Strategy
- Observer
- Template Method
- State
- Command
- Chain of Responsibility
- Specification

### Architectural patterns
- Layered Architecture
- Modular Monolith
- Hexagonal Architecture (Ports and Adapters)
- Clean Architecture
- Domain-Driven Design
- CQRS, when justified
- Event-Driven Architecture, when justified

For every significant pattern introduced:

1. Identify the problem it addresses.
2. Explain why the pattern is appropriate.
3. Keep its implementation consistent with the project's architecture.
4. Avoid unnecessary layers and indirection.
5. Ensure the pattern remains understandable to other developers.

Do not use patterns merely because they are popular.

## 5. Modularity and Reusability

Organize code around cohesive responsibilities and meaningful boundaries.

- Modules should encapsulate their implementation details.
- Expose only functionality that other modules genuinely need.
- Avoid circular dependencies.
- Avoid unrelated responsibilities being combined in large classes or services.
- Avoid excessive coupling between features.
- Prefer reusable business capabilities over generic abstractions with no clear purpose.
- Keep shared functionality in appropriate shared modules.
- Avoid creating a shared utility or common module that becomes a dumping ground.
- Avoid duplicating business rules across controllers, services, components, and repositories.

When extracting reusable functionality, ensure the abstraction represents a genuine shared concept rather than coincidental code similarity.

## 6. Extensibility and Change Management

Design for foreseeable changes without trying to predict every possible future requirement.

Prefer designs where:

- New business rules can be introduced without rewriting unrelated functionality.
- New implementations can be introduced behind meaningful contracts.
- Changes to one feature have limited impact on others.
- Integrations can be replaced without rewriting core business logic.
- Business rules are not scattered throughout the application.
- Public APIs and module contracts remain intentional and stable.

Avoid speculative generalization and premature framework development.

## 7. Java and Spring Boot Standards

Apply these guidelines to the backend.

### Domain and business logic

- Keep business rules out of controllers.
- Keep domain decisions out of persistence-specific code where practical.
- Give services cohesive responsibilities.
- Avoid oversized service classes that manage unrelated business processes.
- Use domain objects and value objects when they meaningfully encapsulate business concepts.
- Avoid an unnecessary domain abstraction for simple CRUD functionality.
- Use DTOs to define intentional API contracts.
- Do not expose persistence entities directly as public API contracts.

### Dependency management

- Use constructor injection.
- Depend on appropriate abstractions where they provide meaningful value.
- Avoid service locator patterns and unnecessary static dependencies.
- Avoid circular service dependencies.
- Keep infrastructure implementations behind clear boundaries where appropriate.

### Persistence

- Keep database queries and persistence responsibilities in repositories.
- Avoid N+1 queries and unnecessary database round trips.
- Use transactions around cohesive business operations.
- Ensure transaction boundaries reflect business consistency requirements.
- Avoid leaking JPA entities across architectural boundaries unnecessarily.
- Treat database constraints as an additional integrity layer, not a replacement for application validation.
- Make schema changes backward-compatible where practical.
- Preserve historical data and existing relationships during migrations.

### Security and authorization

- Enforce authorization at the appropriate backend boundary.
- Never rely exclusively on frontend permissions.
- Scope queries and mutations to the relevant tenant, farm, or ownership context.
- Validate relationships between referenced entities.
- Avoid exposing whether unauthorized resources exist through inconsistent responses.
- Ensure security rules are preserved when extracting or reusing services.

### Testing

- Unit-test meaningful business logic.
- Integration-test persistence, transactions, authorization, and API behaviour.
- Test important boundary conditions and failure scenarios.
- Avoid tests that merely verify implementation details.
- Ensure refactoring does not weaken existing security or business invariants.

## 8. Angular and TypeScript Standards

Apply these guidelines to the frontend.

### Component architecture

- Components should have cohesive presentation and interaction responsibilities.
- Avoid components that combine unrelated features or become excessively large.
- Extract reusable components when they represent genuine shared UI behaviour.
- Keep business rules out of presentation components where practical.
- Separate data access from presentation responsibilities.
- Use appropriate Angular dependency injection and service boundaries.
- Prefer composition over complicated component inheritance.

### Services and state

- Use services for shared application capabilities and appropriate business operations.
- Avoid services that become generic containers for unrelated functionality.
- Establish clear ownership of application state.
- Avoid unnecessary duplication of state.
- Use appropriate Angular signals, RxJS, or established project state-management conventions.
- Avoid unnecessary subscriptions and manage observable lifecycles correctly.

### TypeScript

- Prefer strong typing over `any`.
- Use meaningful interfaces and types.
- Avoid excessive type abstractions.
- Encapsulate complex transformations in appropriately named functions.
- Avoid duplicating business rules between frontend and backend.
- Treat frontend validation as a usability measure, not a security boundary.

### Reusability

- Build shared components around stable, genuinely common behaviour.
- Avoid creating overly configurable components that become difficult to understand.
- Keep feature-specific components within their feature boundaries.
- Prefer explicit inputs, outputs, and contracts.

## 9. API and Integration Design

- Maintain clear separation between internal models and external contracts.
- Use consistent request and response structures.
- Validate incoming data.
- Handle errors consistently.
- Avoid exposing internal implementation details.
- Keep API responsibilities cohesive.
- Consider backwards compatibility when changing existing endpoints.
- Avoid unnecessary synchronous dependencies between unrelated modules.

## 10. Refactoring Standards

Refactor to improve the design, not simply to change the appearance of code.

When refactoring:

1. Understand the existing behaviour.
2. Identify the actual design problem.
3. Preserve existing business rules and contracts unless change is explicitly required.
4. Make focused changes.
5. Avoid unrelated rewrites.
6. Maintain or improve test coverage.
7. Verify that the refactored implementation behaves correctly.

Do not introduce new abstractions without a clear justification.

Do not rewrite working code simply because another implementation looks more sophisticated.

## 11. Code Review Checklist

Before considering significant code complete, evaluate:

### Architecture
- Are responsibilities clearly separated?
- Are module boundaries appropriate?
- Are dependencies flowing in the correct direction?
- Are abstractions justified?
- Is there unnecessary coupling?

### Maintainability
- Is the implementation easy to understand?
- Are names descriptive?
- Is there duplicated business logic?
- Are classes, methods, and components appropriately scoped?
- Is the solution unnecessarily complicated?

### Extensibility
- Can foreseeable changes be accommodated without extensive rewrites?
- Are changing behaviours isolated appropriately?
- Are public contracts clear?

### Reliability
- Are errors handled appropriately?
- Are edge cases addressed?
- Are transactions and data integrity protected?
- Are authorization rules preserved?

### Verification
- Do relevant tests pass?
- Have appropriate integration tests been executed?
- Are builds successful?
- Are there regressions?

## 12. Working With Existing Projects

Existing architecture must be investigated before proposing changes.

Do not assume that a theoretically ideal architecture is automatically better than the architecture already established.

When working in an existing codebase:

- Follow existing naming and organizational conventions where they remain sound.
- Identify established patterns before introducing alternatives.
- Reuse existing abstractions when appropriate.
- Identify architectural inconsistencies and avoid spreading them.
- Improve problematic areas incrementally.
- Do not perform unrelated architectural migrations during feature implementation.

If an existing architectural decision creates significant maintenance or reliability problems, explain the issue and propose a proportionate improvement.

## 13. Working With Code Foundations

Use Code Foundations as the general engineering workflow and quality-control foundation.

Project-specific responsibilities:

- This skill defines how architecture and implementation decisions should be made.
- Code Foundations provides the broader research, planning, building, debugging, and verification workflows.
- Use relevant specialist skills provided by Code Foundations rather than duplicating their responsibilities.
- During planning, identify which architectural considerations and project-specific standards apply to each implementation phase.
- During implementation, follow this skill's principles.
- During review, evaluate the implementation against both the task requirements and these architectural standards.

Reference:
https://github.com/ryanthedev/code-foundations

## 14. Final Engineering Standard

The preferred implementation is the one that:

1. Correctly solves the business problem.
2. Fits the existing architecture.
3. Has clear and cohesive responsibilities.
4. Minimizes unnecessary dependencies.
5. Uses appropriate abstractions and design patterns.
6. Is straightforward to test.
7. Is easy to understand and maintain.
8. Can accommodate foreseeable changes without unnecessary rewrites.

**Write code for the developer who will maintain it in the future, not just for the agent implementing it today.**
