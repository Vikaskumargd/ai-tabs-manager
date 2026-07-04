# AI Tab Manager — Agent Context

## Scope
Chrome extension (Manifest V3) that automatically closes inactive tabs using AI-driven relevance analysis.

## Sub-agent Mapping

Maps sub-agent roles defined in project-local superpowers skills (`.agents/skills/`) to user-level agent definitions (`~/.pi/agent/agents/`).

**Note on Planning:** All planning is done by the main agent (orchestrator) — never delegated to a sub-agent. The orchestrator reads context, creates the plan, and then dispatches sub-agents per task for execution.

### Skill → User Agent Mapping

| Skill | Sub-agent Role | User Agent | Purpose |
|-------|---------------|------------|---------|
| `subagent-driven-development` | **Implementer** | `worker` | Fast implementation specialist — receives complete spec + context, executes code changes, tests, and commits |
| `subagent-driven-development` | **Spec Reviewer** | `oracle` | Strategic technical advisor verifying spec compliance — checks implementation matches requirements exactly (nothing more, nothing less) |
| `subagent-driven-development` | **Code Quality Reviewer** | `reviewer` | Code review specialist ensuring quality, test coverage, architecture, and maintainability |
| `requesting-code-review` | **Code Reviewer** | `reviewer` | Senior code reviewer verifying completed work against plan and quality standards before merge |
| `dispatching-parallel-agents` | **Parallel Investigator** | *(varies by domain)* | Dispatch appropriate agent per independent problem domain (scout for recon, worker for fixes, oracle for strategy) |

### General Workflow Agent Mapping

| Role in Workflow | User Agent | When to Use |
|-----------------|------------|-------------|
| **Planning** *(orchestrator only)* | — | Done by the main agent — reads context, creates plan, then dispatches sub-agents per task |
| **Scout / Recon** | `scout` | Fast codebase investigation — returns compressed context for handoff to other agents |
| **Researcher** | `librarian` | External documentation lookup, library research, GitHub examples |
| **Architect / Strategist** | `oracle` | Architecture decisions, complex debugging, simplification, engineering guidance (read-only) |
| **Reviewer** | `reviewer` | Code review, quality/security analysis (read-only bash: git diff/log/show) |
| **Worker** | `worker` | Execute code changes from task spec — no research, no delegation, fast implementation |

### Quick Reference by Skill

- **`subagent-driven-development`**: main agent (plan) → `scout` (recon) → `worker` (implement) → `oracle` (spec review) → `reviewer` (quality review)
- **`requesting-code-review`**: `reviewer` to review git range against plan
- **`dispatching-parallel-agents`**: One agent per independent domain; pick from `scout`, `worker`, `oracle`, `reviewer` as appropriate
