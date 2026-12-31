"""Validate the TapWise work orders and print isolated worker briefs."""

import argparse
import re
from graphlib import CycleError, TopologicalSorter
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parent
MODELS = {
    "Terra": "gpt-6.1-terra / medium / worker / fork_turns=none",
    "Sol": "gpt-6.2-sol / high / production_engineer / fork_turns=none",
    "GLM": "GLM 5.4 / Claude Code / verify Z.ai mapping before running",
}
FIELDS = {"Model", "Needs", "Owns", "Stack", "Build", "Pass", "Test"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def parse_orders(contents):
    tasks = {}
    for section in contents.split("\n## ")[1:]:
        heading, body = section.split("\n", 1)
        key, title = heading.split(" ", 1)
        require(re.fullmatch(r"T[0-9]{2}", key) and title.strip(), heading)
        require(key not in tasks, f"Duplicate task {key}")
        rows = re.findall(r"^- (\w+): (.+)$", body, re.MULTILINE)
        task = dict(rows)
        expected = FIELDS | {"Rationale"} if task.get("Model") == "Sol" else FIELDS
        require(len(rows) == len(expected) and set(task) == expected,
                f"{key}: check fields (only Sol requires a Rationale)")
        require(all(v.strip() for v in task.values()), f"{key}: empty field")
        require(task["Model"] in MODELS, f"{key}: unknown model")
        require(task["Test"] == f"`node --test tests/{key}/*.test.mjs`", f"{key}: test path")
        paths = task["Owns"].split() + [f"tests/{key}/"]
        for path in paths:
            p = PurePosixPath(path)
            require(p.parts and not p.is_absolute() and ".." not in p.parts, f"{key}: invalid path {path}")
        task["paths"] = set(map(PurePosixPath, paths))
        task["deps"] = set() if task["Needs"] == "-" else set(task["Needs"].split())
        task["text"] = f"## {heading}\n{body.strip()}"
        task["title"] = title
        tasks[key] = task
    require(tasks, "No work orders")
    return tasks


def validate(tasks):
    graph = {k: t["deps"] for k, t in tasks.items()}
    for key, deps in graph.items():
        require(deps <= graph.keys(), f"{key}: unknown prerequisites {deps - graph.keys()}")
    ancestors = {}
    levels = {}
    for key in TopologicalSorter(graph).static_order():
        deps = graph[key]
        ancestors[key] = deps.union(*(ancestors[d] for d in deps))
        levels[key] = 1 + max((levels[d] for d in deps), default=0)
        for other in ancestors.keys() - ancestors[key] - {key}:
            for a in tasks[key]["paths"]:
                for b in tasks[other]["paths"]:
                    if a.is_relative_to(b) or b.is_relative_to(a):
                        raise ValueError(f"Unordered writes: {key} {a} and {other} {b}")
    require(ancestors.get("T25") == tasks.keys() - {"T25"}, "T25 must cover every work order")
    return ancestors, levels


def briefs(tasks, ancestors, keys):
    require(len(keys) <= 2 and len(set(keys)) == len(keys), "Choose one or two distinct tasks")
    require(set(keys) <= tasks.keys(), "Unknown task ID")
    for key in keys:
        require(ancestors[key].isdisjoint(keys), "These tasks depend on each other")
    for key in keys:
        task = tasks[key]
        print(f"Work in {ROOT}. Read AGENTS.md and CONTRACT.md before editing.")
        print("Confirm coordinator acceptance of dependencies. Preserve other workers' edits.")
        print(f"Route: {MODELS[task['Model']]}. No nested delegation.")
        print(task["text"])
        print(f"Also own tests/{key}/. Run focused tests, npm test and python3 plan.py.")
        print("Run applicable browser, build and device checks in AGENTS.md.")
        print(f"Return evidence in tests/{key}/RESULT.md. Report any blocked checks.\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tasks", nargs="*", help="One or two independent IDs for handoff")
    args = parser.parse_args()
    try:
        tasks = parse_orders((ROOT / "TASKS.md").read_text(encoding="utf-8"))
        ancestors, levels = validate(tasks)
        if args.tasks:
            briefs(tasks, ancestors, args.tasks)
            return
        print(f"{len(tasks)} validated orders. Earliest waves, subject to accepted dependencies.")
        for level in sorted(set(levels.values())):
            keys = sorted(k for k, n in levels.items() if n == level)
            print(f"Wave {level}: " + ", ".join(f"{k} ({tasks[k]['Model']})" for k in keys))
    except (ValueError, CycleError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
