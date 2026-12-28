"""Parse one explicitly authorized multipart file with a tiny optional text field."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Request
from starlette.datastructures import UploadFile

from openlaserpi.authentication.service import Principal
from openlaserpi.core import Problem, check
from openlaserpi.jobs.library import safe_name


# Starlette parses only after the endpoint's Operator dependency has succeeded.
# Expose the same constraints to API tooling with an explicit requestBody.
def upload_schema(field: str = "") -> dict[str, Any]:
    properties: dict[str, Any] = {"file": {"type": "string", "format": "binary"}}
    if field:
        properties[field] = (
            {"type": "string", "enum": ["", "mm", "in"]}
            if field == "unit"
            else {"type": "string", "maxLength": 150}
        )
    schema = {
        "type": "object",
        "properties": properties,
        "required": ["file"],
        "additionalProperties": False,
    }
    return {
        "requestBody": {"required": True, "content": {"multipart/form-data": {"schema": schema}}}
    }


@asynccontextmanager
async def upload(
    request: Request,
    who: Principal,
    field: str = "",
    *,
    maximum: int | None = None,
) -> AsyncIterator[tuple[UploadFile, str, str]]:
    service = request.app.state.service
    mime = request.headers.get("content-type", "")
    check(
        len(mime) <= 256 and mime.partition(";")[0].strip().lower() == "multipart/form-data",
        "invalid",
    )
    who.allow("operate")
    check(service.uploads < 2, "transferBusy", 429)
    service.uploads += 1
    try:
        # Keep the queue bounded before Starlette spools any file bytes.
        try:
            async with asyncio.timeout(180):
                parts = await request.form(
                    max_files=1, max_fields=int(bool(field)), max_part_size=1024
                )
        except TimeoutError as exc:
            raise Problem("transferTimeout", 408) from exc
        try:
            item = parts.get("file")
            text = parts.get(field, "") if field else ""
            if not isinstance(item, UploadFile) or not isinstance(text, str):
                raise Problem("invalid")
            check(all(k == "file" or (field and k == field) for k in parts), "invalid")
            check(
                item.size is not None and item.size <= (maximum or service.cfg.max_file),
                "tooLarge",
                413,
            )
            name = safe_name(item.filename or "")
            who.recheck(service.db)
            yield item, name, text
        finally:
            await parts.close()
    finally:
        service.uploads -= 1
