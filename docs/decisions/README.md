# Architectural decision records

One file per consequential decision: Decision, Context, Alternatives, Rationale, Consequences.
Routine implementation choices do not need a record. To change a decision, add a new record that
supersedes the old one and update the old one's status line.

| #    | Decision                                                                                                  | Status                   |
| ---- | --------------------------------------------------------------------------------------------------------- | ------------------------ |
| 0001 | [Browser-native 2D with PixiJS](0001-browser-2d-pixijs.md)                                                | Accepted                 |
| 0002 | [Custom deterministic simulation](0002-custom-deterministic-simulation.md)                                | Accepted                 |
| 0003 | [Simulation / presentation separation](0003-simulation-presentation-separation.md)                        | Accepted                 |
| 0004 | [Custom declarative skeletal animation](0004-custom-skeletal-animation.md)                                | Accepted (not yet built) |
| 0005 | [Layered workspace packages with enforced boundaries](0005-workspace-package-boundaries.md)               | Accepted                 |
| 0006 | [Studio labs with convention-based registration](0006-studio-labs.md)                                     | Accepted                 |
| 0007 | [Character content isolation](0007-character-content-isolation.md)                                        | Accepted (not yet built) |
| 0008 | [Content asset delivery at `/content/<package>/`](0008-content-asset-delivery.md)                         | Accepted                 |
| 0009 | [Replays are bound to the simulation build that recorded them](0009-replays-bound-to-simulation-build.md) | Accepted                 |
| 0010 | [No throw tech out of a move's recovery](0010-no-throw-tech-out-of-recovery.md)                           | Accepted                 |
