"""External monitoring settings require an administrator session."""

from fastapi import APIRouter, Request

from openlaserpi.authentication.service import Administrator
from openlaserpi.integrations.mqtt import Update
from openlaserpi.service import Service

router = APIRouter(prefix="/api/integrations", tags=["integrations"])


@router.get("/mqtt")
async def mqtt(request: Request, who: Administrator):
    return request.app.state.service.mqtt.info()


@router.post("/mqtt/check")
async def check_broker(request: Request, who: Administrator, data: Update):
    svc: Service = request.app.state.service
    svc.auth.limits.charge("mqtt.check:" + who.id, 6)
    result = await svc.mqtt.diagnose(data)
    who.recheck(svc.db)
    return result


@router.put("/mqtt")
async def settings(request: Request, who: Administrator, data: Update):
    svc: Service = request.app.state.service
    return await svc.mqtt.update(data, who.id)
