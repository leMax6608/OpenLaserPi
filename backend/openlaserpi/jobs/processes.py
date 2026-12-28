"""Read the effective recipe choices from a hash-verified, archived Studio design."""

from typing import Any

from pydantic import ValidationError

from openlaserpi.core import Problem, check
from openlaserpi.materials.schema import Process
from openlaserpi.projects.compiler import pwm
from openlaserpi.projects.schema import Project, Shape


def settings_page(body: str, profile: dict[str, Any], offset: int, limit: int) -> dict[str, Any]:
    try:
        project = Project.model_validate_json(body)
    except ValidationError as exc:
        raise Problem("integrity") from exc
    ceiling = profile["data"]["maxPower"]
    check(isinstance(ceiling, int) and ceiling > 0, "integrity")
    groups: dict[str, list[Shape]] = {}
    for obj in project.objects:
        groups.setdefault(obj.layer, []).append(obj)
    items: list[dict[str, Any]] = []
    total = 0

    def include(layer: str, name: str | None, count: int, settings: Process) -> None:
        nonlocal total
        if offset <= total < offset + limit:
            items.append(
                {
                    "layer": layer,
                    "object": name,
                    "count": count,
                    "settings": settings.model_dump(),
                    "pwm": pwm(settings.power, ceiling),
                }
            )
        total += 1

    # Group identically inherited settings by layer, retaining each explicit
    # exception by object. This is a settings summary, not an execution order.
    for layer in project.layers:
        if not layer.visible:
            continue
        objects = groups.get(layer.id, [])
        shared = sum(obj.override is None for obj in objects)
        if shared:
            include(layer.name, None, shared, layer.settings)
        for obj in objects:
            if obj.override is not None:
                include(layer.name, obj.name, 1, obj.override)
    return {"items": items, "total": total, "offset": offset, "limit": limit, "ceiling": ceiling}
